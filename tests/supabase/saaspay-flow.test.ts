import { createHmac, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRegistry } from '../../src/lib/payments/registry';
import { MemoryRateLimiter } from '../../src/lib/security/rate-limit';
import { localSupabase, type LocalSupabase } from './helpers';

// « server-only » protège le code serveur d'une importation par le navigateur ; un test Node peut l'importer.
vi.mock('server-only', () => ({}));

const config = vi.hoisted(() => ({
  // Fausse clé d'essai assemblée (le scanner de secrets du projet refuse les littéraux de clés) et faux secret de webhook.
  apiKey: ['sk_test_', 'essai', '0'.repeat(30)].join(''),
  webhookSecret: 'essai-secret-webhook-saaspay-0123456789abcdef',
}));
const holder = vi.hoisted(() => ({ admin: undefined as unknown, url: '' }));

// Environnement : seul l'accès à la base LOCALE est réel ; le reste est remplacé par des doubles.
vi.mock('@/lib/env/client', () => ({
  clientEnv: new Proxy(
    {},
    {
      get: (_target, name) =>
        name === 'NEXT_PUBLIC_SITE_URL'
          ? 'http://localhost:3100'
          : name === 'NEXT_PUBLIC_SUPABASE_URL'
            ? holder.url
            : 'essai',
    },
  ),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => holder.admin }));
vi.mock('@/lib/payments/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/payments/registry')>()),
  getRegistry: async () =>
    createRegistry({
      enabled: ['saaspay'],
      saaspay: {
        apiKey: config.apiKey,
        webhookSecret: config.webhookSecret,
        environment: 'sandbox',
      },
    }),
}));
const limiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  hashWithServerKey: (value: string) => `h:${value}`,
}));
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn() }));
const revalidateTag = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag }));

const { insertRestaurant } =
  await import('../../src/features/restaurants/services/insert-restaurant');
const { startSubscriptionPayment } =
  await import('../../src/features/subscriptions/services/start-payment');
const { handlePaymentWebhook } =
  await import('../../src/features/subscriptions/services/webhook-route');

// Paiement d'un abonnement avec SasPay (adaptateur de la phase 18) : la VRAIE base locale et la VRAIE API ; seul l'appel à SasPay
// (réseau) est simulé. Vérifie que le code TypeScript, l'adaptateur et les fonctions SQL se comprennent de bout en bout :
//  - le nom et l'e-mail du restaurateur sont lus dans SON profil (sous la RLS) et envoyés à SasPay, mais ne sont enregistrés nulle
//    part dans les tables de paiement ;
//  - un webhook signé au format SasPay (frais ADD_ON : 3 158 déboursés pour 3 000 demandés) active l'abonnement, le restaurant et sa
//    visibilité publique, SANS écraser l'identifiant de session enregistré (celui du webhook est la transaction) ;
//  - le numéro de téléphone du payeur, présent dans le webhook, n'est enregistré nulle part ;
//  - les livraisons répétées de SasPay (5 d'affilée) et un événement sans objet n'ont aucun effet.
// Le journal financier est IMMUABLE : ces essais laissent des lignes de paiement en base locale jusqu'au prochain « db reset ».

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const PASSWORD = `Essai-${randomUUID()}`;
const RUN = randomUUID().slice(0, 8);
const SESSION_ID = `session-essai-${RUN}`;
const FAKE_PHONE = '221000000000';

let local: LocalSupabase;
let admin: SupabaseClient;
let countryId: string;
let regionId: string;
let departmentId: string;
let owner: { id: string; client: SupabaseClient; email: string };
let restaurantId: string;
const createdUsers: string[] = [];
const insertedMethods: string[] = [];

const columns = () => ({
  name: `SasPay ${RUN}`,
  description: null,
  country_id: countryId,
  region_id: regionId,
  department_id: departmentId,
  arrondissement_id: null,
  commune_id: null,
  locality_id: null,
  neighborhood: 'Médina',
  manual_locality: null,
  phone_country_code: '221',
  phone_number: '771234567',
  latitude: 14.6937,
  longitude: -17.4441,
});

/** Appels faits vers SasPay (réseau simulé) : adresse, corps et en-tête d'autorisation. */
const saaspayCalls: Array<{
  url: string;
  body: Record<string, unknown>;
  authorization: string | null;
}> = [];
const realFetch = globalThis.fetch;

