import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { signMockWebhook } from '../../src/lib/payments/mock-signing';
import { createAccount, deleteCreatedAccounts, type TestAccount } from '../e2e/helpers/accounts';
import { expect, test } from '../e2e/helpers/fixtures';
import { adminClient } from '../e2e/helpers/local-stack';
import { MOCK_WEBHOOK_SECRET } from '../e2e/helpers/payment-secret';
import {
  archiveRestaurantsOf,
  createPayableRestaurant,
  enableSenegalPaymentMethods,
  eventFor,
  WEBHOOK_PATH,
  type MockEvent,
  type PayableRestaurant,
} from '../e2e/helpers/payments';
import { LOAD_THRESHOLDS } from './load-thresholds';

// Montée en charge (prompt 27) : recherche, page d'un restaurant et notifications de paiement, contre le serveur de
// production LOCAL et la base locale (jamais la production ni un site hébergé : l'adresse est contrôlée). Chaque requête
// porte une adresse de visiteur différente, comme un trafic réel ; sans cela la limite par adresse arrêterait l'essai.
// Résultats écrits dans test-results/load/report.json ; seuils : load-thresholds.ts (docs/performance.md).

const admin = adminClient();
const SECONDS = Number(process.env.LOAD_SECONDS ?? 20);
const USERS = Number(process.env.LOAD_USERS ?? 10);
const PAYMENTS = 40;
const DELIVERIES = 3;
const origin = { latitude: -40, longitude: 90 };

let owner: TestAccount;
const restaurants: PayableRestaurant[] = [];
const references: string[] = [];
const report: Record<string, Measure> = {};

type Measure = {
  requests: number;
  errors: number;
  errorRate: number;
  perSecond: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  statuses: Record<string, number>;
};

function summarize(times: number[], statuses: Record<string, number>, errors: number, elapsed: number): Measure {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (share: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0);
  return {
    requests: sorted.length,
    errors,
    errorRate: sorted.length === 0 ? 1 : errors / sorted.length,
    perSecond: Math.round((sorted.length / elapsed) * 10) / 10,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: Math.round(sorted.at(-1) ?? 0),
    statuses,
  };
}

/** `users` visiteurs simultanés enchaînent les requêtes tant que `next` en fournit une. */
async function load(users: number, next: () => (() => Promise<Response>) | null): Promise<Measure> {
  const times: number[] = [];
  const statuses: Record<string, number> = {};
  let errors = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: users }, async () => {
      for (let send = next(); send; send = next()) {
        const before = performance.now();
        let status = 'réseau';
        try {
          const response = await send();
          await response.arrayBuffer();
          status = String(response.status);
        } catch {
          // Connexion refusée ou coupée : comptée comme erreur.
        }
        times.push(performance.now() - before);
        statuses[status] = (statuses[status] ?? 0) + 1;
        if (status !== '200') errors += 1;
      }
    }),
  );
  return summarize(times, statuses, errors, (performance.now() - started) / 1000);
}

/** Même requête répétée pendant la durée prévue. */
const during = (send: () => Promise<Response>) => {
  const end = performance.now() + SECONDS * 1000;
  return () => (performance.now() < end ? send : null);
};

const visitor = () => {
  const byte = () => 1 + Math.floor(Math.random() * 250);
  return { 'x-vercel-forwarded-for': `10.${byte()}.${byte()}.${byte()}` };
};

function localBase(baseURL: string | undefined): string {
  const url = new URL(baseURL ?? '');
  expect(['localhost', '127.0.0.1'], 'la charge ne vise que ce poste').toContain(url.hostname);
  return url.origin;
}

