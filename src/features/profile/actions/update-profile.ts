'use server';

import { NotFoundError } from '@/lib/security/errors';
import { logger } from '@/lib/security/logger';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { profileUpdateSchema } from '../schemas/profile';

/**
 * Modification de MON profil (prompt 11) : nom, téléphone et langue préférée. Un utilisateur ne peut modifier que son propre
 * profil, vérifié DEUX fois :
 *  - côté serveur : l'identifiant visé est celui de la session (`auth.userId`), jamais une valeur du navigateur (le schéma
 *    strict refuse d'ailleurs tout champ `id`, `email`, `isActive` ou rôle) ;
 *  - par la base : la RLS (politique `profiles_update_own_or_suspend`), les privilèges de colonnes (seuls nom, téléphone,
 *    langue et état sont modifiables) et la gâchette `profiles_guard_client_update` (seul le titulaire modifie ces champs).
 *
 * L'écriture passe par le client Supabase DE L'UTILISATEUR, jamais par la clé de service. Si la base ne modifie aucune ligne
 * (compte suspendu : la RLS le refuse), la réponse est « introuvable ». L'audit ne consigne que l'action et la ressource :
 * jamais le nom ni le téléphone.
 */
export const updateProfileAction = safeAction({
  name: 'profile.update',
  access: { kind: 'user' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: profileUpdateSchema,
  handler: async ({ input, auth }) => {
    const { data, error } = await auth.supabase
      .from('profiles')
      .update({
        full_name: input.fullName,
        phone: input.phone ?? null,
        preferred_locale: input.preferredLocale,
      })
      .eq('id', auth.userId)
      .select('id')
      .maybeSingle();

    if (error) throw new Error(`Modification du profil impossible (code ${error.code})`);
    if (!data) throw new NotFoundError('Profil non modifiable par ce compte');

    // Les e-mails d'authentification lisent la langue dans les métadonnées du compte, pas dans « profiles » : on la
    // recopie. Le profil est déjà enregistré ; un échec ici n'annule rien (journalisé sans aucune donnée personnelle).
    try {
      const synced = await auth.supabase.auth.updateUser({ data: { locale: input.preferredLocale } });
      if (synced.error) logger.warn('profile.email_locale_not_synced', { code: synced.error.code });
    } catch {
      logger.warn('profile.email_locale_not_synced');
    }
    return { userId: auth.userId };
  },
  audit: {
    action: 'profile.update',
    resourceType: 'profile',
    resourceId: (_input, result) => result?.userId,
  },
});
