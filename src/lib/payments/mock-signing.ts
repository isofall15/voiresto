import { createHmac } from 'node:crypto';

/**
 * Signature du prestataire SIMULÉ : même format que celui de la documentation publique de SasPay (HMAC-SHA256 de
 * `{horodatage}.{corps brut}` en hexadécimal, en-têtes `X-Webhook-Signature` et `X-Webhook-Timestamp`), sans en dépendre. Ce
 * fichier est partagé par l'adaptateur, par les tests de parcours (qui jouent le rôle du prestataire) et par le script
 * `scripts/payments/send-mock-event.mjs` : il n'importe QUE des modules de Node (pas d'alias de projet, pas de fichier voisin),
 * car Node l'exécute tel quel, en effaçant les types.
 */
export const MOCK_SIGNATURE_HEADER = 'x-webhook-signature';
export const MOCK_TIMESTAMP_HEADER = 'x-webhook-timestamp';

/** En-têtes signés pour un corps donné (le corps doit être envoyé EXACTEMENT tel qu'il a été signé). */
export function signMockWebhook(
  secret: string,
  rawBody: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): Record<string, string> {
  const signature = createHmac('sha256', secret)
    .update(`${timestampSeconds}.${rawBody}`, 'utf8')
    .digest('hex');
  return {
    [MOCK_TIMESTAMP_HEADER]: String(timestampSeconds),
    [MOCK_SIGNATURE_HEADER]: signature,
  };
}
