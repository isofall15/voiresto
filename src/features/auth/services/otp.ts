/**
 * Constantes et fonctions pures du code à usage unique envoyé par e-mail (sans dépendance : importées aussi par les
 * composants du navigateur).
 */

/** Nombre de chiffres du code (`otp_length` de supabase/config.toml). */
export const OTP_LENGTH = 6;

/**
 * Durée de validité du code, en secondes (`otp_expiry` de supabase/config.toml : dix minutes). Un test compare cette
 * constante à la configuration : elles ne peuvent pas diverger sans que la suite de tests le signale. Elle sert à
 * distinguer « code expiré » de « code incorrect » (le service d'authentification répond la même erreur dans les
 * deux cas).
 */
export const OTP_EXPIRY_SECONDS = 600;

/** Délai minimal entre deux envois du code, en secondes (bouton « Renvoyer le code » et limite côté serveur). */
export const RESEND_DELAY_SECONDS = 60;

/** Le code envoyé à `sentAt` (millisecondes) est-il expiré à l'instant `now` ? */
export function isCodeExpired(sentAt: number, now: number): boolean {
  return now - sentAt > OTP_EXPIRY_SECONDS * 1000;
}

/** Secondes à attendre avant de pouvoir renvoyer un code envoyé à `sentAt` (0 si le renvoi est déjà possible). */
export function secondsUntilResend(sentAt: number, now: number): number {
  const elapsedSeconds = Math.floor((now - sentAt) / 1000);
  return Math.min(RESEND_DELAY_SECONDS, Math.max(0, RESEND_DELAY_SECONDS - elapsedSeconds));
}

/**
 * Adresse e-mail partiellement masquée pour l'affichage (« a***@exemple.com ») : elle reste reconnaissable par son
 * propriétaire sans s'afficher en entier sur l'écran d'un téléphone partagé.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  const first = Array.from(email.slice(0, at))[0] ?? '';
  return `${first}***${email.slice(at)}`;
}
