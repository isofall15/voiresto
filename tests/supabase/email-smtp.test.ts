import { randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { configPort, localSupabase, type LocalSupabase } from './helpers';

// « server-only » protège le code serveur d'une importation par le navigateur ; un test Node peut l'importer.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/server', () => ({ serverEnv: {} }));

const { createSmtpMailer } =
  await import('../../src/features/notifications/services/smtp-transport');
const { deliverPendingEmails } =
  await import('../../src/features/notifications/services/email-delivery');
const { loadMessages } = await import('../../src/i18n/messages');

// Envoi RÉEL d'un e-mail de notification (prompt 19) : le transport SMTP (nodemailer), la file d'envoi de la base (réservation, bail,
// consignation) et le courrier de test local (Mailpit, port SMTP 54425 de supabase/config.toml, API web sur le port 54424) :
//  - le message arrive dans la langue du propriétaire, texte seul, avec le nom du restaurant, l'échéance et le lien ;
//  - la base consigne la date d'envoi ; un second passage n'envoie plus rien ;
//  - un serveur d'envoi injoignable consigne un CODE d'erreur (jamais l'adresse), avec une attente avant la nouvelle tentative.

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const DAY = 86_400_000;
const FROM = 'notifications@nearesto.test';

let local: LocalSupabase;
let admin: SupabaseClient;
let smtpPort: number;
const createdUsers: string[] = [];
const createdRestaurants: string[] = [];

type Owner = { id: string; email: string };

async function owner(label: string, locale: string): Promise<Owner> {
  const email = `smtp-${label}-${randomUUID()}@exemple.test`;
  const created = await admin.auth.admin.createUser({
    email,
    password: `Essai-${randomUUID()}`,
    email_confirm: true,
    user_metadata: { full_name: `Essai ${label}` },
  });
  const id = created.data.user?.id;
  expect(id, `création du compte ${label}`).toBeDefined();
  createdUsers.push(id!);
  const profile = await admin.from('profiles').update({ preferred_locale: locale }).eq('id', id!);
  expect(profile.error).toBeNull();
  return { id: id!, email };
}

/** Un restaurant expiré de la veille avec ses deux notifications : l'e-mail reste à envoyer. */
async function expiredRestaurant(user: Owner, label: string) {
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  const region = await admin
    .from('administrative_regions')
    .select('id')
    .eq('country_id', country.data!.id)
    .is('parent_id', null)
    .limit(1)
    .single();
  const department = await admin
    .from('administrative_regions')
    .select('id')
    .eq('parent_id', region.data!.id)
    .limit(1)
    .single();
  const name = `Chez Courrier ${label} ${randomBytes(2).toString('hex')}`;
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: user.id,
      slug: `courrier-${label}-${randomBytes(3).toString('hex')}`,
      name,
      country_id: country.data!.id,
      region_id: region.data!.id,
      department_id: department.data!.id,
      neighborhood: 'Médina',
      phone_country_code: '221',
      phone_number: '771234567',
      latitude: 14.6937,
      longitude: -17.4441,
    })
    .select('id')
    .single();
  expect(inserted.error).toBeNull();
  const id = inserted.data!.id as string;
  createdRestaurants.push(id);
  await admin
    .from('subscriptions')
    .update({
      status: 'active',
      amount_minor: 3000,
      currency_code: 'XOF',
      started_at: new Date(Date.now() - 400 * DAY).toISOString(),
      expires_at: new Date(Date.now() - DAY).toISOString(),
    })
    .eq('restaurant_id', id);
  await admin.from('restaurants').update({ status: 'active' }).eq('id', id);
  const run = await admin.rpc('expire_due_subscriptions', {
    p_batch_size: 100,
    p_request_id: `req_smtp_${label}`,
  });
  expect(run.error).toBeNull();
  return { id, name };
}

type MailpitMessage = { ID: string; Subject: string; To: Array<{ Address: string }> };

