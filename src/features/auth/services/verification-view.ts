import 'server-only';
import { maskEmail, secondsUntilResend } from './otp';
import { readPendingVerification } from './pending-cookie';

export type VerificationView = {
  /** Adresse e-mail partiellement masquée pour l'affichage. */
  maskedEmail: string;
  /** Secondes restantes avant de pouvoir renvoyer le code. */
  initialResendSeconds: number;
};

/** Ce que la page de vérification affiche pour le navigateur courant, ou nul s'il n'y a aucune vérification en cours. */
export async function getVerificationView(): Promise<VerificationView | null> {
  const pending = await readPendingVerification();
  if (!pending) return null;
  return {
    maskedEmail: maskEmail(pending.email),
    initialResendSeconds: secondsUntilResend(pending.sentAt, Date.now()),
  };
}
