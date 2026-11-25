import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canStartPayment,
  nextPaymentStatus,
  nextSubscriptionStatus,
  PAYMENT_TRANSITIONS,
  SUBSCRIPTION_TRANSITIONS,
  type SubscriptionEvent,
} from '../state-machine';

const SUBSCRIPTION_STATUSES = [
  'pending',
  'active',
  'expired',
  'suspended',
  'canceled',
  'payment_failed',
] as const;
const SUBSCRIPTION_EVENTS: SubscriptionEvent[] = [
  'payment_succeeded',
  'payment_failed',
  'period_elapsed',
  'suspend',
  'reinstate',
  'cancel',
];

const migration = readFileSync(
  join(__dirname, '../../../../supabase/migrations/20261124120000_payments_processing.sql'),
  'utf8',
);

/** Lignes d'une table `values (...)` de la migration, pour la fonction dont le nom est donné. */
function migrationRows(functionName: string): Array<[string, string, string]> {
  const start = migration.indexOf(`create or replace function private.${functionName}`);
  expect(start, `fonction ${functionName} dans la migration`).toBeGreaterThan(-1);
  const body = migration.slice(start, migration.indexOf('$$;', start));
  return [...body.matchAll(/\('(\w+)'(?:::[\w.]+)?,\s*'(\w+)',\s*'(\w+)'(?:::[\w.]+)?\)/g)].map(
    (match) => [match[1]!, match[2]!, match[3]!],
  );
}

describe('machine d’états de l’abonnement', () => {
  it('suit le cycle nominal : en attente, actif, expiré, actif à nouveau', () => {
    expect(nextSubscriptionStatus('pending', 'payment_succeeded')).toBe('active');
    expect(nextSubscriptionStatus('active', 'period_elapsed')).toBe('expired');
    expect(nextSubscriptionStatus('expired', 'payment_succeeded')).toBe('active');
  });

  it('un premier paiement échoué met l’abonnement en échec de paiement ; un nouvel essai réussi l’active', () => {
    expect(nextSubscriptionStatus('pending', 'payment_failed')).toBe('payment_failed');
    expect(nextSubscriptionStatus('payment_failed', 'payment_succeeded')).toBe('active');
  });

  it('un renouvellement raté ne coupe ni la période payée ni une expiration déjà constatée', () => {
    expect(nextSubscriptionStatus('active', 'payment_failed')).toBe('active');
    expect(nextSubscriptionStatus('expired', 'payment_failed')).toBe('expired');
  });

  it('un paiement ne lève jamais une suspension : seule l’administration la lève', () => {
    expect(nextSubscriptionStatus('suspended', 'payment_succeeded')).toBe('suspended');
    expect(nextSubscriptionStatus('suspended', 'reinstate')).toBe('active');
  });

  it('un abonnement résilié peut être souscrit à nouveau par un paiement', () => {
    expect(nextSubscriptionStatus('canceled', 'payment_succeeded')).toBe('active');
  });

  it('refuse toute transition absente de la table', () => {
    expect(nextSubscriptionStatus('pending', 'period_elapsed')).toBeNull();
    expect(nextSubscriptionStatus('pending', 'reinstate')).toBeNull();
    expect(nextSubscriptionStatus('expired', 'reinstate')).toBeNull();
    expect(nextSubscriptionStatus('canceled', 'reinstate')).toBeNull();
    expect(nextSubscriptionStatus('canceled', 'suspend')).toBeNull();
  });

  it('chaque couple (état, événement) a au plus une transition, et la table est complète pour les paiements', () => {
    const seen = new Set<string>();
    for (const t of SUBSCRIPTION_TRANSITIONS) {
      const key = `${t.from}/${t.event}`;
      expect(seen.has(key), `doublon ${key}`).toBe(false);
      seen.add(key);
    }
    for (const status of SUBSCRIPTION_STATUSES) {
      expect(nextSubscriptionStatus(status, 'payment_succeeded'), status).not.toBeNull();
      expect(nextSubscriptionStatus(status, 'payment_failed'), status).not.toBeNull();
    }
  });

  it('seuls les états attendus mènent à « active » par un paiement', () => {
    const reachingActive = SUBSCRIPTION_STATUSES.filter(
      (status) => nextSubscriptionStatus(status, 'payment_succeeded') === 'active',
    );
    expect(reachingActive).toEqual(['pending', 'active', 'expired', 'canceled', 'payment_failed']);
  });

  it('est IDENTIQUE à la table de la base (aucune dérive entre le code et la migration)', () => {
    const fromMigration = migrationRows('subscription_next_status').map(
      ([from, event, to]) => `${from}/${event}/${to}`,
    );
    const fromCode = SUBSCRIPTION_TRANSITIONS.map((t) => `${t.from}/${t.event}/${t.to}`);
    expect(fromMigration.length).toBe(19);
    expect([...fromCode].sort()).toEqual([...fromMigration].sort());
  });

  it('couvre les six événements définis', () => {
    const used = new Set(SUBSCRIPTION_TRANSITIONS.map((t) => t.event));
    expect([...used].sort()).toEqual([...SUBSCRIPTION_EVENTS].sort());
  });
});

