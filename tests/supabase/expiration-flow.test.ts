import { randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signMockWebhook } from '../../src/lib/payments/mock-signing';
import { createRegistry } from '../../src/lib/payments/registry';
import { MemoryRateLimiter } from '../../src/lib/security/rate-limit';
import { localSupabase, type LocalSupabase } from './helpers';

// « server-only » protège le code serveur d'une importation par le navigateur ; un test Node peut l'importer.
vi.mock('server-only', () => ({}));

const MOCK_SECRET = 'essai-secret-prestataire-simule-0123456789';
const CRON_SECRET = 'essai-secret-de-tache-0123456789abcdefghij';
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
// Aucun SMTP configuré dans cet environnement : la tâche ne peut pas envoyer d'e-mail seule (les essais lui passent un faux transport).
vi.mock('@/lib/env/server', () => ({ serverEnv: { CRON_SECRET } }));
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

const { runExpirationJob } =
  await import('../../src/features/subscriptions/services/expiration-job');
const { expireDueSubscriptions } =
  await import('../../src/features/subscriptions/services/expiration');
const { handleExpireSubscriptionsCron } =
  await import('../../src/features/subscriptions/services/cron-route');
const { deliverPendingEmails } =
  await import('../../src/features/notifications/services/email-delivery');
const { listNotifications, countUnreadNotifications } =
  await import('../../src/features/notifications/queries/notifications');
const { startSubscriptionPayment } =
  await import('../../src/features/subscriptions/services/start-payment');
const { handlePaymentWebhook } =
  await import('../../src/features/subscriptions/services/webhook-route');
const { loadMessages } = await import('../../src/i18n/messages');

// Expiration automatique (prompt 19) avec la VRAIE base locale et la VRAIE API : le code TypeScript et les fonctions SQL se
// comprennent (noms des paramètres, forme des réponses) et :
//  - un abonnement échu est expiré, son restaurant devient inactif et invisible (vue publique et recherche), le propriétaire garde
//    l'accès à son restaurant, à son abonnement et à ses notifications ;
//  - l'horloge est celle de la base : une date d'échéance passée suffit, et même avant le passage de la tâche le restaurant échu
//    n'apparaît déjà plus (filet de sécurité) ;
//  - rejouer la tâche ne change rien ; des exécutions CONCURRENTES ne traitent jamais deux fois la même ligne (ni abonnement, ni
//    notification, ni e-mail) ;
//  - un renouvellement confirmé par un webhook signé rend le restaurant actif et visible, et prévient son propriétaire ;
//  - rappels J-7, J-3 et J-1 : un seul par échéance, même rejoués ;
//  - la route de la tâche refuse tout appel sans le secret, et ne change alors rien.
// Le journal financier est IMMUABLE : ces essais laissent des paiements en base locale jusqu'au prochain « supabase db reset ».
// Les restaurants d'essai sont ARCHIVÉS à la fin (jamais visibles du public).

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const PASSWORD = `Essai-${randomUUID()}`;
const DAY = 86_400_000;
const RUN = randomUUID().slice(0, 8);
/** Identifiant de requête UNIQUE à chaque exécution du test (le journal des tâches garde les lignes des exécutions précédentes). */
const rid = (name: string) => `req_${RUN}_${name}`;

let local: LocalSupabase;
let admin: SupabaseClient;
let anon: SupabaseClient;
let countryId: string;
let regionId: string;
let departmentId: string;

type Account = { id: string; email: string; client: SupabaseClient };
let a: Account;
let b: Account;
const createdUsers: string[] = [];
const createdRestaurants: string[] = [];
const insertedMethods: string[] = [];

type FakeMail = { to: string; subject: string; text: string };
function fakeMailer() {
  const sent: FakeMail[] = [];
  return { sent, mailer: { send: async (message: FakeMail) => void sent.push(message) } };
}

async function account(label: string): Promise<Account> {
  const email = `expiration-${label}-${randomUUID()}@exemple.test`;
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
  return { id: id!, email, client };
}

type Made = { id: string; slug: string; name: string };

/**
 * Restaurant d'un restaurateur avec son abonnement : `expiresInMs` négatif = échéance dépassée. Fiche complète du Sénégal ; le
 * restaurant est « active » avec un abonnement « active » (ou le statut demandé).
 */
