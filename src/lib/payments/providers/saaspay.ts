import { z } from 'zod';
import { currencyDecimals, decimalStringToMinor, minorToDecimalString } from '../amounts';
import { isPaymentMethod, type PaymentMethod } from '../methods';
import {
  IgnoredEventError,
  MalformedEventError,
  ProviderUnavailableError,
  type CreatedPayment,
  type CreatePaymentInput,
  type PaymentEvent,
  type PaymentProvider,
  type ProviderSupportInput,
  type VerifyWebhookInput,
  type WebhookVerification,
} from '../provider';
import { hmacSha256Hex, isFreshTimestamp, safeEqualHex } from '../signature';
import { paymentEventSchema, type PaymentEventType } from '../webhook-event';

/**
 * Adaptateur du prestataire SasPay (saspay.me), écrit le 24/11/2026 contre sa spécification OpenAPI officielle et contre un
 * paiement réel en bac à sable (docs/payments.md, section 1.2 bis). Rien ici n'est supposé : chaque règle ci-dessous est un fait
 * observé ou documenté par SasPay.
 *
 *  - Paiement : une SESSION de paiement hébergée (`POST /checkout-sessions/`). Le payeur est envoyé sur la page de SasPay, y choisit
 *    son réseau et confirme. Nous y inscrivons notre référence interne dans `metadata` : SasPay la renvoie dans chaque webhook.
 *  - Montants : chaîne décimale en unité principale (« 3000.00 »), calculée à partir de l'entier de la base (jamais d'un nombre à
 *    virgule). Le montant n'est jamais lu depuis le navigateur.
 *  - Frais : nous demandons `ADD_ON` (frais ajoutés au prix et réglés par le payeur, décision du propriétaire du 12/12/2026, à la
 *    place de `DEDUCTED`) ; l'écran l'annonce sous le prix. L'adaptateur fonctionne toutefois dans les DEUX modes (voir
 *    `interpretEvent`).
 *  - Webhook : en-têtes `X-Webhook-Signature` (HMAC-SHA256 hexadécimal de `{horodatage}.{corps brut}`) et `X-Webhook-Timestamp` ;
 *    fenêtre de rejeu de 300 secondes ; aucune identification d'événement dans le corps (clé d'idempotence : événement + identifiant
 *    de transaction).
 *  - Données personnelles : le nom et l'e-mail DU RESTAURATEUR sont transmis à la création (exigés par SasPay, autorisés par le
 *    propriétaire) ; le numéro de téléphone du payeur, présent dans les webhooks, n'est JAMAIS conservé.
 */
export const SAASPAY_PROVIDER_CODE = 'saaspay';
export const SAASPAY_SIGNATURE_HEADER = 'x-webhook-signature';
export const SAASPAY_TIMESTAMP_HEADER = 'x-webhook-timestamp';

export type SaaSPayEnvironment = 'sandbox' | 'production';

/** Adresses officielles (spécification OpenAPI). Fixées dans le code : aucune adresse ne vient de l'environnement (pas d'appel détourné). */
const API_BASE_URLS: Readonly<Record<SaaSPayEnvironment, string>> = {
  sandbox: 'https://sandbox-api.saspay.me/api/v1',
  production: 'https://api.saspay.me/api/v1',
};

/** Préfixe de clé de chaque environnement : une clé d'essai ne sert jamais en production, ni l'inverse. */
const KEY_PREFIXES: Readonly<Record<SaaSPayEnvironment, string>> = {
  sandbox: 'sk_test_',
  production: 'sk_live_',
};

/** Délai maximal d'un appel à SasPay. */
const REQUEST_TIMEOUT_MS = 15_000;
/** Durée de vie de la session de paiement : la même que celle d'une tentative en attente côté base (30 minutes). */
const SESSION_LIFETIME_MS = 30 * 60_000;

/**
 * Couverture d'encaissement : pays, devise et réseaux pour lesquels SasPay publie un TARIF d'encaissement (`GET /pricing/my-rates/`,
 * relevé du compte SANDBOX le 24/11/2026). Un réseau « sans tarif » n'est pas listé : il n'est pas utilisable pour encaisser. Les
 * pays absents (Niger, Guinée-Bissau, Centrafrique, Tchad, Guinée équatoriale, Guinée, Zambie) ne sont pas couverts.
 * À REVÉRIFIER avec le compte de production avant l'ouverture : la couverture peut différer.
 */
export const SAASPAY_COVERAGE: Readonly<
  Record<string, { readonly currency: string; readonly networks: readonly string[] }>
