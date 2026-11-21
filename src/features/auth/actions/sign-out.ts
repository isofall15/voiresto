'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { logger } from '@/lib/security/logger';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { clearSessionActivity, clearSupabaseSessionCookies } from '@/lib/security/session-cookie';
import { auditSignedOut } from '../services/login-audit';

/**
 * Déconnexion (prompt 11), côté serveur : le service d'authentification RÉVOQUE la session (le jeton de rafraîchissement ne
 * sert plus), puis les cookies sont vidés : ceux de Supabase et le suivi d'activité. Un échec du service (réseau) ne laisse
 * jamais le navigateur connecté : les cookies sont supprimés quoi qu'il arrive (l'échec de la révocation est journalisé).
 *
 * Accès « public » : se déconnecter doit toujours être possible, même avec une session déjà expirée. Seule la session du
 * navigateur courant est révoquée (`scope: 'local'`), pas celles des autres appareils du titulaire.
 *
 * Après la réponse, le navigateur charge la page de connexion par une navigation COMPLÈTE : le cache de navigation du
 * navigateur est ainsi vidé, et le bouton « retour » ne ramène à aucune page privée (celles-ci sont aussi servies avec
 * `Cache-Control: no-store`, voir src/proxy.ts).
 */
export const signOutAction = safeAction({
  name: 'auth.sign-out',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: z.strictObject({}),
  handler: async ({ requestId }) => {
    const supabase = await createClient();
    // Titulaire de la session, pour l'audit (meilleur effort : sans session valable, il n'y a rien à consigner).
    const { data } = await supabase.auth.getUser();
    const userId = data.user?.id;

    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch (error) {
      // Le service est injoignable : la session ne peut pas être révoquée maintenant. Le navigateur, lui, doit être
      // déconnecté quand même : l'incident est journalisé (à superviser) et les cookies sont supprimés ci-dessous.
      logger.warn('sign_out_revocation_failed', { cause: error });
    }
    await clearSupabaseSessionCookies();
    await clearSessionActivity();

    if (userId) await auditSignedOut({ userId, requestId });
    return { status: 'signed_out' as const };
  },
});
