'use server';

import { createClient } from '@/lib/supabase/server';
import { loadIdentity } from '@/lib/security/identity';
import { resolveReturnTo } from '@/lib/security/return-to';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { startSessionActivity } from '@/lib/security/session-cookie';
import { signInSchema } from '../schemas/sign-in';
import {
  isEmailNotConfirmedError,
  isInvalidCredentialsError,
  toAuthFailure,
} from '../services/auth-errors';
import { enforceEmailAndIpRateLimit } from '../services/email-rate-limit';
import { auditRepeatedLoginFailure, auditSignedIn } from '../services/login-audit';
import { RESEND_DELAY_SECONDS } from '../services/otp';
import { writePendingVerification } from '../services/pending-cookie';
import { MIN_FAILED_LOGIN_MS, holdMinimumDuration } from '../services/response-timing';


/**
 * Issues NORMALES de la connexion (jamais des erreurs techniques) : le navigateur affiche le message qui correspond.
 *  - `signed_in` : session ouverte (cookies posés par le client Supabase serveur) ; `redirectTo` est la destination VALIDÉE
 *    par la liste blanche (jamais une adresse du navigateur recopiée) ;
 *  - `invalid_credentials` : adresse inconnue OU mot de passe incorrect : le même résultat dans les deux cas ;
 *  - `email_not_confirmed` : le mot de passe est correct mais l'adresse n'est pas vérifiée : le navigateur ouvre la page de
 *    vérification, qui propose le renvoi du code ;
 *  - `suspended` : le mot de passe est correct mais le compte est suspendu ; aucune session n'est conservée.
 * « Trop de tentatives » est une erreur « RATE_LIMITED » avec le délai d'attente.
 */
export type SignInOutcome =
  | { status: 'signed_in'; redirectTo: string }
  | { status: 'invalid_credentials' | 'email_not_confirmed' | 'suspended' };

/**
 * Connexion (prompt 11) par `supabase.auth.signInWithPassword`, côté serveur.
 *
 * Force brute : cinq tentatives par quinze minutes et par COUPLE (adresse e-mail + adresse IP), plus une limite large par
 * adresse IP seule (`safeAction`). La sixième tentative du couple est refusée MÊME AVEC LE BON mot de passe, avec le délai
 * restant. Les tentatives réussies comptent aussi : le décompte ne dépend pas de la réponse, que l'attaquant ne doit pas pouvoir
 * lire avant de décider d'insister.
 *
 * Aucune révélation : adresse inconnue et mot de passe incorrect donnent la même réponse, APRÈS la même durée minimale (le service
 * de comptes répond plus vite pour une adresse inconnue : faille F8, services/response-timing.ts). Journal d'audit : connexion réussie
 * et, une seule fois par fenêtre, le dernier échec autorisé du couple (échecs répétés), sans adresse en clair.
 *
 * L'ouverture d'une session crée aussi le suivi d'activité (cookie signé : politique d'expiration, session-activity.ts) ;
 * un compte suspendu est refusé tout de suite, sans session.
 */
export const signInAction = safeAction({
  name: 'auth.sign-in',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.loginByIp,
  schema: signInSchema,
  handler: async ({ input, requestId }): Promise<SignInOutcome> => {
    const attempt = await enforceEmailAndIpRateLimit(
      RATE_LIMIT_RULES.login,
      'auth.sign-in',
      input.email,
    );

    const supabase = await createClient();
    // Départ du chronomètre de la durée minimale d'un échec (F8) : seul l'appel au service de comptes varie selon que l'adresse existe.
    const startedAt = Date.now();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });

    if (error) {
      if (isEmailNotConfirmedError(error)) {
        // Le dernier code a pu être envoyé il y a longtemps (ou jamais reçu) : l'heure d'envoi est reculée pour que le renvoi
        // soit proposé tout de suite. Le cookie signé donne l'adresse à vérifier : elle ne vient jamais du navigateur.
        await writePendingVerification({
          email: input.email,
          sentAt: Date.now() - (RESEND_DELAY_SECONDS + 1) * 1000,
        });
        return { status: 'email_not_confirmed' };
      }
      if (isInvalidCredentialsError(error)) {
        if (attempt.remaining === 0) {
          await auditRepeatedLoginFailure({ email: input.email, requestId });
        }
        // F8 : adresse inconnue et compte existant ne se distinguent pas par la durée de la réponse.
        await holdMinimumDuration(startedAt, MIN_FAILED_LOGIN_MS);
        return { status: 'invalid_credentials' };
      }
      throw toAuthFailure(error);
    }
    if (!data.user || !data.session) throw new Error("La connexion n'a ouvert aucune session");

    const identity = await loadIdentity(supabase, data.user.id);
    if (!identity.active) {
      // Compte suspendu : aucune session ne reste ouverte (les cookies posés par la connexion sont retirés).
      await supabase.auth.signOut({ scope: 'local' });
      return { status: 'suspended' };
    }

    await startSessionActivity(data.user.id, identity.roles);
    await auditSignedIn({ userId: data.user.id, roles: identity.roles, requestId });

    return { status: 'signed_in', redirectTo: resolveReturnTo(input.returnTo, input.locale) };
  },
});
