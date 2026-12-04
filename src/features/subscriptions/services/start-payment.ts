import 'server-only';
import { clientEnv } from '@/lib/env/client';
import type { Locale } from '@/i18n/config';
import type { PaymentMethod } from '@/lib/payments/methods';
import {
  selectPricePlan,
  SPONSORSHIP_PLAN_CODE,
  SUBSCRIPTION_PLAN_CODE,
  type PricePlan,
} from '@/lib/payments/pricing';
import { getRegistry } from '@/lib/payments/registry';
import { NotFoundError } from '@/lib/security/errors';
import type { AuthContext } from '@/lib/security/guards';
import { logger } from '@/lib/security/logger';
import type { PaymentPurpose, StartPaymentResult } from '../types/subscription';
import {
  attachProviderReference,
  beginSponsorshipPayment,
  beginSubscriptionPayment,
  markAttemptFailed,
} from './payment-records';
import { isAllowedRedirectUrl } from './redirect-url';

/** Libellé montré au payeur chez le prestataire : le nom de la marque seulement (aucune donnée personnelle). */
const PAYMENT_DESCRIPTION = 'Voiresto';

/**
 * Démarre le paiement de l'abonnement d'un restaurant, ou d'un mois de mise en avant (`purpose`). Appelée par l'action APRÈS `safeAction` (identité, propriété du restaurant,
 * limite de débit, schéma strict). Ce que fait le serveur, dans l'ordre :
 *
 *  1. relit le restaurant et son pays avec le client DU RESTAURATEUR (la RLS ne lui renvoie que le sien) ;
 *  2. cherche un prestataire activé qui encaisse ce moyen dans ce pays ET vérifie que le moyen est actif dans le pays ;
 *  3. choisit la version de prix en vigueur pour la devise du pays (`pricing_plans`) : le navigateur n'envoie aucun montant ;
 *  4. crée la tentative (la base relit le prix, verrouille l'abonnement, refuse un double paiement) ;
 *  5. crée le paiement chez le prestataire, vérifie l'adresse de redirection et mémorise la référence du prestataire.
 *
 * Les refus attendus (pas de prestataire, pas de prix...) sont des RÉSULTATS, pas des erreurs : l'interface les traduit.
 */
