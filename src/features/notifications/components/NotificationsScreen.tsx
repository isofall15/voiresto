import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Badge } from '@/components/ui/Badge';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import type { IconName } from '@/components/ui/icon-data';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import { listNotifications } from '../queries/notifications';
import type { NotificationItem } from '../types/notification';
import { MarkAllReadButton, MarkReadButton } from './MarkReadButtons';

/** Pictogramme de chaque type : l'icône porte le sens, la couleur ne fait que l'accompagner. */
const TYPE_ICONS: Record<NotificationItem['type'], IconName> = {
  subscription_expiring: 'clock',
  subscription_expired: 'alert',
  restaurant_reactivated: 'success',
  payment_succeeded: 'success',
  payment_failed: 'error',
  restaurant_suspended: 'lock',
};

/** Date lisible dans la langue de l'interface, en UTC (une date de la plateforme, pas d'un fuseau). */
function formatDay(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(iso),
  );
}

type Translate = Awaited<ReturnType<typeof getTranslations<'notifications'>>>;

/** Texte d'une notification dans la langue de l'interface (une phrase par type ; un texte neutre pour les types non produits). */
export function notificationMessage(t: Translate, item: NotificationItem): string {
  const restaurant = item.restaurantName ?? t('thisRestaurant');
  switch (item.type) {
    case 'subscription_expiring':
      return t('item.subscription_expiring', { restaurant, days: item.days ?? 1 });
    case 'subscription_expired':
      return t('item.subscription_expired', { restaurant });
    case 'restaurant_reactivated':
      return t('item.restaurant_reactivated', { restaurant });
    default:
      return t('item.other');
  }
}

/**
 * Centre de notifications du restaurateur : ses notifications les plus récentes (la RLS ne renvoie QUE les siennes), les non lues
 * en évidence (pastille « Non lue » et trait vert : ni la couleur seule, ni le texte seul), un bouton « Marquer comme lue » par
 * notification et « Tout marquer comme lu ». Pages privées : rendues à chaque requête.
 */
export async function NotificationsScreen({ locale }: { locale: Locale }) {
  const t = await getTranslations('notifications');
  const auth = await requireUserOrRedirect(locale);
  const items = await listNotifications(auth.supabase, auth.userId);
  const hasUnread = items.some((item) => item.readAt === null);

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <Link href="/dashboard" className="font-bold text-green-700 underline">
            {t('back')}
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Heading level={1} className="flex items-center gap-3">
              <Icon name="bell" size="xl" />
              {t('title')}
            </Heading>
            {hasUnread ? <MarkAllReadButton /> : null}
          </div>

          {items.length === 0 ? (
            <Text>{t('empty')}</Text>
          ) : (
            <ul className="flex flex-col gap-3">
              {items.map((item) => {
                const unread = item.readAt === null;
                const showsSubscriptions =
                  item.type === 'subscription_expiring' || item.type === 'subscription_expired';
                return (
                  <li
                    key={item.id}
                    data-unread={unread ? 'true' : 'false'}
                    className={
                      unread
                        ? 'flex flex-col gap-3 rounded-lg border border-line border-s-4 border-s-green-700 bg-white p-4'
                        : 'flex flex-col gap-3 rounded-lg border border-line bg-surface p-4'
                    }
                  >
                    <div className="flex items-start gap-3">
                      <Icon name={TYPE_ICONS[item.type]} size="xl" className="text-green-700" />
                      <div className="flex flex-1 flex-col gap-1">
                        <p className={unread ? 'text-lg font-bold text-ink' : 'text-lg text-ink'}>
                          {notificationMessage(t, item)}
                        </p>
                        {item.expiresAt && showsSubscriptions ? (
                          <Text>{t('expiresOn', { date: formatDay(item.expiresAt, locale) })}</Text>
                        ) : null}
                        <Text>{formatDay(item.createdAt, locale)}</Text>
                      </div>
                      {unread ? (
                        <Badge tone="info" icon="bell">
                          {t('unread')}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {showsSubscriptions ? (
                        <Link
                          href="/dashboard/subscriptions"
                          className="font-bold text-green-700 underline"
                        >
                          {t('viewSubscriptions')}
                        </Link>
                      ) : null}
                      {unread ? <MarkReadButton id={item.id} /> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Container>
    </main>
  );
}