> = {
  SN: { currency: 'XOF', networks: ['expresso_sn', 'freemoney_sn', 'orange_sn', 'wave_sn'] },
  CI: {
    currency: 'XOF',
    networks: ['djamo_ci', 'mtn_ci', 'moov_ci', 'orange_ci', 'wave_ci'],
  },
  BJ: { currency: 'XOF', networks: ['celtiis_bj', 'mtn_bj', 'moov_bj'] },
  TG: { currency: 'XOF', networks: ['moov_tg', 'togocel'] },
  BF: { currency: 'XOF', networks: ['moov_bf', 'orange_bf', 'touchcash_bf'] },
  ML: { currency: 'XOF', networks: ['moov_ml', 'orange_ml', 'wave_ml'] },
  CM: { currency: 'XAF', networks: ['mtn_cm', 'orange_cm'] },
  CG: { currency: 'XAF', networks: ['airtel_cg', 'mtn_cg'] },
  GA: { currency: 'XAF', networks: ['airtel_ga', 'moov_ga'] },
  NG: { currency: 'NGN', networks: ['airtel_ng', 'mtn_ng', 'allbanks_ng'] },
  GH: { currency: 'GHS', networks: ['tigo_gh', 'mtn_gh'] },
  RW: { currency: 'RWF', networks: ['airtel_rw', 'mtn_rw'] },
  TZ: {
    currency: 'TZS',
    networks: ['airtel_tz', 'ezypesa_tz', 'halopesa_tz', 'ttcl_tz', 'mpesa_tz'],
  },
  KE: { currency: 'KES', networks: ['airtel_ke'] },
  UG: { currency: 'UGX', networks: ['airtel_ug', 'mtn_ug'] },
  MW: { currency: 'MWK', networks: ['airtel_mw', 'tnm_mw'] },
  CD: { currency: 'CDF', networks: ['afrimoney_cd', 'airtel_cd', 'orange_cd', 'vodacom_cd'] },
};

/** Moyen de paiement de Nearesto correspondant à un réseau SasPay (le paiement par carte n'est pas pris en charge). */
export function networkToMethod(network: string): PaymentMethod {
  if (network.startsWith('wave_')) return 'wave';
  if (network.startsWith('orange_')) return 'orange_money';
  if (network.startsWith('mtn_')) return 'mtn_momo';
  return 'other_mobile_money';
}

/** Moyens encaissés dans un pays (déduits des réseaux couverts). */
function coveredMethods(countryIso2: string): ReadonlySet<PaymentMethod> {
  const entry = Object.hasOwn(SAASPAY_COVERAGE, countryIso2) ? SAASPAY_COVERAGE[countryIso2] : null;
  return new Set((entry?.networks ?? []).map(networkToMethod));
}

/** Événements SasPay qui concernent un paiement d'abonnement, et leur traduction. Tout autre événement est ignoré. */
const EVENT_TYPES: Readonly<Record<string, PaymentEventType>> = {
  'transaction.created': 'payment.pending',
  'transaction.success': 'payment.succeeded',
  'transaction.failed': 'payment.failed',
  'transaction.cancelled': 'payment.canceled',
};

/** Préfixe de la référence donnée à un paiement que nous ne retrouvons pas (voir `interpretEvent`). */
export const UNMATCHED_REFERENCE_PREFIX = 'UNMATCHED-';

const decimalText = z.string().regex(/^\d{1,15}(?:\.\d{1,12})?$/);

/** Enveloppe d'un webhook : seul `event` est exigé à ce stade, le contenu est contrôlé selon l'événement. */
const envelopeSchema = z.object({ event: z.string().min(1).max(100), data: z.unknown() });

/**
 * Contenu d'un événement `transaction.*` : seuls les champs utiles sont lus, les autres (dont `msisdn`, le téléphone du payeur)
 * sont écartés dès cette lecture et n'existent plus ensuite.
 */
const transactionSchema = z.object({
  id: z.string().min(1).max(100),
  reference: z.string().max(100).optional(),
  type: z.string().max(40).optional(),
  status: z.string().min(1).max(40),
  amount: decimalText,
  fee: decimalText.optional(),
  charged: decimalText.optional(),
  net_amount: decimalText.optional(),
  fee_charge_mode: z.string().max(20).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  network: z.string().max(40).optional(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
});

/** Réponse de création d'une session : succès, identifiant de session et adresse de paiement. */
const sessionResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({ id: z.string().min(1).max(100), checkout_url: z.string().max(2000) }),
});