describe('machine d’états du paiement', () => {
  it('confirme, fait échouer ou annule une tentative en attente', () => {
    expect(nextPaymentStatus('pending', 'succeeded')).toBe('succeeded');
    expect(nextPaymentStatus('pending', 'failed')).toBe('failed');
    expect(nextPaymentStatus('pending', 'canceled')).toBe('canceled');
  });

  it('honore un succès tardif sur un échec ou un abandon (l’argent est reçu)', () => {
    expect(nextPaymentStatus('failed', 'succeeded')).toBe('succeeded');
    expect(nextPaymentStatus('canceled', 'succeeded')).toBe('succeeded');
  });

  it('ne défait jamais un paiement confirmé', () => {
    expect(nextPaymentStatus('succeeded', 'failed')).toBeNull();
    expect(nextPaymentStatus('succeeded', 'canceled')).toBeNull();
    expect(nextPaymentStatus('succeeded', 'succeeded')).toBeNull();
  });

  it('rembourse en partie puis en totalité, et « remboursé » est terminal', () => {
    expect(nextPaymentStatus('succeeded', 'refund_partial')).toBe('partially_refunded');
    expect(nextPaymentStatus('partially_refunded', 'refund_full')).toBe('refunded');
    expect(nextPaymentStatus('refunded', 'refund_partial')).toBeNull();
    expect(nextPaymentStatus('pending', 'refund_full')).toBeNull();
  });

  it('est IDENTIQUE à la table de la base', () => {
    const fromMigration = migrationRows('payment_next_status').map(
      ([from, event, to]) => `${from}/${event}/${to}`,
    );
    const fromCode = PAYMENT_TRANSITIONS.map((t) => `${t.from}/${t.event}/${t.to}`);
    expect(fromMigration.length).toBe(9);
    expect([...fromCode].sort()).toEqual([...fromMigration].sort());
  });
});

describe('canStartPayment', () => {
  it('autorise un restaurant en attente de paiement ou actif', () => {
    expect(canStartPayment('pending_payment', 'pending')).toBe(true);
    expect(canStartPayment('pending_payment', 'payment_failed')).toBe(true);
    expect(canStartPayment('active', 'active')).toBe(true);
    expect(canStartPayment('active', 'expired')).toBe(true);
    expect(canStartPayment('active', 'canceled')).toBe(true);
  });

  it('refuse un restaurant brouillon, inactif, suspendu ou archivé', () => {
    for (const status of ['draft', 'inactive', 'suspended', 'archived'] as const) {
      expect(canStartPayment(status, 'pending'), status).toBe(false);
    }
  });

  it('refuse un abonnement suspendu', () => {
    expect(canStartPayment('active', 'suspended')).toBe(false);
  });

  // Phase 19 (cahier 6.3, points 4 et 5) : l'expiration désactive le restaurant, dont le propriétaire peut renouveler à tout moment.
  it('autorise le renouvellement d’un restaurant désactivé PAR l’expiration (inactif, abonnement expiré)', () => {
    expect(canStartPayment('inactive', 'expired')).toBe(true);
  });

  it('refuse un restaurant inactif dont l’abonnement n’est pas expiré (désactivé volontairement)', () => {
    for (const subscription of ['pending', 'active', 'payment_failed', 'canceled', 'suspended'] as const) {
      expect(canStartPayment('inactive', subscription), subscription).toBe(false);
    }
  });

  it('refuse un restaurant suspendu, archivé ou brouillon même avec un abonnement expiré', () => {
    for (const restaurant of ['suspended', 'archived', 'draft'] as const) {
      expect(canStartPayment(restaurant, 'expired'), restaurant).toBe(false);
    }
  });
});
