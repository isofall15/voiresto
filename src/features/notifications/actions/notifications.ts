'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { countUnreadNotifications } from '../queries/notifications';
import { emptyInputSchema, markNotificationReadSchema } from '../schemas/notification';

/**
 * Actions du centre de notifications. Toutes passent par le client Supabase DE L'UTILISATEUR : la RLS ne lui laisse lire et marquer
 * que SES lignes (politiques `notifications_select_own` et `notifications_update_own`), et le privilège de colonne et le déclencheur
 * de la phase 7 ne lui laissent modifier que `read_at`. Le filtre `user_id` ci-dessous est un second garde-fou : l'identifiant est
 * celui de la session, jamais une valeur du navigateur.
 */

/** Marque UNE notification comme lue. Idempotent : une notification déjà lue (ou d'un autre) ne change pas, et la réponse le dit. */
export const markNotificationReadAction = safeAction({
  name: 'notification.read',
  access: { kind: 'user' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: markNotificationReadSchema,
  handler: async ({ input, auth }) => {
    const { data, error } = await auth.supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', input.id)
      .eq('user_id', auth.userId)
      .eq('channel', 'in_app')
      .is('read_at', null)
      .select('id');
    if (error) throw new Error(`Marquage de la notification impossible (code ${error.code})`);
    return { updated: data.length };
  },
});

/** Marque toutes les notifications non lues de l'utilisateur comme lues. */
export const markAllNotificationsReadAction = safeAction({
  name: 'notification.read-all',
  access: { kind: 'user' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: emptyInputSchema,
  handler: async ({ auth }) => {
    const { data, error } = await auth.supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', auth.userId)
      .eq('channel', 'in_app')
      .is('read_at', null)
      .select('id');
    if (error) throw new Error(`Marquage des notifications impossible (code ${error.code})`);
    return { updated: data.length };
  },
});

/** Nombre de notifications non lues : lu par le navigateur toutes les minutes (repli simple de l'interrogation, sans Realtime). */
export const unreadCountAction = safeAction({
  name: 'notification.unread-count',
  access: { kind: 'user' },
  rateLimit: RATE_LIMIT_RULES.notificationsPoll,
  schema: emptyInputSchema,
  handler: async ({ auth }) => ({
    count: await countUnreadNotifications(auth.supabase, auth.userId),
  }),
});
