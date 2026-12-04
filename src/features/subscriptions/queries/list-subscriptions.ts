import 'server-only';
import type { Locale } from '@/i18n/config';
import { PAYMENT_METHODS, type PaymentMethod } from '@/lib/payments/methods';
import { selectPricePlan, SPONSORSHIP_PLAN_CODE, type PricePlan } from '@/lib/payments/pricing';
import { getRegistry } from '@/lib/payments/registry';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import { cardAction } from '../services/subscription-view';
import {
  PENDING_PAYMENT_TTL_MINUTES,
  type RestaurantStatus,
  type SubscriptionCardData,
  type SubscriptionStatus,
} from '../types/subscription';

/** Restaurants qui apparaissent sur la page « Abonnements » : ni brouillons (fiche incomplète), ni archivés. */
const LISTED_STATUSES: readonly RestaurantStatus[] = [
  'pending_payment',
  'active',
  'inactive',
  'suspended',
];

/**
 * Cartes de la page « Abonnements » du restaurateur connecté : pour chaque restaurant, l'état de l'abonnement, l'échéance, le prix
 * du mois dans la devise de son pays, les moyens de paiement utilisables et une éventuelle tentative en cours. Toutes les lectures
 * se font avec le client DU RESTAURATEUR (la RLS ne lui renvoie que ses données) ; le prix vient de `pricing_plans`, jamais du
 * navigateur. Authentifie l'appelant (garde obligatoire d'une page privée).
 */