async function makeRestaurant(
  owner: Account,
  label: string,
  expiresInMs: number,
  options: { restaurantStatus?: string; subscriptionStatus?: string } = {},
): Promise<Made> {
  const slug = `expiration-${label}-${randomBytes(3).toString('hex')}`.toLowerCase();
  const name = `Chez Expiration ${label} ${randomBytes(2).toString('hex')}`;
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: owner.id,
      slug,
      name,
      country_id: countryId,
      region_id: regionId,
      department_id: departmentId,
      neighborhood: 'Médina',
      phone_country_code: '221',
      phone_number: '771234567',
      latitude: 14.6937,
      longitude: -17.4441,
    })
    .select('id')
    .single();
  expect(inserted.error, `création du restaurant ${label}`).toBeNull();
  const id = inserted.data!.id as string;
  createdRestaurants.push(id);

  const subscription = await admin
    .from('subscriptions')
    .update({
      status: options.subscriptionStatus ?? 'active',
      amount_minor: 3000,
      currency_code: 'XOF',
      started_at: new Date(Date.now() - 400 * DAY).toISOString(),
      expires_at: new Date(Date.now() + expiresInMs).toISOString(),
    })
    .eq('restaurant_id', id);
  expect(subscription.error, `abonnement de ${label}`).toBeNull();
  const status = await admin
    .from('restaurants')
    .update({ status: options.restaurantStatus ?? 'active' })
    .eq('id', id);
  expect(status.error, `statut de ${label}`).toBeNull();
  return { id, slug, name };
}

async function stateOf(restaurantId: string) {
  const subscription = await admin
    .from('subscriptions')
    .select('status, expires_at')
    .eq('restaurant_id', restaurantId)
    .single();
  const restaurant = await admin
    .from('restaurants')
    .select('status, is_publicly_visible')
    .eq('id', restaurantId)
    .single();
  expect(subscription.error).toBeNull();
  expect(restaurant.error).toBeNull();
  return `${restaurant.data!.status}/${restaurant.data!.is_publicly_visible}/${subscription.data!.status}`;
}

/** Le visiteur voit-il ce restaurant, par la vue publique ET par la recherche ? */
async function publiclyVisible(restaurant: Made): Promise<{ view: boolean; search: boolean }> {
  const view = await anon.from('public_restaurants').select('slug').eq('slug', restaurant.slug);
  expect(view.error).toBeNull();
  const search = await anon.rpc('search_restaurants', {
    p_query: restaurant.name,
    p_country_id: countryId,
    p_limit: 50,
  });
  expect(search.error).toBeNull();
  const rows = (search.data ?? []) as Array<{ slug: string }>;
  return {
    view: (view.data ?? []).length > 0,
    search: rows.some((row) => row.slug === restaurant.slug),
  };
}

async function notificationsOf(restaurantId: string, type: string) {
  const { data, error } = await admin
    .from('notifications')
    .select(
      'id, channel, payload, locale, user_id, read_at, sent_at, delivery_attempts, dedupe_key',
    )
    .eq('restaurant_id', restaurantId)
    .eq('type', type)
    .order('channel');
  expect(error).toBeNull();
  return (data ?? []).sort((x, y) => String(x.channel).localeCompare(String(y.channel)));
}

async function auditCount(action: string, resourceId: string): Promise<number> {
  const { count, error } = await admin
    .from('audit_logs')
    .select('id', { count: 'exact', head: true })
    .eq('action', action)
    .eq('resource_id', resourceId);
  expect(error).toBeNull();
  return count ?? 0;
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
}, 60_000);