function transactionEvent(
  name: string,
  tx: string,
  reference: string | null,
  overrides: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    event: name,
    data: {
      id: tx,
      fee: '158.00',
      type: 'PAIEMENT',
      amount: '3000.00',
      msisdn: FAKE_PHONE,
      status: 'SUCCESS',
      charged: '3158.00',
      country: 'SN',
      network: 'wave_sn',
      currency: 'XOF',
      metadata: reference ? { nearesto_reference: reference } : {},
      reference: '9a9610c3804640aebbe9cf467afc0e27',
      net_amount: '3000.00',
      fee_charge_mode: 'ADD_ON',
      ...overrides,
    },
  });
}

function webhook(raw: string, secret: string = config.webhookSecret) {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', secret).update(`${timestamp}.${raw}`, 'utf8').digest('hex');
  return handlePaymentWebhook(
    new Request('http://localhost:3100/api/webhooks/payments/saaspay', {
      method: 'POST',
      headers: { 'x-webhook-timestamp': String(timestamp), 'x-webhook-signature': signature },
      body: raw,
    }),
    'saaspay',
  );
}

async function state() {
  const sub = await admin
    .from('subscriptions')
    .select('status, expires_at, amount_minor')
    .eq('restaurant_id', restaurantId)
    .single();
  const rest = await admin
    .from('restaurants')
    .select('status, is_publicly_visible')
    .eq('id', restaurantId)
    .single();
  return { subscription: sub.data, restaurant: rest.data };
}

beforeAll(async () => {
  local = localSupabase();
  holder.url = local.url;
  admin = createClient(local.url, local.serviceKey, noSession);
  holder.admin = admin;

  // Seul l'appel à SasPay est simulé ; tout le reste (la base locale) passe par le vrai réseau.
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('https://sandbox-api.saspay.me/')) {
      saaspayCalls.push({
        url,
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        authorization: new Headers(init?.headers).get('authorization'),
      });
      return new Response(
        JSON.stringify({
          success: true,
          data: { id: SESSION_ID, checkout_url: 'https://sandbox-checkout.saspay.me/essai' },
          code: 201,
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    }
    return realFetch(input, init);
  });

  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'lecture du Sénégal (données de départ chargées ?)').toBeNull();
  countryId = country.data!.id as string;
  const region = await admin
    .from('administrative_regions')
    .select('id')
    .eq('country_id', countryId)
    .is('parent_id', null)
    .limit(1)
    .single();
  expect(region.error, 'une région du Sénégal').toBeNull();
  regionId = region.data!.id as string;
  const department = await admin
    .from('administrative_regions')
    .select('id')
    .eq('parent_id', regionId)
    .limit(1)
    .single();
  expect(department.error, 'un département de cette région').toBeNull();
  departmentId = department.data!.id as string;

  // Wave activé pour le Sénégal le temps de l'essai (aucune ligne n'existe par défaut).
  const existing = await admin
    .from('country_payment_methods')
    .select('method')
    .eq('country_id', countryId)
    .eq('method', 'wave');
  if (existing.data?.length) {
    await admin
      .from('country_payment_methods')
      .update({ is_active: true })
      .eq('country_id', countryId)
      .eq('method', 'wave');
  } else {
    expect(
      (
        await admin
          .from('country_payment_methods')
          .insert({ country_id: countryId, method: 'wave', is_active: true })
      ).error,
    ).toBeNull();
    insertedMethods.push('wave');
  }

  const email = `saaspay-${randomUUID()}@exemple.test`;
  const created = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: `Essai Restaurateur ${RUN}` },
  });
  const id = created.data.user?.id;
  expect(id, 'création du compte').toBeDefined();
  createdUsers.push(id!);
  const client = createClient(local.url, local.anonKey, noSession);
  expect((await client.auth.signInWithPassword({ email, password: PASSWORD })).error).toBeNull();
  owner = { id: id!, client, email };

  restaurantId = await insertRestaurant(
    owner.client as never,
    owner.id,
    columns() as never,
    'Africa/Dakar',
  );
  expect(
    (await admin.from('restaurants').update({ status: 'pending_payment' }).eq('id', restaurantId))
      .error,
  ).toBeNull();
}, 60_000);

