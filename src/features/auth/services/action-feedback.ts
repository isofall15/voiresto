import type { ActionError } from '@/lib/security/safe-action';

/**
 * Message de formulaire déduit d'une réponse d'erreur d'une action (ou d'une panne réseau), côté navigateur. Aucun
 * détail technique n'arrive jusqu'ici : seulement un code traduisible, un identifiant de corrélation et, pour la
 * limite de débit, le délai d'attente.
 */
export type FormFeedback =
  | { kind: 'offline' }
  | { kind: 'generic'; errorId?: string }
  | { kind: 'rateLimited'; retryAfterSeconds: number }
  | { kind: 'fixErrors' };

/** Message à afficher pour une erreur renvoyée par le serveur (hors erreurs de champ, traitées à part). */
export function feedbackFor(error: ActionError): FormFeedback {
  switch (error.code) {
    case 'RATE_LIMITED':
      return { kind: 'rateLimited', retryAfterSeconds: Math.max(1, error.retryAfterSeconds ?? 60) };
    case 'VALIDATION':
      return { kind: 'fixErrors' };
    default:
      return { kind: 'generic', errorId: error.errorId };
  }
}

/** Premier code de problème de chaque champ, tel que le serveur le renvoie (« too_small », « no_digit »...). */
export function firstCodePerField(error: ActionError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [field, codes] of Object.entries(error.fieldErrors ?? {})) {
    const first = codes[0];
    if (first) result[field] = first;
  }
  return result;
}
