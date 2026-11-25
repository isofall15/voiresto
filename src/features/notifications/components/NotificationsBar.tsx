import type { SupabaseClient } from '@supabase/supabase-js';
import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { logger } from '@/lib/security/logger';
import type { Database } from '@/lib/supabase/database.types';
import { countUnreadNotifications } from '../queries/notifications';
import { NotificationBell } from './NotificationBell';

/**
 * Bandeau de l'espace restaurateur : la cloche des notifications, alignée en fin de ligne (à droite en français, à gauche en arabe).
 * Le compteur initial est lu côté serveur avec le client DE L'UTILISATEUR (la RLS ne lui renvoie que ses lignes). Si la lecture échoue,
 * la cloche s'affiche sans compteur : une panne des notifications ne doit jamais empêcher l'accès à l'espace.
 *
 * Le bandeau est une REGION nommée (« Notifications ») : tout le contenu d'une page doit être dans un repère de navigation, sans quoi
 * les lecteurs d'écran le « perdent » (règle `region` d'axe, contrôlée par les parcours d'accessibilité de l'espace restaurateur).
 */
export async function NotificationsBar({
  supabase,
  userId,
}: {
  supabase: SupabaseClient<Database>;
  userId: string;
}) {
  const t = await getTranslations('notifications');
  let unread = 0;
  try {
    unread = await countUnreadNotifications(supabase, userId);
  } catch {
    logger.warn('notifications_count_failed', {});
  }

  return (
    <section aria-label={t('title')} className="border-b border-line bg-white">
      <Container className="flex justify-end py-1">
        <NotificationBell initialCount={unread} />
      </Container>
    </section>
  );
}