async function mailpitMessages(address: string): Promise<MailpitMessage[]> {
  const response = await fetch(
    `${local.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
  );
  expect(response.ok).toBe(true);
  return ((await response.json()) as { messages: MailpitMessage[] }).messages ?? [];
}

async function mailpitMessage(
  id: string,
): Promise<{
  Text: string;
  HTML: string;
  From: { Address: string; Name: string };
  Subject: string;
}> {
  const response = await fetch(`${local.mailpitUrl}/api/v1/message/${id}`);
  expect(response.ok).toBe(true);
  return (await response.json()) as never;
}

async function waitForMail(address: string, timeoutMs = 10_000): Promise<MailpitMessage[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const messages = await mailpitMessages(address);
    if (messages.length > 0 || Date.now() > deadline) return messages;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

beforeAll(async () => {
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
  smtpPort = configPort('local_smtp', 'smtp_port');
}, 30_000);

afterAll(async () => {
  // Restaurants archivés (invisibles) ; comptes supprimés.
  for (const id of createdRestaurants)
    await admin.from('restaurants').update({ status: 'archived' }).eq('id', id);
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe('envoi réel par SMTP vers le courrier de test local', () => {
  it('le port SMTP du courrier de test est déclaré dans la configuration locale', () => {
    expect(smtpPort).toBe(54425);
  });

  it('livre l’e-mail d’expiration dans la langue du propriétaire, texte seul, puis consigne la date d’envoi', async () => {
    const user = await owner('fr', 'fr');
    const restaurant = await expiredRestaurant(user, 'fr');
    const mailer = createSmtpMailer({
      host: '127.0.0.1',
      port: smtpPort,
      secure: false,
      from: FROM,
    });
    const messages = await loadMessages('fr');

    const result = await deliverPendingEmails({
      admin: admin as never,
      mailer,
      loadMessages: async () => messages,
      siteUrl: 'http://localhost:3100',
    });
    expect(result.rpcError).toBeUndefined();
    expect(result.sent).toBeGreaterThanOrEqual(1);

    const found = await waitForMail(user.email);
    expect(found).toHaveLength(1);
    expect(found[0]?.Subject).toBe(`Nearesto : l’abonnement de ${restaurant.name} a expiré`);

    const message = await mailpitMessage(found[0]!.ID);
    expect(message.From).toMatchObject({ Address: FROM, Name: 'Nearesto' });
    expect(message.Text).toContain('Bonjour,');
    expect(message.Text).toContain(restaurant.name);
    expect(message.Text).toContain('http://localhost:3100/fr/dashboard/subscriptions');
    expect(message.Text).toContain('vous gardez l’accès à votre espace');
    // Texte seul : aucun contenu HTML.
    expect(message.HTML ?? '').toBe('');

    const row = await admin
      .from('notifications')
      .select('sent_at, delivery_attempts, delivery_error, next_attempt_at')
      .eq('restaurant_id', restaurant.id)
      .eq('channel', 'email')
      .single();
    expect(row.data).toMatchObject({
      delivery_attempts: 1,
      delivery_error: null,
      next_attempt_at: null,
    });
    expect(row.data!.sent_at).not.toBeNull();

    // Un second passage n'envoie plus rien.
    const again = await deliverPendingEmails({
      admin: admin as never,
      mailer,
      loadMessages: async () => messages,
      siteUrl: 'http://localhost:3100',
    });
    expect(again.sent).toBe(0);
    expect(await mailpitMessages(user.email)).toHaveLength(1);
  }, 30_000);

  it('écrit l’e-mail en arabe pour un propriétaire arabophone', async () => {
    const user = await owner('ar', 'ar');
    const restaurant = await expiredRestaurant(user, 'ar');
    const mailer = createSmtpMailer({
      host: '127.0.0.1',
      port: smtpPort,
      secure: false,
      from: FROM,
    });
    await deliverPendingEmails({
      admin: admin as never,
      mailer,
      loadMessages,
      siteUrl: 'http://localhost:3100',
    });
    const found = await waitForMail(user.email);
    expect(found).toHaveLength(1);
    const message = await mailpitMessage(found[0]!.ID);
    expect(message.Subject).toContain('انتهى اشتراك');
    expect(message.Text).toContain(restaurant.name);
    expect(message.Text).toContain('/ar/dashboard/subscriptions');
  }, 30_000);

  it('un serveur d’envoi injoignable consigne un CODE d’erreur, jamais l’adresse, et impose une attente', async () => {
    const user = await owner('panne', 'fr');
    const restaurant = await expiredRestaurant(user, 'panne');
    // Port fermé : la connexion est refusée.
    const broken = createSmtpMailer({ host: '127.0.0.1', port: 1, secure: false, from: FROM });
    const messages = await loadMessages('fr');
    const result = await deliverPendingEmails({
      admin: admin as never,
      mailer: broken,
      loadMessages: async () => messages,
      siteUrl: 'http://localhost:3100',
    });
    expect(result.failed).toBeGreaterThanOrEqual(1);
    expect(result.errorCodes.every((code) => /^[a-z0-9_]+$/.test(code))).toBe(true);

    const row = await admin
      .from('notifications')
      .select('sent_at, delivery_attempts, delivery_error, next_attempt_at')
      .eq('restaurant_id', restaurant.id)
      .eq('channel', 'email')
      .single();
    expect(row.data!.sent_at).toBeNull();
    expect(row.data!.delivery_error).toMatch(/^smtp_[a-z0-9_]+$/);
    expect(JSON.stringify(row.data)).not.toContain(user.email);
    expect(Date.parse(row.data!.next_attempt_at as string)).toBeGreaterThan(
      Date.now() + 25 * 60_000,
    );

    // L'attente n'est pas finie : le message n'est pas redonné tout de suite.
    const retry = await deliverPendingEmails({
      admin: admin as never,
      mailer: createSmtpMailer({ host: '127.0.0.1', port: smtpPort, secure: false, from: FROM }),
      loadMessages: async () => messages,
      siteUrl: 'http://localhost:3100',
    });
    expect(retry.sent).toBe(0);
    expect(await mailpitMessages(user.email)).toHaveLength(0);

    // L'attente passée, la reprise envoie le message.
    await admin
      .from('notifications')
      .update({ next_attempt_at: new Date(Date.now() - 60_000).toISOString() })
      .eq('restaurant_id', restaurant.id)
      .eq('channel', 'email');
    const resumed = await deliverPendingEmails({
      admin: admin as never,
      mailer: createSmtpMailer({ host: '127.0.0.1', port: smtpPort, secure: false, from: FROM }),
      loadMessages: async () => messages,
      siteUrl: 'http://localhost:3100',
    });
    expect(resumed.sent).toBeGreaterThanOrEqual(1);
    expect(await waitForMail(user.email)).toHaveLength(1);
    const after = await admin
      .from('notifications')
      .select('sent_at, delivery_attempts, delivery_error')
      .eq('restaurant_id', restaurant.id)
      .eq('channel', 'email')
      .single();
    expect(after.data).toMatchObject({ delivery_attempts: 2, delivery_error: null });
    expect(after.data!.sent_at).not.toBeNull();
  }, 60_000);
});
