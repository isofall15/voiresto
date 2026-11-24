import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { isPaymentMethod } from '../methods';
import { MOCK_SIGNATURE_HEADER, MOCK_TIMESTAMP_HEADER } from '../mock-signing';
import {
  MalformedEventError,
  type CreatedPayment,
  type CreatePaymentInput,
  type PaymentEvent,
  type PaymentProvider,
  type RefundInput,
  type VerifyWebhookInput,
  type WebhookVerification,
} from '../provider';
import { hmacSha256Hex, isFreshTimestamp, safeEqualHex } from '../signature';
import { paymentEventSchema, PAYMENT_EVENT_TYPES } from '../webhook-event';

/**
 * Prestataire de paiement SIMULÉ (code « mock »). Il sert aux tests et au développement : il applique les MÊMES contrôles qu'un
 * vrai prestataire (signature HMAC en temps constant sur le corps brut, fenêtre de rejeu de 300 secondes), pour que les tests
 * exercent le vrai chemin du webhook. Il est REFUSÉ au démarrage si APP_ENV=production (src/lib/env/schema.ts) et la route du
 * webhook le traite alors comme un prestataire inconnu.
 *
 * Ce n'est PAS un modèle de SasPay ni d'un autre prestataire : le format du corps ci-dessous est celui de ce simulateur seulement.
 * Le « paiement » ne passe par aucun service : l'adresse de redirection est directement la page de retour du site, et le test
 * (ou le script `scripts/payments/send-mock-event.mjs`) joue le rôle du prestataire en envoyant un événement signé.
 */
export const MOCK_PROVIDER_CODE = 'mock';

/** Corps d'un événement du simulateur. Les champs inconnus sont ignorés : seuls ceux listés ici sont conservés. */
const mockBodySchema = z.object({
  id: z.string(),
  type: z.enum(PAYMENT_EVENT_TYPES),
  reference: z.string(),
  provider_reference: z.string().optional(),
  amount: z.number().optional(),
  currency: z.string().optional(),
  failure_code: z.string().optional(),
});

/** Chemin et paramètres d'une adresse du site (« /fr/dashboard/... »). */
function sitePath(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

export class MockProvider implements PaymentProvider {
  readonly code = MOCK_PROVIDER_CODE;

  constructor(private readonly secret: string) {
    if (secret.length < 32) throw new Error('Le secret du prestataire simulé est trop court');
  }

  supports(input: { method: string }): boolean {
    return isPaymentMethod(input.method);
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatedPayment> {
    return {
      providerReference: `mock_${randomBytes(8).toString('hex')}`,
      // Aucun service externe : le payeur revient directement sur la page de retour (qui lit la base), par un CHEMIN du site (sans
      // hôte ni port : le simulateur marche sur tout serveur local, quel que soit son port).
      redirectUrl: sitePath(input.returnUrl),
    };
  }

  verifyWebhook({ rawBody, headers, now }: VerifyWebhookInput): WebhookVerification {
    const signature = headers.get(MOCK_SIGNATURE_HEADER);
    if (!signature) return { valid: false, reason: 'missing_signature' };
    const timestamp = headers.get(MOCK_TIMESTAMP_HEADER);
    if (!timestamp) return { valid: false, reason: 'missing_timestamp' };
    if (!/^\d{1,12}$/.test(timestamp)) return { valid: false, reason: 'bad_timestamp' };
    if (!isFreshTimestamp(Number(timestamp), now))
      return { valid: false, reason: 'stale_timestamp' };

    const expected = hmacSha256Hex(this.secret, `${timestamp}.${rawBody}`);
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
    const body = mockBodySchema.safeParse(json);
    if (!body.success) throw new MalformedEventError();

    const event = paymentEventSchema.safeParse({
      eventId: body.data.id,
      type: body.data.type,
      internalReference: body.data.reference,
      providerReference: body.data.provider_reference ?? null,
      amountMinor: body.data.amount ?? null,
      currencyCode: body.data.currency ?? null,
      failureCode: body.data.failure_code ?? null,
      // Charge utile EXPURGÉE : le type, le montant et la devise seulement.
      payload: {
        type: body.data.type,
        amount: body.data.amount ?? null,
        currency: body.data.currency ?? null,
      },
    });
    if (!event.success) throw new MalformedEventError();
    return event.data;
  }

  async refund(input: RefundInput): Promise<{ providerRefundReference: string }> {
    if (input.amountMinor <= 0) throw new Error('Montant de remboursement invalide');
    return { providerRefundReference: `mockrf_${randomBytes(8).toString('hex')}` };
  }
}