export async function listSubscriptionCards(
  locale: Locale,
  now: Date = new Date(),
): Promise<{ cards: SubscriptionCardData[]; paymentsClosed: boolean }> {
  const auth = await requireUserOrRedirect(locale);
  const registry = await getRegistry();
  const paymentsClosed = registry.enabledCodes().length === 0;

  const restaurants = await auth.supabase
    .from('restaurants')
    .select(
      'id, name, status, country_id, deactivated_by_admin_at, countries(iso2, currency_code, currencies(decimals)), subscriptions(status, expires_at)',
    )
    .eq('owner_id', auth.userId)
    .in('status', [...LISTED_STATUSES])
    .order('name');
  if (restaurants.error) {
    throw new Error(`Lecture des restaurants impossible (code ${restaurants.error.code})`);
  }
  if (restaurants.data.length === 0) return { cards: [], paymentsClosed };

  const countryIds = [...new Set(restaurants.data.map((row) => row.country_id))];
  const currencies = new Set<string>();
  for (const row of restaurants.data) {
    const country = Array.isArray(row.countries) ? row.countries[0] : row.countries;
    if (country) currencies.add(country.currency_code);
  }

  const cutoff = new Date(now.getTime() - PENDING_PAYMENT_TTL_MINUTES * 60_000).toISOString();
  const restaurantIds = restaurants.data.map((row) => row.id);
  const [methodRows, planRows, pendingRows, sponsorshipRows] = await Promise.all([
    auth.supabase
      .from('country_payment_methods')
      .select('country_id, method')
      .in('country_id', countryIds)
      .eq('is_active', true),
    auth.supabase
      .from('pricing_plans')
      .select(
        'id, plan_code, currency_code, amount_minor, period_months, effective_from, effective_to, is_active',
      )
      .in('currency_code', [...currencies])
      .eq('is_active', true),
    auth.supabase
      .from('payments')
      .select('restaurant_id, internal_reference, purpose')
      .in('restaurant_id', restaurantIds)
      .eq('status', 'pending')
      .gt('initiated_at', cutoff),
    // Mises en avant en cours ou à venir (la RLS ne renvoie au restaurateur que les siennes).
    auth.supabase
      .from('sponsored_restaurants')
      .select('restaurant_id, ends_at')
      .in('restaurant_id', restaurantIds)
      .eq('status', 'active')
      .gt('ends_at', now.toISOString())
      .order('ends_at', { ascending: true }),
  ]);
  if (methodRows.error || planRows.error || pendingRows.error || sponsorshipRows.error) {
    throw new Error('Lecture des moyens de paiement, des prix ou des paiements impossible');
  }

  const plans: PricePlan[] = planRows.data.map((row) => ({
    id: row.id,
    planCode: row.plan_code,
    currencyCode: row.currency_code,
    amountMinor: row.amount_minor,
    periodMonths: row.period_months,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    isActive: row.is_active,
  }));
  const pendingFor = (purpose: 'subscription' | 'sponsorship') =>
    new Map(
      pendingRows.data
        .filter((row) => row.purpose === purpose)
        .map((row) => [row.restaurant_id, row.internal_reference]),
    );
  const pendingByRestaurant = pendingFor('subscription');
  const pendingSponsorship = pendingFor('sponsorship');
  // Triées par échéance croissante : la dernière écrite pour un restaurant est la plus lointaine.
  const sponsoredUntil = new Map(sponsorshipRows.data.map((row) => [row.restaurant_id, row.ends_at]));

  const cards = restaurants.data.map((row): SubscriptionCardData => {
    const country = Array.isArray(row.countries) ? row.countries[0] : row.countries;
    const currency = country
      ? Array.isArray(country.currencies)
        ? country.currencies[0]
        : country.currencies
      : null;
    const subscription = Array.isArray(row.subscriptions)
      ? row.subscriptions[0]
      : row.subscriptions;
    const subscriptionStatus: SubscriptionStatus = subscription?.status ?? 'pending';

    const plan = country
      ? selectPricePlan(plans, { currencyCode: country.currency_code, now })
      : null;
    const countryMethods = new Set<PaymentMethod>(
      methodRows.data.filter((m) => m.country_id === row.country_id).map((m) => m.method),
    );
    const methods = country
      ? registry.availableMethods({
          countryIso2: country.iso2,
          currencyCode: country.currency_code,
          methods: PAYMENT_METHODS.filter((method) => countryMethods.has(method)),
        })
      : [];

    const decimals = currency?.decimals;
    // Seul un restaurant visible du public peut se mettre en avant (la base le revérifie).
    const eligible =
      row.status === 'active' &&
      subscriptionStatus === 'active' &&
      !row.deactivated_by_admin_at &&
      (!subscription?.expires_at || Date.parse(subscription.expires_at) > now.getTime());
    const sponsorshipPlan =
      eligible && country
        ? selectPricePlan(plans, {
            currencyCode: country.currency_code,
            now,
            planCode: SPONSORSHIP_PLAN_CODE,
          })
        : null;

    return {
      restaurantId: row.id,
      name: row.name,
      restaurantStatus: row.status,
      subscriptionStatus,
      expiresAt: subscription?.expires_at ?? null,
      // La base refuse le paiement d'un restaurant désactivé par l'administration : aucun bouton n'est proposé.
      action: row.deactivated_by_admin_at ? null : cardAction(row.status, subscriptionStatus),
      ...(row.deactivated_by_admin_at ? { adminHold: true } : {}),
      price:
        plan && country && currency
          ? {
              amountMinor: plan.amountMinor,
              currencyCode: plan.currencyCode,
              decimals: currency.decimals,
            }
          : null,
      methods,
      pendingReference: pendingByRestaurant.get(row.id) ?? null,
      paymentsClosed,
      ...(eligible
        ? {
            sponsorship: {
              activeUntil: sponsoredUntil.get(row.id) ?? null,
              price:
                sponsorshipPlan && decimals !== undefined
                  ? {
                      amountMinor: sponsorshipPlan.amountMinor,
                      currencyCode: sponsorshipPlan.currencyCode,
                      decimals,
                    }
                  : null,
              pendingReference: pendingSponsorship.get(row.id) ?? null,
            },
          }
        : {}),
      sharesIdentity: country
        ? registry.collectsCustomerIdentity({
            countryIso2: country.iso2,
            currencyCode: country.currency_code,
            methods,
          })
        : false,
    };
  });

  return { cards, paymentsClosed };
}