function check(name: keyof typeof LOAD_THRESHOLDS, measure: Measure) {
  report[name] = measure;
  console.log(name, JSON.stringify(measure));
  const limit = LOAD_THRESHOLDS[name];
  expect(measure.requests, name).toBeGreaterThan(0);
  expect(measure.errorRate, `${name} : taux d'erreur`).toBeLessThanOrEqual(limit.errorRate);
  expect(measure.p95, `${name} : 95e centile (ms)`).toBeLessThanOrEqual(limit.p95);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  await enableSenegalPaymentMethods();
  owner = await createAccount('charge');
  for (let index = 0; index < 20; index += 1) {
    const restaurant = await createPayableRestaurant(owner, `charge${index}`, { active: { expiresInDays: 30 } });
    const placed = { latitude: origin.latitude + index * 0.001, longitude: origin.longitude };
    expect((await admin.from('restaurants').update(placed).eq('id', restaurant.id)).error).toBeNull();
    restaurants.push(restaurant);
  }

  const plan = await admin
    .from('pricing_plans')
    .select('id')
    .eq('currency_code', 'XOF')
    .eq('plan_code', 'restaurant_base')
    .eq('is_active', true)
    .limit(1)
    .single();
  expect(plan.error, 'tarif en francs CFA').toBeNull();
  // Des restaurants en attente de paiement, chacun avec une tentative ouverte, comme après le choix d'un moyen de paiement.
  for (let index = 0; index < PAYMENTS; index += 1) {
    const restaurant = await createPayableRestaurant(owner, `chargepaie${index}`);
    const begun = await admin.rpc('begin_subscription_payment', {
      p_restaurant_id: restaurant.id,
      p_provider_code: 'mock',
      p_method: 'wave',
      p_pricing_plan_id: plan.data?.id,
      p_pending_ttl_minutes: 30,
      p_request_id: `req_charge_${index}`,
    });
    expect(begun.error).toBeNull();
    const attempt = begun.data as { ok: boolean; payment_id: string; internal_reference: string };
    expect(attempt.ok).toBe(true);
    const attached = await admin
      .from('payments')
      .update({ provider_reference: `mock-${attempt.internal_reference}` })
      .eq('id', attempt.payment_id);
    expect(attached.error).toBeNull();
    references.push(attempt.internal_reference);
  }
});

test.afterAll(async () => {
  mkdirSync(join('test-results', 'load'), { recursive: true });
  const conditions = { date: new Date().toISOString(), users: USERS, seconds: SECONDS, payments: PAYMENTS, deliveries: DELIVERIES };
  writeFileSync(join('test-results', 'load', 'report.json'), `${JSON.stringify({ conditions, ...report }, null, 2)}\n`);
  if (owner) await archiveRestaurantsOf(owner);
  // Un compte dont un restaurant a un paiement ne se supprime pas (journal financier).
  await deleteCreatedAccounts().catch(() => undefined);
});

test('recherche autour de moi : positions différentes', async ({ baseURL }) => {
  const root = localBase(baseURL);
  const measure = await load(
    USERS,
    during(() => {
      const lat = (origin.latitude + Math.random() * 0.02).toFixed(3);
      const lng = (origin.longitude + (Math.random() - 0.5) * 0.02).toFixed(3);
      return fetch(`${root}/api/search?lat=${lat}&lng=${lng}`, { headers: visitor() });
    }),
  );
  check('search', measure);
});

test('page d’un restaurant', async ({ baseURL }) => {
  const root = localBase(baseURL);
  let turn = 0;
  const measure = await load(
    USERS,
    during(() => {
      const restaurant = restaurants[turn++ % restaurants.length]!;
      return fetch(`${root}/fr/restaurants/${restaurant.slug}`, { headers: visitor() });
    }),
  );
  check('restaurantPage', measure);
});

test('notifications de paiement : chacune livrée trois fois, en désordre et en même temps', async ({ baseURL }) => {
  const root = localBase(baseURL);
  const events: MockEvent[] = [];
  for (const reference of references) events.push(await eventFor(reference, 'payment.succeeded'));
  const queue = events.flatMap((event) => Array.from({ length: DELIVERIES }, () => event)).sort(() => Math.random() - 0.5);
  const outcomes: Record<string, number> = {};

  const measure = await load(USERS, () => {
    const event = queue.pop();
    if (!event) return null;
    return async () => {
      const raw = JSON.stringify(event);
      const response = await fetch(`${root}${WEBHOOK_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...signMockWebhook(MOCK_WEBHOOK_SECRET, raw) },
        body: raw,
      });
      const { outcome } = (await response.clone().json().catch(() => ({}))) as { outcome?: string };
      outcomes[outcome ?? 'aucun'] = (outcomes[outcome ?? 'aucun'] ?? 0) + 1;
      return response;
    };
  });
  check('webhook', measure);
  console.log('issues', JSON.stringify(outcomes));

  // Trois livraisons par paiement : une seule confirmation, un seul mois accordé.
  expect(outcomes.confirmed).toBe(PAYMENTS);
  const paid = await admin.from('payments').select('status, restaurant_id').in('internal_reference', references);
  expect(paid.data?.filter((row) => row.status === 'succeeded')).toHaveLength(PAYMENTS);
  const subscriptions = await admin
    .from('subscriptions')
    .select('status, expires_at')
    .in('restaurant_id', (paid.data ?? []).map((row) => row.restaurant_id as string));
  const day = 86_400_000;
  for (const row of subscriptions.data ?? []) {
    expect(row.status).toBe('active');
    const days = (Date.parse(row.expires_at as string) - Date.now()) / day;
    expect(days).toBeGreaterThan(27);
    expect(days).toBeLessThan(32);
  }
});
