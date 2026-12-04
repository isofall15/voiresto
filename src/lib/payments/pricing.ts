/**
 * Prix et période d'un abonnement (docs/pricing-currency-policy.md, docs/payments.md, section 5). Fonctions PURES, sans accès
 * à la base : l'action serveur lui passe les lignes de `pricing_plans` qu'elle a lues. Montants : entiers dans l'unité minimale
 * de la devise (3 000 FCFA = 3000), jamais de flottant ; aucun taux de change.
 */

import { intlLocale } from '@/i18n/formats';

/** Produit facturé : l'abonnement de base d'un restaurant. */
export const SUBSCRIPTION_PLAN_CODE = 'restaurant_base';
/** Autre produit : un mois de mise en avant « Sponsorisé » (prompt 22). */
export const SPONSORSHIP_PLAN_CODE = 'restaurant_sponsorship';
/** Période vendue : un mois (le cahier prévoit un abonnement mensuel). */
export const SUBSCRIPTION_PERIOD_MONTHS = 1;

export type PricePlan = {
  id: string;
  planCode: string;
  currencyCode: string;
  amountMinor: number;
  periodMonths: number;
  /** ISO 8601 (UTC). */
  effectiveFrom: string;
  /** ISO 8601 (UTC), exclue ; nulle si le prix est en vigueur sans limite. */
  effectiveTo: string | null;
  isActive: boolean;
};

/**
 * Version de prix EN VIGUEUR pour une devise : active, du produit demandé (l'abonnement par défaut), d'un mois, valide à
 * l'instant `now`. S'il y en a
 * plusieurs (ce que la base interdit), la plus récente l'emporte. `null` s'il n'y en a aucune : aucun paiement n'est alors possible.
 */
export function selectPricePlan(
  plans: readonly PricePlan[],
  options: { currencyCode: string; now: Date; planCode?: string },
): PricePlan | null {
  const nowMs = options.now.getTime();
  const planCode = options.planCode ?? SUBSCRIPTION_PLAN_CODE;
  const candidates = plans.filter(
    (plan) =>
      plan.isActive &&
      plan.planCode === planCode &&
      plan.periodMonths === SUBSCRIPTION_PERIOD_MONTHS &&
      plan.currencyCode === options.currencyCode &&
      Number.isSafeInteger(plan.amountMinor) &&
      plan.amountMinor > 0 &&
      Date.parse(plan.effectiveFrom) <= nowMs &&
      (plan.effectiveTo === null || Date.parse(plan.effectiveTo) > nowMs),
  );
  const latest = [...candidates].sort(
    (a, b) => Date.parse(b.effectiveFrom) - Date.parse(a.effectiveFrom),
  )[0];
  return latest ?? null;
}

/**
 * Ajoute des mois à une date EN UTC, comme PostgreSQL (`timestamp + interval 'n month'`) : le jour est conservé, ou ramené à la
 * fin du mois d'arrivée s'il n'y existe pas (31 janvier + 1 mois = 28 février, ou 29 les années bissextiles).
 */
export function addMonthsUtc(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export type CoverageInput = {
  now: Date;
  subscriptionStatus: string;
  /** Échéance en cours (ISO 8601) ; nulle si l'abonnement n'a jamais été actif. */
  expiresAt: string | null;
  periodMonths: number;
};

/**
 * Période que couvrirait un paiement confirmé MAINTENANT (docs/pricing-currency-policy.md, section 8) : un renouvellement avant
 * l'échéance commence à l'échéance (aucun jour perdu) ; un premier paiement, ou un paiement après l'expiration, commence à la date
 * de confirmation. La période exacte est fixée par la base à la confirmation ; ce calcul sert à l'affichage et aux tests.
 */
export function computeCoverage(input: CoverageInput): { from: Date; to: Date } {
  const expires = input.expiresAt === null ? null : new Date(input.expiresAt);
  const stillRunning =
    input.subscriptionStatus === 'active' &&
    expires !== null &&
    expires.getTime() > input.now.getTime();
  const from = stillRunning && expires ? expires : input.now;
  return { from, to: addMonthsUtc(from, input.periodMonths) };
}

/**
 * Montant lisible dans la langue de l'interface. `decimals` est celui de la devise (ISO 4217, `currencies.decimals` : 0 pour le
 * franc CFA). Le montant stocké est en unité minimale : on le ramène à l'unité par division exacte.
 */
export function formatMinorAmount(
  amountMinor: number,
  currencyCode: string,
  decimals: number,
  locale: string,
): string {
  const value = amountMinor / 10 ** decimals;
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: currencyCode,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}