afterAll(async () => {
  // Le journal financier ne se supprime jamais : les restaurants sont archivés (invisibles) et les comptes gardés avec leurs données.
  for (const id of createdRestaurants) {
    await admin.from('restaurants').update({ status: 'archived' }).eq('id', id);
  }
  for (const method of insertedMethods) {
    await admin
      .from('country_payment_methods')
      .delete()
      .eq('country_id', countryId)
      .eq('method', method);
  }
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe('expiration : un abonnement échu est détecté, le restaurant devient inactif et invisible', () => {
  let r1: Made;

  it('avant le passage de la tâche, un restaurant échu n’apparaît DÉJÀ plus (filet de sécurité à la lecture)', async () => {
    r1 = await makeRestaurant(a, 'r1', -2 * DAY);
    // Le champ dérivé n'a pas encore été recalculé (la tâche n'est pas passée) : le retard est réel...
    expect(await stateOf(r1.id)).toBe('active/true/active');
    // ... mais ni la vue publique ni la recherche ne le montrent.
    expect(await publiclyVisible(r1)).toEqual({ view: false, search: false });
  });

  it('la tâche expire l’abonnement, désactive le restaurant, invalide ses pages publiques et clôt son journal', async () => {
    const { sent, mailer } = fakeMailer();
    revalidateTag.mockClear();
    const summary = await runExpirationJob({ requestId: rid('1'), admin: admin as never, mailer });

    expect(summary.status === 'succeeded' || summary.status === 'partial').toBe(true);
    expect(summary.expired).toBeGreaterThanOrEqual(1);
    expect(await stateOf(r1.id)).toBe('inactive/false/expired');
    expect(await publiclyVisible(r1)).toEqual({ view: false, search: false });
    // La page publique du restaurant est invalidée tout de suite (pas dix minutes de retard).
    expect(revalidateTag.mock.calls.map((call) => call[0])).toContain(`restaurant:${r1.slug}`);
    // Le journal d'exécution consigne le résultat.
    const run = await admin
      .from('scheduled_job_runs')
      .select('status, processed_count, finished_at, request_id, details')
      .eq('request_id', rid('1'))
      .single();
    expect(run.error).toBeNull();
    expect(run.data).toMatchObject({ request_id: rid('1') });
    expect(run.data!.finished_at).not.toBeNull();
    expect(['succeeded', 'partial']).toContain(run.data!.status);
    // L'audit : un acteur système (aucun utilisateur), une ligne par opération.
    expect(
      await auditCount(
        'subscription.expire',
        (await admin.from('subscriptions').select('id').eq('restaurant_id', r1.id).single()).data!
          .id as string,
      ),
    ).toBe(1);
    expect(await auditCount('restaurant.deactivate', r1.id)).toBe(1);
    // Un e-mail est parti, dans la langue du propriétaire, avec le nom du restaurant et le lien vers ses abonnements.
    const mail = sent.find((message) => message.to === a.email && message.text.includes(r1.name));
    expect(mail, 'e-mail d’expiration').toBeDefined();
    expect(mail!.subject).toContain('a expiré');
    expect(mail!.text).toContain('http://localhost:3100/fr/dashboard/subscriptions');
  });

  it('le propriétaire GARDE l’accès à son restaurant, à son abonnement et à ses notifications', async () => {
    const restaurant = await a.client
      .from('restaurants')
      .select('id, status')
      .eq('id', r1.id)
      .single();
    expect(restaurant.error).toBeNull();
    expect(restaurant.data).toMatchObject({ status: 'inactive' });
    const subscription = await a.client
      .from('subscriptions')
      .select('status')
      .eq('restaurant_id', r1.id)
      .single();
    expect(subscription.data).toMatchObject({ status: 'expired' });

    const mine = await listNotifications(a.client as never, a.id);
    const expired = mine.filter(
      (item) => item.type === 'subscription_expired' && item.restaurantId === r1.id,
    );
    expect(expired).toHaveLength(1);
    expect(expired[0]).toMatchObject({ restaurantName: r1.name, readAt: null });
    expect(await countUnreadNotifications(a.client as never, a.id)).toBeGreaterThanOrEqual(1);
    // Le canal e-mail est la file d'envoi : la liste de l'interface ne l'affiche pas.
    expect(mine.every((item) => item.id !== undefined)).toBe(true);
    const rows = await notificationsOf(r1.id, 'subscription_expired');
    expect(rows.map((row) => row.channel)).toEqual(['email', 'in_app']);
    expect(rows.every((row) => row.locale === 'fr')).toBe(true);
  });

  it('un autre restaurateur ne voit AUCUNE de ces notifications et ne peut ni les modifier ni les supprimer', async () => {
    expect(await listNotifications(b.client as never, b.id)).toEqual([]);
    const foreign = await b.client.from('notifications').select('id').eq('restaurant_id', r1.id);
    expect(foreign.data).toEqual([]);
    const mark = await b.client
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('restaurant_id', r1.id)
      .select('id');
    expect(mark.data ?? []).toEqual([]);
    const removed = await b.client.from('notifications').delete().eq('restaurant_id', r1.id);
    expect(removed.error).not.toBeNull();
  });

  it('un propriétaire marque ses notifications comme lues mais ne modifie rien d’autre', async () => {
    const own = await a.client
      .from('notifications')
      .select('id')
      .eq('restaurant_id', r1.id)
      .eq('channel', 'in_app')
      .single();
    const forbidden = await a.client
      .from('notifications')
      .update({ type: 'payment_failed' })
      .eq('id', own.data!.id);
    expect(forbidden.error).not.toBeNull();
    const sentAt = await a.client
      .from('notifications')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', own.data!.id);
    expect(sentAt.error).not.toBeNull();
    const read = await a.client
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', own.data!.id)
      .select('id');
    expect(read.error).toBeNull();
    expect(read.data).toHaveLength(1);
  });

  it('rejouer la tâche ne change RIEN : aucun audit, aucune notification de plus', async () => {
    const before = {
      notifications: (await notificationsOf(r1.id, 'subscription_expired')).length,
      audit: await auditCount('restaurant.deactivate', r1.id),
    };
    const { sent, mailer } = fakeMailer();
    const second = await runExpirationJob({ requestId: rid('2'), admin: admin as never, mailer });
    expect(second.status === 'succeeded' || second.status === 'partial').toBe(true);
    expect(await stateOf(r1.id)).toBe('inactive/false/expired');
    expect((await notificationsOf(r1.id, 'subscription_expired')).length).toBe(
      before.notifications,
    );
    expect(await auditCount('restaurant.deactivate', r1.id)).toBe(before.audit);
    // Le message d'expiration est déjà parti : il n'est pas renvoyé.
    expect(sent.filter((message) => message.text.includes(r1.name))).toEqual([]);
  });

  it('un renouvellement confirmé par un webhook signé rend le restaurant actif, visible, et prévient le propriétaire', async () => {
    // Le restaurant est désactivé par l'expiration : son propriétaire peut payer (le cahier 6.3, points 4 et 5).
    const started = await startSubscriptionPayment({
      supabase: a.client as never,
      restaurantId: r1.id,
      method: 'wave',
      locale: 'fr',
      requestId: rid('renouvellement'),
      userId: a.id,
    });
    expect(started.outcome).toBe('redirect');
    if (started.outcome !== 'redirect') return;

    // Le paiement lui-même ne change rien tant que le prestataire n'a pas confirmé.
    expect(await stateOf(r1.id)).toBe('inactive/false/expired');

    const payment = await admin
      .from('payments')
      .select('provider_reference, amount_minor, currency_code')
      .eq('internal_reference', started.reference)
      .single();
    const body = JSON.stringify({
      id: `evt-${randomBytes(6).toString('hex')}`,
      type: 'payment.succeeded',
      reference: started.reference,
      provider_reference: payment.data!.provider_reference,
      amount: payment.data!.amount_minor,
      currency: payment.data!.currency_code,
    });
    revalidateTag.mockClear();
    const response = await handlePaymentWebhook(
      new Request('http://localhost:3100/api/webhooks/payments/mock', {
        method: 'POST',
        headers: signMockWebhook(MOCK_SECRET, body),
        body,
      }),
      'mock',
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: 'confirmed' });

    expect(await stateOf(r1.id)).toBe('active/true/active');
    expect(await publiclyVisible(r1)).toEqual({ view: true, search: true });
    expect(revalidateTag.mock.calls.map((call) => call[0])).toContain(`restaurant:${r1.slug}`);
    const reactivated = await notificationsOf(r1.id, 'restaurant_reactivated');
    expect(reactivated.map((row) => row.channel)).toEqual(['in_app']);
    expect(await auditCount('restaurant.activate', r1.id)).toBe(1);

    // Rejouer la tâche juste après ne change rien (l'abonnement est de nouveau actif et à jour).
    await runExpirationJob({
      requestId: rid('3'),
      admin: admin as never,
      mailer: fakeMailer().mailer,
    });
    expect(await stateOf(r1.id)).toBe('active/true/active');
  }, 30_000);
});

describe('expiration : cas où le restaurant ne doit pas changer', () => {
  it('un restaurant suspendu ou archivé garde son statut (l’abonnement expire) et ne reçoit aucune notification', async () => {
    const suspended = await makeRestaurant(a, 'susp', -DAY, { restaurantStatus: 'suspended' });
    const archived = await makeRestaurant(a, 'arch', -DAY, { restaurantStatus: 'archived' });
    await runExpirationJob({
      requestId: rid('4'),
      admin: admin as never,
      mailer: fakeMailer().mailer,
    });
    expect(await stateOf(suspended.id)).toBe('suspended/false/expired');
    expect(await stateOf(archived.id)).toBe('archived/false/expired');
    expect(await notificationsOf(suspended.id, 'subscription_expired')).toEqual([]);
    expect(await notificationsOf(archived.id, 'subscription_expired')).toEqual([]);
  });

  it('un restaurant dont l’abonnement n’est pas échu n’est pas touché', async () => {
    const fine = await makeRestaurant(a, 'fine', 20 * DAY);
    await runExpirationJob({
      requestId: rid('5'),
      admin: admin as never,
      mailer: fakeMailer().mailer,
    });
    expect(await stateOf(fine.id)).toBe('active/true/active');
    expect(await publiclyVisible(fine)).toEqual({ view: true, search: true });
  });
});

describe('rappels J-7, J-3 et J-1 : un seul par échéance', () => {
  it('crée le rappel du bon seuil, une seule fois, même quand la tâche est rejouée', async () => {
    const d1 = await makeRestaurant(b, 'd1', 10 * 3_600_000);
    const d3 = await makeRestaurant(b, 'd3', 2 * DAY);
    const d7 = await makeRestaurant(b, 'd7', 6 * DAY);
    const none = await makeRestaurant(b, 'd0', 12 * DAY);

    const { sent, mailer } = fakeMailer();
    const first = await runExpirationJob({ requestId: rid('6'), admin: admin as never, mailer });
    expect(first.remindersCreated).toBeGreaterThanOrEqual(6);

    const days = async (restaurant: Made) =>
      (await notificationsOf(restaurant.id, 'subscription_expiring')).map(
        (row) => `${row.channel}:${(row.payload as { days: number }).days}`,
      );
    expect(await days(d1)).toEqual(['email:1', 'in_app:1']);
    expect(await days(d3)).toEqual(['email:3', 'in_app:3']);
    expect(await days(d7)).toEqual(['email:7', 'in_app:7']);
    expect(await days(none)).toEqual([]);
    // Le propriétaire les voit dans l'application, dans sa langue ; l'e-mail est parti pour chacun des trois.
    const mine = await listNotifications(b.client as never, b.id);
    expect(
      mine
        .filter((item) => item.type === 'subscription_expiring')
        .map((item) => item.days)
        .sort(),
    ).toEqual([1, 3, 7]);
    expect(
      sent.filter((message) => message.to === b.email && message.subject.includes('expire')),
    ).toHaveLength(3);

    // Rejouée : plus rien de nouveau, aucun nouvel e-mail.
    const second = await runExpirationJob({
      requestId: rid('7'),
      admin: admin as never,
      mailer: fakeMailer().mailer,
    });
    expect(second.remindersCreated).toBe(0);
    for (const restaurant of [d1, d3, d7]) {
      expect((await notificationsOf(restaurant.id, 'subscription_expiring')).length).toBe(2);
    }
  }, 30_000);
});

describe('exécutions concurrentes : jamais de double traitement', () => {
  const count = 10;
  let batch: Made[] = [];

  it('plusieurs lots lancés en même temps traitent chaque abonnement UNE fois (verrou SKIP LOCKED)', async () => {
    batch = [];
    for (let i = 0; i < count; i += 1)
      batch.push(await makeRestaurant(i % 2 === 0 ? a : b, `c${i}`, -3 * 3_600_000));

    // Quatre exécutions simultanées, des lots de trois : elles se partagent les dix lignes sans jamais en prendre une deux fois.
    const results = await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        expireDueSubscriptions(admin as never, { requestId: `${rid('c')}_${index}`, batchSize: 3 }),
      ),
    );
    expect(results.every((result) => result.rpcError === undefined)).toBe(true);
    // Les exécutions ont partagé le travail : la somme couvre au moins tous les abonnements d'essai.
    expect(results.reduce((total, result) => total + result.processed, 0)).toBeGreaterThanOrEqual(
      count,
    );

    for (const restaurant of batch) {
      expect(await stateOf(restaurant.id), restaurant.slug).toBe('inactive/false/expired');
      const subscription = await admin
        .from('subscriptions')
        .select('id')
        .eq('restaurant_id', restaurant.id)
        .single();
      expect(
        await auditCount('subscription.expire', subscription.data!.id as string),
        restaurant.slug,
      ).toBe(1);
      expect(await auditCount('restaurant.deactivate', restaurant.id), restaurant.slug).toBe(1);
      expect(
        (await notificationsOf(restaurant.id, 'subscription_expired')).map((row) => row.channel),
        restaurant.slug,
      ).toEqual(['email', 'in_app']);
    }
  }, 60_000);

  it('plusieurs envois simultanés ne donnent jamais deux e-mails pour le même message (bail)', async () => {
    const { sent, mailer } = fakeMailer();
    const messages = await loadMessages('fr');
    const options = {
      admin: admin as never,
      mailer,
      loadMessages: async () => messages,
      siteUrl: 'http://localhost:3100',
      batchSize: 3,
    };
    const results = await Promise.all([
      deliverPendingEmails(options),
      deliverPendingEmails(options),
      deliverPendingEmails(options),
    ]);
    expect(results.every((result) => result.rpcError === undefined)).toBe(true);

    // Chaque message du lot d'essai est parti exactement une fois : une seule tentative, une date d'envoi.
    for (const restaurant of batch) {
      const [email] = (await notificationsOf(restaurant.id, 'subscription_expired')).filter(
        (row) => row.channel === 'email',
      );
      expect(email?.delivery_attempts, restaurant.slug).toBe(1);
      expect(email?.sent_at, restaurant.slug).not.toBeNull();
      expect(
        sent.filter((message) => message.text.includes(restaurant.name)),
        restaurant.slug,
      ).toHaveLength(1);
    }
    // Un second passage n'envoie plus rien pour ces messages.
    const again = fakeMailer();
    await deliverPendingEmails({ ...options, mailer: again.mailer });
    for (const restaurant of batch) {
      expect(again.sent.filter((message) => message.text.includes(restaurant.name))).toEqual([]);
    }
  }, 60_000);
});

