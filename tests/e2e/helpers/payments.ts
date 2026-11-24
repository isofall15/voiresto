import { randomBytes } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { signMockWebhook } from '../../../src/lib/payments/mock-signing';
import type { TestAccount } from './accounts';
import { MOCK_WEBHOOK_SECRET } from './payment-secret';
import { expect } from './fixtures';
import { adminClient } from './local-stack';

/**
 * Outils des parcours de paiement. Le test joue le rôle du PRESTATAIRE SIMULÉ : il connaît le secret partagé (valeur d'essai
 * propre aux parcours, posée dans l'environnement du serveur par playwright.config.ts) et envoie des événements signés à la vraie
 * route du webhook. Rien de ce fichier n'est utilisé hors de la pile locale.
 */
export { MOCK_WEBHOOK_SECRET };
export const WEBHOOK_PATH = '/api/webhooks/payments/mock';

const admin = adminClient();

export type PayableRestaurant = { id: string; slug: string; name: string };

/** Moyens de paiement du Sénégal activés pour les parcours (idempotent : plusieurs travailleurs peuvent l'appeler). */
export async function enableSenegalPaymentMethods(): Promise<void> {
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'le Sénégal est chargé').toBeNull();
  const rows = ['wave', 'orange_money', 'card'].map((method) => ({
    country_id: country.data!.id as string,
    method,
    is_active: true,
  }));
  const written = await admin
    .from('country_payment_methods')
    .upsert(rows, { onConflict: 'country_id,method' });
  expect(written.error, 'activation des moyens de paiement').toBeNull();
}

/**
 * Restaurant d'un restaurateur, créé par le serveur de test avec la clé de service : fiche complète (région et département du
 * Sénégal), statut « en attente de paiement ». Si `active` est donné, le restaurant est déjà payé (actif, abonnement actif jusqu'à
 * dans `expiresInDays` jours) : point de départ d'un renouvellement.
 */
export async function createPayableRestaurant(
  owner: TestAccount,
  label: string,
  options: { active?: { expiresInDays: number } } = {},
): Promise<PayableRestaurant> {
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
  expect(department.error, 'une région et un département du Sénégal').toBeNull();

  const name = `Chez Paiement ${label}`;
  const slug = `paiement-${label}-${randomBytes(3).toString('hex')}`.toLowerCase();
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: owner.id,
      slug,
      name,
      country_id: country.data!.id,
      region_id: region.data!.id,
      department_id: department.data!.id,
      neighborhood: 'Médina',
      phone_country_code: '221',
      phone_number: '771234567',
      latitude: 14.6928,
      longitude: -17.4467,
    })
    .select('id')
    .single();
  expect(inserted.error, 'création du restaurant d’essai').toBeNull();
  const id = inserted.data!.id as string;

  expect(
    (await admin.from('restaurants').update({ status: 'pending_payment' }).eq('id', id)).error,
  ).toBeNull();
  if (options.active) {
    const day = 86_400_000;
    const now = Date.now();
    expect(
      (
        await admin
          .from('subscriptions')
          .update({
            status: 'active',
            amount_minor: 3000,
            currency_code: 'XOF',
            started_at: new Date(now - 25 * day).toISOString(),
            expires_at: new Date(now + options.active.expiresInDays * day).toISOString(),
          })
          .eq('restaurant_id', id)
      ).error,
    ).toBeNull();
    expect(
      (await admin.from('restaurants').update({ status: 'active' }).eq('id', id)).error,
    ).toBeNull();
  }
  return { id, slug, name };
}

/** Archive les restaurants d'un compte (le journal financier est immuable : un restaurant payé ne se supprime jamais). */
export async function archiveRestaurantsOf(owner: TestAccount): Promise<void> {
  await admin.from('restaurants').update({ status: 'archived' }).eq('owner_id', owner.id);
}

export type PaymentRecord = {
  id: string;
  internal_reference: string;
  provider_reference: string | null;
  status: string;
  amount_minor: number;
  currency_code: string;
  failure_code: string | null;
  initiated_at: string;
};

export async function paymentsOf(restaurantId: string): Promise<PaymentRecord[]> {
  const { data, error } = await admin
    .from('payments')
    .select(
      'id, internal_reference, provider_reference, status, amount_minor, currency_code, failure_code, initiated_at',
    )
    .eq('restaurant_id', restaurantId)
    .order('initiated_at', { ascending: true });
  expect(error).toBeNull();
  return (data ?? []) as PaymentRecord[];
}

export async function paymentByReference(reference: string): Promise<PaymentRecord> {
  const { data, error } = await admin
    .from('payments')
    .select(
      'id, internal_reference, provider_reference, status, amount_minor, currency_code, failure_code, initiated_at',
    )
    .eq('internal_reference', reference)
    .single();
  expect(error, `paiement ${reference}`).toBeNull();
  return data as PaymentRecord;
}

export async function stateOf(restaurantId: string) {
  const subscription = await admin
    .from('subscriptions')
    .select('status, expires_at, amount_minor, payment_status')
    .eq('restaurant_id', restaurantId)
    .single();
  const restaurant = await admin
    .from('restaurants')
    .select('status, is_publicly_visible')
    .eq('id', restaurantId)
    .single();
  expect(subscription.error).toBeNull();
  expect(restaurant.error).toBeNull();
  return { subscription: subscription.data!, restaurant: restaurant.data! };
}

/** Âge une tentative en attente (pour l'abandon, sans attendre 30 minutes). */
export async function ageAttempt(reference: string, minutes: number): Promise<void> {
  const written = await admin
    .from('payments')
    .update({ initiated_at: new Date(Date.now() - minutes * 60_000).toISOString() })
    .eq('internal_reference', reference);
  expect(written.error).toBeNull();
}

export type MockEvent = {
  id?: string;
  type:
    | 'payment.succeeded'
    | 'payment.failed'
    | 'payment.canceled'
    | 'payment.pending'
    | 'refund.succeeded'
    | 'refund.failed';
  reference: string;
  provider_reference?: string | null;
  amount?: number | null;
  currency?: string | null;
  failure_code?: string;
};

/** Événement du prestataire pour un paiement existant : référence du prestataire, montant et devise relus dans la base. */
export async function eventFor(
  reference: string,
  type: MockEvent['type'],
  extra: Partial<MockEvent> = {},
): Promise<MockEvent> {
  const payment = await paymentByReference(reference);
  return {
    id: `evt-${randomBytes(6).toString('hex')}`,
    type,
    reference,
    provider_reference: payment.provider_reference,
    amount: payment.amount_minor,
    currency: payment.currency_code,
    ...extra,
  };
}

/** Envoie un événement SIGNÉ à la vraie route du webhook, comme le ferait le prestataire. */
export async function sendWebhook(
  request: APIRequestContext,
  event: MockEvent | Record<string, unknown>,
  options: {
    secret?: string;
    timestamp?: number;
    headers?: Record<string, string>;
    unsigned?: boolean;
    path?: string;
  } = {},
) {
  const raw = JSON.stringify(event);
  const signed = options.unsigned
    ? {}
    : signMockWebhook(options.secret ?? MOCK_WEBHOOK_SECRET, raw, options.timestamp);
  return request.post(options.path ?? WEBHOOK_PATH, {
    data: raw,
    headers: { 'content-type': 'application/json', ...signed, ...options.headers },
  });
}