export type SaaSPayConfig = {
  apiKey: string;
  webhookSecret: string;
  environment: SaaSPayEnvironment;
  /** Pour les tests : remplace `fetch` et l'horloge. */
  fetch?: typeof fetch;
  now?: () => Date;
};

/**
 * Montant au format de la documentation de SasPay : toujours deux chiffres après la virgule, même pour une devise sans décimale
 * (« 3000.00 » pour 3 000 francs CFA), comme dans tous ses exemples et ses réponses.
 */
function amountForSaaSPay(amountMinor: number, decimals: number): string {
  return decimals === 0
    ? `${minorToDecimalString(amountMinor, 0)}.00`
    : minorToDecimalString(amountMinor, decimals);
}

/** Adresse de paiement acceptée : https, sans identifiants, sur un sous-domaine de saspay.me (jamais ailleurs). */
function isSaaSPayCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      (host === 'saspay.me' || host.endsWith('.saspay.me'))
    );
  } catch {
    return false;
  }
}

export class SaaSPayProvider implements PaymentProvider {
  readonly code = SAASPAY_PROVIDER_CODE;
  readonly collectsCustomerIdentity = true;

  private readonly apiKey: string;
  private readonly webhookSecret: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;

  constructor(config: SaaSPayConfig) {
    // Les messages ne citent jamais une valeur : seulement la règle enfreinte.
    if (!config.apiKey.startsWith(KEY_PREFIXES[config.environment]) || config.apiKey.length < 20) {
      throw new Error('Clé SasPay incohérente avec l’environnement choisi');
    }
    if (config.webhookSecret.length < 32 || /\s/.test(config.webhookSecret)) {
      throw new Error('Secret de webhook SasPay trop court ou invalide');
    }
    if (config.webhookSecret === config.apiKey) {
      throw new Error('Le secret de webhook SasPay ne doit pas être la clé d’API');
    }
    this.apiKey = config.apiKey;
    this.webhookSecret = config.webhookSecret;
    this.baseUrl = API_BASE_URLS[config.environment];
    this.fetchImpl = config.fetch ?? fetch;
    this.now = config.now ?? (() => new Date());
  }

