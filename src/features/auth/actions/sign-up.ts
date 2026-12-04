'use server';

import { createClient } from '@/lib/supabase/server';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { signUpSchema } from '../schemas/sign-up';
import { isAlreadyRegisteredError, toAuthFailure } from '../services/auth-errors';
import { enforceEmailRateLimit } from '../services/email-rate-limit';
import { writePendingVerification } from '../services/pending-cookie';

/**
 * Inscription (prompt 10) : crée le compte Supabase Auth avec le nom et le téléphone en métadonnées ; la gâchette
 * `handle_new_user` de la base crée dans la même transaction le profil et le rôle « restaurateur ». Le service envoie
 * le code à six chiffres ; le navigateur est ensuite dirigé vers la page de vérification.
 *
 * Protection par `safeAction` : refus cross-site, limite par adresse IP (dix inscriptions par heure), validation
 * stricte, erreurs génériques. S'y ajoute la limite par adresse e-mail (cinq par heure, quelle que soit l'IP).
 *
 * Adresse déjà inscrite : la réponse est IDENTIQUE à celle d'une nouvelle inscription (même résultat, même page de
 * vérification, même cookie) : rien ne révèle qu'un compte existe. La page de vérification propose, pour tout le
 * monde, de se connecter ou de réinitialiser son mot de passe. Compte non vérifié qui recommence : le service renvoie
 * un nouveau code (son mot de passe d'origine reste le seul valable : voir docs/runbooks/email.md).
 */
export const signUpAction = safeAction({
  name: 'auth.signup',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.signup,
  schema: signUpSchema,
  audit: { action: 'user.signup_requested', resourceType: 'user' },
  handler: async ({ input }) => {
    await enforceEmailRateLimit(RATE_LIMIT_RULES.signupByEmail, 'auth.signup', input.email);

    const supabase = await createClient();
    const { error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        // Métadonnées relues et revalidées par la gâchette de la base. Aucun rôle : il est attribué par la gâchette.
        // « locale » choisit la langue des e-mails d'authentification et devient la langue préférée du profil.
        data: {
          full_name: input.fullName,
          ...(input.phone ? { phone: input.phone } : {}),
          ...(input.locale ? { locale: input.locale } : {}),
        },
      },
    });
    if (error && !isAlreadyRegisteredError(error)) throw toAuthFailure(error);

    await writePendingVerification({ email: input.email, sentAt: Date.now() });
    return { next: 'verify-email' as const };
  },
});
