import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signMockWebhook } from '../../src/lib/payments/mock-signing';
import { createRegistry } from '../../src/lib/payments/registry';
import { MemoryRateLimiter } from '../../src/lib/security/rate-limit';
import { localSupabase, type LocalSupabase } from './helpers';

// « server-only » protège le code serveur d'une importation par le navigateur ; un test Node peut l'importer.
vi.mock('server-only', () => ({}));

const MOCK_SECRET = 'essai-secret-prestataire-simule-0123456789';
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
  getRegistry: async () => createRegistry({ enabled: ['mock'], mockSecret: MOCK_SECRET }),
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
const { NotFoundError } = await import('../../src/lib/security/errors');

// Paiement d'un abonnement (prompt 18) avec la VRAIE base locale et la VRAIE API :
//  - le code TypeScript et les fonctions SQL se comprennent (noms des paramètres, forme des réponses, lectures sous la RLS) ;
//  - un restaurateur ne peut ni confirmer un paiement, ni appeler les fonctions de traitement, ni écrire dans les tables de
//    paiement, ni lire les paiements d'un autre restaurateur ;
//  - un webhook falsifié ne change rien ; un webhook signé, avec le bon montant, active l'abonnement et rend le restaurant visible ;
//    le même événement rejoué n'a aucun effet.
// Le journal financier est IMMUABLE (ajout seul, clés étrangères restrictives) : ces essais laissent donc des lignes de paiement
// en base locale jusqu'au prochain « supabase db reset ». Le restaurant d'essai est ARCHIVÉ à la fin (jamais visible du public).

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const PASSWORD = `Essai-${randomUUID()}`;
const RUN = randomUUID().slice(0, 8);

let local: LocalSupabase;
let admin: SupabaseClient;
let anon: SupabaseClient;
let countryId: string;
let regionId: string;
let departmentId: string;

type Account = { id: string; client: SupabaseClient };
let a: Account;
let b: Account;
let restaurantId: string;
let slug: string;
const createdUsers: string[] = [];
const insertedMethods: string[] = [];

async function account(label: string): Promise<Account> {
  const email = `paiement-${label}-${randomUUID()}@exemple.test`;
  const created = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: `Essai ${label}` },
  });
  const id = created.data.user?.id;
  expect(id, `création du compte ${label}`).toBeDefined();
  createdUsers.push(id!);
  const client = createClient(local.url, local.anonKey, noSession);
  expect(
    (await client.auth.signInWithPassword({ email, password: PASSWORD })).error,
    `connexion ${label}`,
  ).toBeNull();
  return { id: id!, client };
}