describe('GET /api/cron/expire-subscriptions : le secret est la seule porte', () => {
  const url = 'http://localhost:3100/api/cron/expire-subscriptions';

  it('refuse sans secret et avec un mauvais secret SANS rien changer, puis traite avec le bon', async () => {
    const due = await makeRestaurant(a, 'api', -DAY);

    const none = await handleExpireSubscriptionsCron(new Request(url));
    const wrong = await handleExpireSubscriptionsCron(
      new Request(url, { headers: { authorization: 'Bearer faux' } }),
    );
    const post = await handleExpireSubscriptionsCron(
      new Request(url, { method: 'POST', headers: { authorization: `Bearer ${CRON_SECRET}` } }),
    );
    expect([none.status, wrong.status, post.status]).toEqual([401, 401, 405]);
    expect(await none.text()).toBe('');
    expect(await stateOf(due.id)).toBe('active/true/active');

    const ok = await handleExpireSubscriptionsCron(
      new Request(url, { headers: { authorization: `Bearer ${CRON_SECRET}` } }),
    );
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body).toMatchObject({ ok: true, emailsSkipped: 'smtp_not_configured' });
    expect(JSON.stringify(body)).not.toContain(CRON_SECRET);
    expect(await stateOf(due.id)).toBe('inactive/false/expired');
  });
});