  supports(input: ProviderSupportInput): boolean {
    if (!isPaymentMethod(input.method)) return false;
    const entry = Object.hasOwn(SAASPAY_COVERAGE, input.countryIso2)
      ? SAASPAY_COVERAGE[input.countryIso2]
      : undefined;
    if (!entry || entry.currency !== input.currencyCode) return false;
    return coveredMethods(input.countryIso2).has(input.method);
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatedPayment> {
    const decimals = currencyDecimals(input.currencyCode);
    if (decimals === null || !input.customer) throw new ProviderUnavailableError();
    const covered = Object.hasOwn(SAASPAY_COVERAGE, input.countryIso2)
      ? SAASPAY_COVERAGE[input.countryIso2]
      : undefined;
    if (!covered || covered.currency !== input.currencyCode) throw new ProviderUnavailableError();

    const body = {
      amount: amountForSaaSPay(input.amountMinor, decimals),
      currency: input.currencyCode,
      description: input.description,
      country: input.countryIso2,
      customer_email: input.customer.email,
      customer_name: input.customer.name,
      return_url: input.returnUrl,
      // Notre référence interne : SasPay la renvoie dans les webhooks (`data.metadata`), c'est ainsi que le paiement est retrouvé.
      metadata: { nearesto_reference: input.internalReference },
      fee_charge_mode: 'ADD_ON',
      expires_at: new Date(this.now().getTime() + SESSION_LIFETIME_MS).toISOString(),
    };

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/checkout-sessions/`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        // Aucune redirection suivie : la clé d'API ne doit jamais partir vers une autre adresse.
        redirect: 'error',
        cache: 'no-store',
      });
    } catch {
      throw new ProviderUnavailableError();
    }
    // Ni le corps ni l'en-tête de la réponse ne sont repris dans l'erreur : ils peuvent citer le nom et l'e-mail du payeur.
    if (response.status !== 201 && response.status !== 200) throw new ProviderUnavailableError();

    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new ProviderUnavailableError();
    }
    const parsed = sessionResponseSchema.safeParse(json);
    if (!parsed.success || !isSaaSPayCheckoutUrl(parsed.data.data.checkout_url)) {
      throw new ProviderUnavailableError();
    }
    return { providerReference: parsed.data.data.id, redirectUrl: parsed.data.data.checkout_url };
  }

  verifyWebhook({ rawBody, headers, now }: VerifyWebhookInput): WebhookVerification {
    const signature = headers.get(SAASPAY_SIGNATURE_HEADER);
    if (!signature) return { valid: false, reason: 'missing_signature' };
    const timestamp = headers.get(SAASPAY_TIMESTAMP_HEADER);
    if (!timestamp) return { valid: false, reason: 'missing_timestamp' };
    if (!/^\d{1,12}$/.test(timestamp)) return { valid: false, reason: 'bad_timestamp' };
    if (!isFreshTimestamp(Number(timestamp), now))
      return { valid: false, reason: 'stale_timestamp' };

    const expected = hmacSha256Hex(this.webhookSecret, `${timestamp}.${rawBody}`);
    return safeEqualHex(signature, expected)
      ? { valid: true }
      : { valid: false, reason: 'bad_signature' };
  }

  interpretEvent(rawBody: string): PaymentEvent {
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new MalformedEventError();
    }
    const envelope = envelopeSchema.safeParse(json);
    if (!envelope.success) throw new MalformedEventError();

    // Retraits, transferts, événement de test... : authentiques mais sans objet ici.
    const type = Object.hasOwn(EVENT_TYPES, envelope.data.event)
      ? EVENT_TYPES[envelope.data.event]
      : undefined;
    if (!type) throw new IgnoredEventError();

    const data = transactionSchema.safeParse(envelope.data.data);
    if (!data.success) throw new MalformedEventError();
    const tx = data.data;
    // Un retrait n'est jamais un paiement d'abonnement.
    if (tx.type !== undefined && tx.type !== 'PAIEMENT') throw new IgnoredEventError();
    // Un « succès » dont l'état n'est pas « SUCCESS » est incohérent : il n'active rien.
    if (type === 'payment.succeeded' && tx.status !== 'SUCCESS') throw new MalformedEventError();

    const decimals = currencyDecimals(tx.currency);
    if (decimals === null) throw new MalformedEventError();
    const amount = decimalStringToMinor(tx.amount, decimals);
    if (amount === null) throw new MalformedEventError();

    // `amount` est le montant DEMANDÉ (renvoyé tel quel) ; `charged` est ce que le payeur a réellement déboursé : égal à `amount`
    // en mode DEDUCTED, majoré des frais en mode ADD_ON. On ne confirme que sur le montant demandé, et jamais si le payeur a
    // payé MOINS que lui : on annonce alors le plus petit des deux, que la base refusera (montant différent du prix attendu).
    let amountMinor = amount;
    if (tx.charged !== undefined) {
      const charged = decimalStringToMinor(tx.charged, decimals);
      if (charged === null) throw new MalformedEventError();
      if (type === 'payment.succeeded') amountMinor = Math.min(amount, charged);
    }

    // Notre référence interne, inscrite dans `metadata` à la création. Sans elle (champ non documenté par SasPay, mais observé),
    // le paiement ne peut pas être retrouvé : on lui donne une référence qui ne correspond à rien, pour que la base le CONSERVE
    // comme événement « ignoré » avec une trace d'audit (`payment.reject`) à rapprocher à la main, au lieu de le perdre.
    const reference = tx.metadata?.['nearesto_reference'];
    const internalReference =
      typeof reference === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(reference)
        ? reference
        : `${UNMATCHED_REFERENCE_PREFIX}${tx.id.replace(/[^A-Za-z0-9_-]/g, '_')}`.slice(0, 64);

    const event = paymentEventSchema.safeParse({
      // SasPay ne donne aucun identifiant d'événement : une transaction ne réussit qu'une fois, donc événement + transaction.
      eventId: `${envelope.data.event}:${tx.id}`,
      type,
      internalReference,
      // Volontairement nul : `data.id` est l'identifiant de la TRANSACTION, alors que la base garde l'identifiant de la SESSION
      // (créé avant le paiement) ; les comparer ferait refuser le paiement. La transaction est conservée dans la charge utile.
      providerReference: null,
      amountMinor,
      currencyCode: tx.currency,
      failureCode: type === 'payment.failed' ? 'provider_failed' : null,
      // Charge utile EXPURGÉE : jamais le téléphone du payeur ni son identité.
      payload: {
        event: envelope.data.event,
        transaction_id: tx.id,
        saaspay_reference: tx.reference ?? null,
        status: tx.status,
        amount: tx.amount,
        fee: tx.fee ?? null,
        charged: tx.charged ?? null,
        net_amount: tx.net_amount ?? null,
        fee_charge_mode: tx.fee_charge_mode ?? null,
        currency: tx.currency,
        country: tx.country ?? null,
        network: tx.network ?? null,
      },
    });
    if (!event.success) throw new MalformedEventError();
    return event.data;
  }
}