const columns = (suffix: string) => ({
  name: `Paiement ${suffix}`,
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

function webhook(body: object, headers?: Record<string, string>) {
  const raw = JSON.stringify(body);
  return handlePaymentWebhook(
    new Request('http://localhost:3100/api/webhooks/payments/mock', {
      method: 'POST',
      headers: headers ?? signMockWebhook(MOCK_SECRET, raw),
      body: raw,
    }),
    'mock',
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
  anon = createClient(local.url, local.anonKey, noSession);

  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'lecture du Sénégal (données de départ chargées ?)').toBeNull();
  countryId = country.data!.id as string;

  // Le Sénégal exige une région et un département : un restaurant en attente de paiement a une fiche complète.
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

  // Moyens de paiement activés pour le Sénégal le temps de l'essai (aucune ligne n'existe par défaut).
  for (const method of ['wave', 'card']) {
    const existing = await admin
      .from('country_payment_methods')
      .select('method')
      .eq('country_id', countryId)
      .eq('method', method);
    if (existing.data?.length) {
      await admin
        .from('country_payment_methods')
        .update({ is_active: true })
        .eq('country_id', countryId)
        .eq('method', method);
    } else {
      expect(
        (
          await admin
            .from('country_payment_methods')
            .insert({ country_id: countryId, method, is_active: true })
        ).error,
      ).toBeNull();
      insertedMethods.push(method);
    }
  }

  a = await account('a');
  b = await account('b');
  restaurantId = await insertRestaurant(
    a.client as never,
    a.id,
    columns('A') as never,
    'Africa/Dakar',
  );
  // Le serveur passe le brouillon en « attente de paiement » (même transition que markPendingPayment).
  expect(
    (await admin.from('restaurants').update({ status: 'pending_payment' }).eq('id', restaurantId))
      .error,
  ).toBeNull();
  slug = (await admin.from('restaurants').select('slug').eq('id', restaurantId).single()).data!
    .slug as string;
}, 60_000);

afterAll(async () => {
  // Le journal financier ne se supprime jamais : le restaurant est archivé (invisible) et les comptes gardés avec leurs paiements.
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

describe('démarrage d’un paiement (code TypeScript, base et RLS réelles)', () => {
  let reference: string;

  it('crée une tentative « en attente » dont le montant vient de pricing_plans', async () => {
    const result = await startSubscriptionPayment({
      supabase: a.client as never,
      restaurantId,
      method: 'wave',
      locale: 'fr',
      requestId: 'req_essai',
    });
    expect(result.outcome).toBe('redirect');
    if (result.outcome !== 'redirect') return;
    reference = result.reference;
    expect(result.redirectUrl).toBe(`/fr/dashboard/subscriptions/return?ref=${reference}`);

    const row = await admin
      .from('payments')
      .select('*')
      .eq('internal_reference', reference)
      .single();
    expect(row.data).toMatchObject({
      status: 'pending',
      amount_minor: 3000,
      currency_code: 'XOF',
      provider_code: 'mock',
      method: 'wave',
      purpose: 'subscription',
    });
    expect(row.data?.provider_reference).toMatch(/^mock_[0-9a-f]{16}$/);
    expect(await state()).toMatchObject({
      restaurant: { status: 'pending_payment', is_publicly_visible: false },
    });
  });

  it('une seconde tentative récente renvoie la tentative en cours', async () => {
    const result = await startSubscriptionPayment({
      supabase: a.client as never,
      restaurantId,
      method: 'card',
      locale: 'fr',
      requestId: 'req_essai',
    });
    expect(result).toEqual({ outcome: 'in_progress', reference });
  });

  it('un autre restaurateur ne peut pas payer pour ce restaurant (la RLS ne le lui montre pas)', async () => {
    await expect(
      startSubscriptionPayment({
        supabase: b.client as never,
        restaurantId,
        method: 'wave',
        locale: 'fr',
        requestId: 'req_essai',
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('un moyen non activé dans le pays est refusé', async () => {
    const result = await startSubscriptionPayment({
      supabase: a.client as never,
      restaurantId,
      method: 'mtn_momo',
      locale: 'fr',
      requestId: 'req_essai',
    });
    expect(result).toEqual({ outcome: 'unavailable', reason: 'method_unavailable' });
  });

  it('le restaurateur lit son paiement ; l’autre restaurateur n’en voit aucun', async () => {
    const own = await a.client
      .from('payments')
      .select('internal_reference, status, amount_minor')
      .eq('internal_reference', reference);
    expect(own.data).toEqual([
      { internal_reference: reference, status: 'pending', amount_minor: 3000 },
    ]);
    const other = await b.client.from('payments').select('id').eq('internal_reference', reference);
    expect(other.data).toEqual([]);
  });
});

describe('aucun client ne confirme ni n’écrit (API réelle)', () => {
  it('un restaurateur ne peut appeler ni le traitement du webhook ni le démarrage d’un paiement', async () => {
    const hook = await a.client.rpc('process_payment_webhook', {
      p_provider_code: 'mock',
      p_event_id: 'essai-client',
      p_event_type: 'payment.succeeded',
      p_internal_reference: 'PAY-0123456789ABCDEF0123',
      p_payload: {},
    });
    expect(hook.error).not.toBeNull();
    const begin = await a.client.rpc('begin_subscription_payment', {
      p_restaurant_id: restaurantId,
      p_provider_code: 'mock',
      p_method: 'wave',
      p_pricing_plan_id: randomUUID(),
    });
    expect(begin.error).not.toBeNull();
    // Un visiteur non plus.
    expect(
      (
        await anon.rpc('process_payment_webhook', {
          p_provider_code: 'mock',
          p_event_id: 'essai-anon',
          p_event_type: 'payment.succeeded',
          p_internal_reference: 'PAY-0123456789ABCDEF0123',
          p_payload: {},
        })
      ).error,
    ).not.toBeNull();
  });

  it('un restaurateur ne peut ni activer son abonnement, ni créer ou confirmer un paiement, ni fabriquer un événement', async () => {
    await a.client
      .from('subscriptions')
      .update({ status: 'active', expires_at: '2099-01-01T00:00:00Z' })
      .eq('restaurant_id', restaurantId);
    await a.client
      .from('payments')
      .update({ status: 'succeeded' })
      .eq('restaurant_id', restaurantId);
    const insertPayment = await a.client.from('payments').insert({
      restaurant_id: restaurantId,
      amount_minor: 1,
      currency_code: 'XOF',
      provider_code: 'mock',
      purpose: 'sponsorship',
    });
    expect(insertPayment.error).not.toBeNull();
    const insertEvent = await a.client
      .from('webhook_events')
      .insert({ provider_code: 'mock', provider_event_id: 'essai-faux', signature_verified: true });
    expect(insertEvent.error).not.toBeNull();

    expect(await state()).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { status: 'pending_payment', is_publicly_visible: false },
    });
    const payments = await admin
      .from('payments')
      .select('status')
      .eq('restaurant_id', restaurantId);
    expect(payments.data).toEqual([{ status: 'pending' }]);
  });
});

describe('webhook : de la signature à la visibilité publique', () => {
  let reference: string;
  let amount: number;
  let providerReference: string;

  beforeAll(async () => {
    const pending = await admin
      .from('payments')
      .select('internal_reference, amount_minor, provider_reference')
      .eq('restaurant_id', restaurantId)
      .eq('status', 'pending')
      .single();
    reference = pending.data!.internal_reference as string;
    amount = pending.data!.amount_minor as number;
    providerReference = pending.data!.provider_reference as string;
  });

  // Identifiants d'événements UNIQUES à chaque exécution : le journal des événements est immuable pour ceux qui ont produit une
  // opération financière, donc un identifiant fixe serait vu comme un doublon à la deuxième exécution.
  const eventId = (id: string) => `${RUN}-${id}`;
  const event = (id: string, extra: Record<string, unknown> = {}) => ({
    id: eventId(id),
    type: 'payment.succeeded',
    reference,
    provider_reference: providerReference,
    amount,
    currency: 'XOF',
    ...extra,
  });

  it('un webhook sans signature ou falsifié répond 401 : rien ne change', async () => {
    expect((await webhook(event('essai-sans-signature'), {})).status).toBe(401);
    const raw = JSON.stringify(event('essai-faux'));
    const forged = signMockWebhook('un-autre-secret-de-plus-de-32-caracteres!', raw);
    expect((await webhook(event('essai-faux'), forged)).status).toBe(401);
    expect(await state()).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { status: 'pending_payment', is_publicly_visible: false },
    });
    const stored = await admin
      .from('webhook_events')
      .select('id')
      .in('provider_event_id', [eventId('essai-sans-signature'), eventId('essai-faux')]);
    expect(stored.data).toEqual([]);
  });

  it('un montant différent de celui de la base est conservé comme « ignoré » et n’active rien', async () => {
    const response = await webhook(event('essai-montant', { amount: 1 }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: 'ignored', reason: 'amount_mismatch' });
    expect(await state()).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { is_publicly_visible: false },
    });
    const stored = await admin
      .from('webhook_events')
      .select('processing_status, last_error')
      .eq('provider_event_id', eventId('essai-montant'))
      .single();
    expect(stored.data).toEqual({ processing_status: 'ignored', last_error: 'amount_mismatch' });
  });

  it('une référence inconnue répond 200 (inutile de réessayer) et n’active rien', async () => {
    const response = await webhook(
      event('essai-inconnu', { reference: 'PAY-FFFFFFFFFFFFFFFFFFFF' }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      outcome: 'ignored',
      reason: 'unknown_reference',
    });
  });

  it('un événement signé avec le bon montant active l’abonnement, le restaurant et sa visibilité publique', async () => {
    revalidateTag.mockClear();
    const response = await webhook(event('essai-succes'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: 'confirmed' });

    const after = await state();
    expect(after.subscription).toMatchObject({ status: 'active', amount_minor: 3000 });
    expect(new Date(after.subscription!.expires_at as string).getTime()).toBeGreaterThan(
      Date.now() + 27 * 86_400_000,
    );
    expect(after.restaurant).toEqual({ status: 'active', is_publicly_visible: true });

    const payment = await admin
      .from('payments')
      .select('status, provider_reference, confirmed_at')
      .eq('internal_reference', reference)
      .single();
    expect(payment.data).toMatchObject({
      status: 'succeeded',
      provider_reference: providerReference,
    });
    expect(payment.data?.confirmed_at).not.toBeNull();

    // Les pages publiques du restaurant sont invalidées (phase 17) : la fiche devient visible tout de suite.
    expect(revalidateTag).toHaveBeenCalled();
    expect(JSON.stringify(revalidateTag.mock.calls)).toContain(slug);

    // Le public voit le restaurant dans la vue publique.
    const publicView = await anon.from('public_restaurants').select('slug').eq('slug', slug);
    expect(publicView.data).toEqual([{ slug }]);

    // Le restaurateur voit son paiement confirmé et ses opérations (sans la charge brute).
    const ops = await a.client
      .from('payment_transactions')
      .select('type, status, amount_minor, currency_code');
    expect(ops.data).toEqual([
      { type: 'charge', status: 'succeeded', amount_minor: 3000, currency_code: 'XOF' },
    ]);
    expect((await b.client.from('payment_transactions').select('id')).data).toEqual([]);
  });

  it('le même événement rejoué, puis un second événement de succès, n’ont aucun effet', async () => {
    const before = await state();
    const duplicate = await webhook(event('essai-succes'));
    expect(await duplicate.json()).toEqual({ received: true, outcome: 'duplicate' });
    const second = await webhook(event('essai-succes-bis'));
    expect(await second.json()).toEqual({ received: true, outcome: 'already_confirmed' });
    expect((await state()).subscription?.expires_at).toBe(before.subscription?.expires_at);
    const ops = await admin
      .from('payment_transactions')
      .select('id')
      .eq(
        'payment_id',
        (await admin.from('payments').select('id').eq('internal_reference', reference).single())
          .data!.id,
      );
    expect(ops.data).toHaveLength(1);
  });

  it('un échec tardif ne défait pas un paiement confirmé', async () => {
    const response = await webhook(
      event('essai-echec-tardif', { type: 'payment.failed', failure_code: 'timeout' }),
    );
    expect(await response.json()).toMatchObject({ outcome: 'ignored', reason: 'stale_event' });
    expect((await state()).subscription?.status).toBe('active');
  });

  it('un remboursement signalé par le prestataire est enregistré sans toucher à l’abonnement', async () => {
    const before = await state();
    const response = await webhook(
      event('essai-remb', {
        type: 'refund.succeeded',
        provider_reference: `mockrf_${RUN}`,
        amount: 1000,
      }),
    );
    expect(await response.json()).toEqual({ received: true, outcome: 'refunded' });
    const payment = await admin
      .from('payments')
      .select('status')
      .eq('internal_reference', reference)
      .single();
    expect(payment.data?.status).toBe('partially_refunded');
    expect((await state()).subscription).toEqual(before.subscription);
  });

  it('chaque transition est dans le journal d’audit, sans donnée personnelle', async () => {
    const logs = await admin
      .from('audit_logs')
      .select('action, after_state')
      .in('action', [
        'payment.confirm',
        'subscription.activate',
        'restaurant.activate',
        'payment.reject',
      ]);
    const actions = (logs.data ?? []).map((row) => row.action);
    for (const expected of ['payment.confirm', 'subscription.activate', 'restaurant.activate'])
      expect(actions).toContain(expected);
    expect(JSON.stringify(logs.data)).not.toMatch(/771234567|@exemple\.test/);
  });
});