afterAll(async () => {
  vi.restoreAllMocks();
  // Le journal financier ne se supprime jamais : le restaurant est archivé (invisible) et le compte gardé avec ses paiements.
  if (restaurantId)
    await admin.from('restaurants').update({ status: 'archived' }).eq('id', restaurantId);
  for (const method of insertedMethods) {
    await admin
      .from('country_payment_methods')
      .delete()
      .eq('country_id', countryId)
      .eq('method', method);
  }
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe('démarrage d’un paiement SasPay (base et RLS réelles)', () => {
  it('lit l’identité du restaurateur sous la RLS, crée la session chez SasPay et enregistre son identifiant', async () => {
    const result = await startSubscriptionPayment({
      supabase: owner.client as never,
      restaurantId,
      method: 'wave',
      locale: 'fr',
      requestId: 'req_essai',
      userId: owner.id,
    });
    expect(result).toMatchObject({
      outcome: 'redirect',
      redirectUrl: 'https://sandbox-checkout.saspay.me/essai',
    });
    if (result.outcome !== 'redirect') return;

    // Ce qui est parti chez SasPay : le prix de la BASE, notre référence, l'identité DU restaurateur, la clé en en-tête.
    expect(saaspayCalls).toHaveLength(1);
    const call = saaspayCalls[0]!;
    expect(call.url).toBe('https://sandbox-api.saspay.me/api/v1/checkout-sessions/');
    expect(call.authorization).toBe(`Bearer ${config.apiKey}`);
    expect(call.body).toMatchObject({
      amount: '3000.00',
      currency: 'XOF',
      country: 'SN',
      customer_name: `Essai Restaurateur ${RUN}`,
      customer_email: owner.email,
      metadata: { nearesto_reference: result.reference },
      fee_charge_mode: 'DEDUCTED',
    });

    // Ce qui est enregistré chez nous : l'identifiant de SESSION, jamais le nom ni l'e-mail du payeur.
    const row = await admin
      .from('payments')
      .select('*')
      .eq('internal_reference', result.reference)
      .single();
    expect(row.data).toMatchObject({
      status: 'pending',
      amount_minor: 3000,
      currency_code: 'XOF',
      provider_code: 'saaspay',
      provider_reference: SESSION_ID,
      method: 'wave',
    });
    const stored = JSON.stringify(row.data);
    expect(stored).not.toContain(owner.email);
    expect(stored).not.toContain(`Essai Restaurateur ${RUN}`);
  });
});

describe('webhook SasPay : de la signature à la visibilité publique', () => {
  let reference: string;
  let paymentId: string;
  const tx = `tx-${RUN}`;

  beforeAll(async () => {
    const pending = await admin
      .from('payments')
      .select('id, internal_reference')
      .eq('restaurant_id', restaurantId)
      .eq('status', 'pending')
      .single();
    reference = pending.data!.internal_reference as string;
    paymentId = pending.data!.id as string;
  });

  it('une signature falsifiée répond 401 : rien n’est enregistré', async () => {
    const raw = transactionEvent('transaction.success', `${tx}-faux`, reference);
    const response = await webhook(raw, 'un-autre-secret-de-plus-de-32-caracteres!');
    expect(response.status).toBe(401);
    const stored = await admin
      .from('webhook_events')
      .select('id')
      .eq('provider_event_id', `transaction.success:${tx}-faux`);
    expect(stored.data).toEqual([]);
  });

  it('« transaction.created » est notée sans rien changer', async () => {
    const response = await webhook(
      transactionEvent('transaction.created', tx, reference, {
        status: 'PENDING',
        fee: '0.00',
        charged: '3000.00',
        fee_charge_mode: 'DEDUCTED',
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: 'noted' });
    expect(await state()).toMatchObject({ subscription: { status: 'pending' } });
  });

  it('un montant demandé différent du prix de la base est conservé « ignoré » et n’active rien', async () => {
    const response = await webhook(
      transactionEvent('transaction.success', `${tx}-montant`, reference, {
        amount: '1.00',
        charged: '1.00',
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: 'ignored', reason: 'amount_mismatch' });
    expect(await state()).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { is_publicly_visible: false },
    });
  });

  it('un payeur qui a payé MOINS que le prix n’active rien', async () => {
    const response = await webhook(
      transactionEvent('transaction.success', `${tx}-moins`, reference, { charged: '2000.00' }),
    );
    expect(await response.json()).toMatchObject({ outcome: 'ignored', reason: 'amount_mismatch' });
    expect((await state()).subscription?.status).toBe('pending');
  });

  it('un paiement sans notre référence est CONSERVÉ « ignoré » avec une trace d’audit, et n’active rien', async () => {
    const response = await webhook(transactionEvent('transaction.success', `${tx}-sansref`, null));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: 'ignored', reason: 'unknown_reference' });
    const stored = await admin
      .from('webhook_events')
      .select('processing_status, last_error')
      .eq('provider_event_id', `transaction.success:${tx}-sansref`)
      .single();
    expect(stored.data).toEqual({ processing_status: 'ignored', last_error: 'unknown_reference' });
    expect((await state()).subscription?.status).toBe('pending');
  });

  it('un événement sans objet (« webhook.test », retrait) répond 200 sans rien enregistrer', async () => {
    for (const raw of [
      JSON.stringify({ event: 'webhook.test', data: {} }),
      JSON.stringify({ event: 'settlement.success', data: { id: 'x' } }),
    ]) {
      const response = await webhook(raw);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ outcome: 'ignored', reason: 'not_a_payment_event' });
    }
  });

  it('« transaction.success » (frais ADD_ON) active l’abonnement, le restaurant et sa visibilité, sans écraser la session', async () => {
    revalidateTag.mockClear();
    const response = await webhook(transactionEvent('transaction.success', tx, reference));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: 'confirmed' });

    const after = await state();
    expect(after.subscription).toMatchObject({ status: 'active', amount_minor: 3000 });
    expect(new Date(after.subscription!.expires_at as string).getTime()).toBeGreaterThan(
      Date.now() + 27 * 86_400_000,
    );
    expect(after.restaurant).toEqual({ status: 'active', is_publicly_visible: true });

    // L'identifiant de SESSION enregistré au départ est conservé : celui du webhook est la transaction (autre valeur).
    const payment = await admin
      .from('payments')
      .select('status, provider_reference, amount_minor')
      .eq('id', paymentId)
      .single();
    expect(payment.data).toEqual({
      status: 'succeeded',
      provider_reference: SESSION_ID,
      amount_minor: 3000,
    });
    // Les pages publiques sont invalidées (phase 17).
    expect(revalidateTag).toHaveBeenCalled();
  });

  it('le numéro de téléphone du payeur n’est enregistré nulle part (événements, opérations, audit)', async () => {
    const events = await admin.from('webhook_events').select('*').like('provider_event_id', `%${tx}%`);
    expect((events.data ?? []).length).toBeGreaterThanOrEqual(3);
    const ops = await admin.from('payment_transactions').select('*').eq('payment_id', paymentId);
    expect(ops.data).toHaveLength(1);
    expect(ops.data![0]).toMatchObject({ type: 'charge', status: 'succeeded', amount_minor: 3000 });
    const audit = await admin
      .from('audit_logs')
      .select('action, after_state')
      .in('action', ['payment.confirm', 'subscription.activate', 'restaurant.activate', 'payment.reject']);
    const everything = JSON.stringify([events.data, ops.data, audit.data]);
    expect(everything).not.toContain(FAKE_PHONE);
    expect(everything).not.toContain('msisdn');
    expect(everything).not.toContain(owner.email);
  });

  it('SasPay réessaie 5 fois la même notification : aucun effet supplémentaire', async () => {
    const before = await state();
    const raw = transactionEvent('transaction.success', tx, reference);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await webhook(raw);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ received: true, outcome: 'duplicate' });
    }
    expect((await state()).subscription?.expires_at).toBe(before.subscription?.expires_at);
    const ops = await admin.from('payment_transactions').select('id').eq('payment_id', paymentId);
    expect(ops.data).toHaveLength(1);
  });

  it('un échec tardif ne défait pas un paiement confirmé', async () => {
    const response = await webhook(
      transactionEvent('transaction.failed', `${tx}-tardif`, reference, {
        status: 'FAILED',
        charged: '0.00',
      }),
    );
    expect(await response.json()).toMatchObject({ outcome: 'ignored', reason: 'stale_event' });
    expect((await state()).subscription?.status).toBe('active');
  });
});