export async function startSubscriptionPayment(args: {
  supabase: AuthContext['supabase'];
  restaurantId: string;
  method: PaymentMethod;
  locale: Locale;
  requestId: string;
  /** Identifiant du restaurateur connecté : sert à lire SON nom et SON e-mail si le prestataire les exige (jamais ceux d'un autre). */
  userId?: string;
  now?: Date;
  /** Ce qui est acheté (l'abonnement par défaut) : seuls le produit tarifaire et la fonction de la base changent. */
  purpose?: PaymentPurpose;
}): Promise<StartPaymentResult> {
  const { supabase, restaurantId, method, locale, requestId, userId } = args;
  const now = args.now ?? new Date();
  const sponsorship = args.purpose === 'sponsorship';

  const restaurant = await supabase
    .from('restaurants')
    .select('id, country_id, countries(iso2, currency_code)')
    .eq('id', restaurantId)
    .maybeSingle();
  if (restaurant.error)
    throw new Error(`Lecture du restaurant impossible (code ${restaurant.error.code})`);
  if (!restaurant.data) throw new NotFoundError('Restaurant introuvable');
  const country = Array.isArray(restaurant.data.countries)
    ? restaurant.data.countries[0]
    : restaurant.data.countries;
  if (!country) throw new NotFoundError('Pays du restaurant introuvable');

  const registry = await getRegistry();
  const provider = registry.resolve({
    method,
    countryIso2: country.iso2,
    currencyCode: country.currency_code,
  });
  if (!provider) return { outcome: 'unavailable', reason: 'no_provider' };

  const enabledMethod = await supabase
    .from('country_payment_methods')
    .select('method')
    .eq('country_id', restaurant.data.country_id)
    .eq('method', method)
    .eq('is_active', true)
    .maybeSingle();
  if (enabledMethod.error) {
    throw new Error(`Lecture des moyens de paiement impossible (code ${enabledMethod.error.code})`);
  }
  if (!enabledMethod.data) return { outcome: 'unavailable', reason: 'method_unavailable' };

  const plans = await supabase
    .from('pricing_plans')
    .select(
      'id, plan_code, currency_code, amount_minor, period_months, effective_from, effective_to, is_active',
    )
    .eq('currency_code', country.currency_code)
    .eq('is_active', true);
  if (plans.error) throw new Error(`Lecture des prix impossible (code ${plans.error.code})`);
  const plan = selectPricePlan(
    plans.data.map((row): PricePlan => ({
      id: row.id,
      planCode: row.plan_code,
      currencyCode: row.currency_code,
      amountMinor: row.amount_minor,
      periodMonths: row.period_months,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
      isActive: row.is_active,
    })),
    {
      currencyCode: country.currency_code,
      now,
      planCode: sponsorship ? SPONSORSHIP_PLAN_CODE : SUBSCRIPTION_PLAN_CODE,
    },
  );
  if (!plan) return { outcome: 'unavailable', reason: 'no_price' };

  // Un prestataire qui l'exige reçoit le nom et l'e-mail DU RESTAURATEUR (décision du propriétaire du 24/11/2026), lus dans son
  // profil avec SON client (la RLS ne renvoie que le sien) AVANT de créer la tentative : sans identité, aucune tentative n'existe.
  // Ces valeurs ne sont ni journalisées ni enregistrées dans les tables de paiement.
  let customer: { name: string; email: string } | undefined;
  if (provider.collectsCustomerIdentity) {
    if (!userId) throw new Error('Identité du payeur indisponible');
    const profile = await supabase
      .from('profiles')
      .select('full_name, email')
      .eq('id', userId)
      .maybeSingle();
    if (profile.error || !profile.data) {
      throw new Error(
        `Lecture du profil impossible${profile.error ? ` (code ${profile.error.code})` : ''}`,
      );
    }
    customer = { name: profile.data.full_name, email: profile.data.email };
  }

  const begin = sponsorship ? beginSponsorshipPayment : beginSubscriptionPayment;
  const begun = await begin({
    restaurantId,
    providerCode: provider.code,
    method,
    pricingPlanId: plan.id,
    requestId,
  });
  if (!begun.ok) {
    if (begun.code === 'payment_in_progress' && begun.internal_reference) {
      return { outcome: 'in_progress', reference: begun.internal_reference };
    }
    if (begun.code === 'price_changed') return { outcome: 'unavailable', reason: 'price_changed' };
    if (begun.code === 'restaurant_not_eligible') return { outcome: 'unavailable', reason: 'not_eligible' };
    return { outcome: 'unavailable', reason: 'not_payable' };
  }

  const siteUrl = clientEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, '');
  const returnUrl = `${siteUrl}/${locale}/dashboard/subscriptions/return?ref=${begun.internal_reference}`;

  let created;
  try {
    created = await provider.createPayment({
      internalReference: begun.internal_reference,
      // Montant et devise de la BASE (relus par begin_subscription_payment), jamais du navigateur.
      amountMinor: begun.amount_minor,
      currencyCode: begun.currency_code,
      method,
      countryIso2: country.iso2,
      description: PAYMENT_DESCRIPTION,
      returnUrl,
      ...(customer ? { customer } : {}),
    });
  } catch {
    // Le détail de l'erreur du prestataire reste hors des journaux : il peut citer des données du payeur.
    logger.error('payment_provider_failed', { provider: provider.code, requestId });
    await markAttemptFailed(begun.payment_id, 'provider_error');
    return { outcome: 'unavailable', reason: 'provider_error' };
  }

  if (!isAllowedRedirectUrl(created.redirectUrl, siteUrl)) {
    logger.error('payment_redirect_rejected', { provider: provider.code, requestId });
    await markAttemptFailed(begun.payment_id, 'provider_error');
    return { outcome: 'unavailable', reason: 'provider_error' };
  }

  // Sans cette référence le rapprochement se fait par la référence interne seule : on continue, en le signalant.
  if (!(await attachProviderReference(begun.payment_id, created.providerReference))) {
    logger.warn('payment_reference_not_attached', { provider: provider.code, requestId });
  }

  return {
    outcome: 'redirect',
    redirectUrl: created.redirectUrl,
    reference: begun.internal_reference,
    paymentId: begun.payment_id,
  };
}
