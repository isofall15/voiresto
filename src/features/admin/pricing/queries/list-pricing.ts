import 'server-only';
import type { PaymentMethod } from '@/lib/payments/methods';
import type { DbClient } from '@/lib/security/identity';
import { PLAN_CODES, type PlanCode } from '../schemas/pricing';

/**
 * Tarifs (toutes les versions) et moyens de paiement des pays actifs, avec le client de l'administrateur : la RLS réserve
 * les versions closes ou inactives et les écritures à « pricing:manage ».
 */
export type PriceVersion = {
  id: string;
  planCode: PlanCode;
  currencyCode: string;
  amountMinor: number;
  periodMonths: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
};

export type CurrencyInfo = { code: string; name: string; decimals: number };

export type CountryMethods = { id: string; name: string; currencyCode: string; active: PaymentMethod[] };

export type PricingOverview = {
  currencies: CurrencyInfo[];
  versions: PriceVersion[];
  countries: CountryMethods[];
};

/** Nom d'un pays dans la langue de la page, à défaut en français. */
function countryName(names: unknown, locale: string): string {
  const values = (names ?? {}) as Record<string, unknown>;
  return String(values[locale] ?? values.fr ?? '');
}

export async function listPricing(supabase: DbClient, locale: string): Promise<PricingOverview> {
  const [currencies, plans, countries, methods] = await Promise.all([
    supabase.from('currencies').select('code, name, decimals').order('code'),
    supabase
      .from('pricing_plans')
      .select('id, plan_code, currency_code, amount_minor, period_months, effective_from, effective_to, is_active')
      .in('plan_code', [...PLAN_CODES])
      .order('effective_from', { ascending: false }),
    supabase.from('countries').select('id, names, currency_code').eq('is_active', true),
    supabase.from('country_payment_methods').select('country_id, method').eq('is_active', true),
  ]);
  for (const result of [currencies, plans, countries, methods]) {
    if (result.error) throw new Error(`Tarifs illisibles (code ${result.error.code})`);
  }

  // Seules les devises d'un pays actif sont proposées.
  const used = new Set((countries.data ?? []).map((country) => country.currency_code));

  return {
    currencies: (currencies.data ?? []).filter((currency) => used.has(currency.code)),
    versions: (plans.data ?? []).map((row) => ({
      id: row.id,
      planCode: row.plan_code as PlanCode,
      currencyCode: row.currency_code,
      amountMinor: Number(row.amount_minor),
      periodMonths: row.period_months,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
      isActive: row.is_active,
    })),
    countries: (countries.data ?? [])
      .map((country) => ({
        id: country.id,
        name: countryName(country.names, locale),
        currencyCode: country.currency_code,
        active: (methods.data ?? []).filter((row) => row.country_id === country.id).map((row) => row.method),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, locale)),
  };
}

/** Version en vigueur à l'instant donné ; nulle s'il n'y en a pas (le produit ne se vend alors pas dans cette devise). */
export function currentVersion(
  versions: readonly PriceVersion[],
  planCode: PlanCode,
  currencyCode: string,
  now: Date,
): PriceVersion | null {
  const time = now.getTime();
  return (
    versions.find(
      (version) =>
        version.planCode === planCode &&
        version.currencyCode === currencyCode &&
        version.periodMonths === 1 &&
        version.isActive &&
        Date.parse(version.effectiveFrom) <= time &&
        (version.effectiveTo === null || Date.parse(version.effectiveTo) > time),
    ) ?? null
  );
}
