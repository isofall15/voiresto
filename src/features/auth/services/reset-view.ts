import 'server-only';
import { maskEmail } from './otp';
import { readPendingReset, readVerifiedReset } from './password-reset-cookies';

/**
 * Ce que la page de réinitialisation affiche pour le navigateur courant (décidé par les cookies signés, jamais par l'adresse) :
 *  - `password` : un code valable a été saisi, le nouveau mot de passe est à choisir ;
 *  - `code` : une demande est en cours, le code reçu est à saisir (adresse partiellement masquée) ;
 *  - `none` : aucune demande en cours (cookie absent, falsifié ou expiré) : la page propose de demander un code.
 * La page n'est ainsi « accessible » qu'avec une demande ou un code valable ; chaque action refait ses propres contrôles.
 */
export type ResetView =
  { step: 'password' } | { step: 'code'; maskedEmail: string } | { step: 'none' };

export async function getResetView(): Promise<ResetView> {
  if (await readVerifiedReset()) return { step: 'password' };
  const pending = await readPendingReset();
  if (pending) return { step: 'code', maskedEmail: maskEmail(pending.email) };
  return { step: 'none' };
}
