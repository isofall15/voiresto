import type { ReactNode } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { localizedName } from '@/features/geography/services/localize';
import { RestaurantStatusBadge } from '@/features/restaurants/components/StatusBadges';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { BackLink } from '../../components/BackLink';
import { Facts } from '../../components/Facts';
import type { AdminRestaurantDetail } from '../types/restaurant';

type RestaurantDetailViewProps = {
  locale: Locale;
  restaurant: AdminRestaurantDetail;
  canReadMenus: boolean;
  /** Commandes de statut, composées par la page selon les permissions. */
  controls?: ReactNode;
};

/** Fiche d'un restaurant : état, informations publiées, photos ; les commandes sont fournies par la page. */
export async function RestaurantDetailView({
  locale,
  restaurant,
  canReadMenus,
  controls,
}: RestaurantDetailViewProps) {
  const t = await getTranslations('admin.restaurant');
  const list = await getTranslations('admin.restaurants');
  const subscriptionNames = await getTranslations('manageRestaurants.subscription');
  const format = await getFormatter();
  const day = (value: string) => format.dateTime(new Date(value), { dateStyle: 'long', timeZone: 'UTC' });
  const { subscription } = restaurant;

  const rows: [string, ReactNode][] = [
    [t('name'), restaurant.name],
    [
      t('status'),
      <span key="status" className="flex flex-wrap gap-2">
        <RestaurantStatusBadge status={restaurant.status} />
        {restaurant.deactivatedByAdmin ? <Badge tone="error">{list('adminHold')}</Badge> : null}
      </span>,
    ],
    [
      t('visibility'),
      <Badge key="visibility" tone="neutral" icon={restaurant.visible ? 'eye' : 'eyeOff'}>
        {restaurant.visible ? list('visible') : list('hidden')}
      </Badge>,
    ],
  ];
  if (restaurant.ownerName) {
    rows.push([
      t('owner'),
      <Link key="owner" href={`/admin/users/${restaurant.ownerId}`} className="font-bold text-green-700 underline">
        {restaurant.ownerName}
      </Link>,
    ]);
  }
  rows.push(
    [t('phone'), <span key="phone" dir="ltr">{restaurant.phone}</span>],
    [t('country'), localizedName('', restaurant.countryNames, locale) || t('none')],
    [t('area'), restaurant.units.length > 0 ? restaurant.units.join(', ') : t('none')],
    [t('neighborhood'), restaurant.neighborhood],
  );
  if (restaurant.manualLocality) rows.push([t('manualLocality'), restaurant.manualLocality]);
  rows.push(
    [
      t('description'),
      restaurant.description ? (
        <span key="description" className="flex flex-col gap-2">
          <span className="whitespace-pre-line">{restaurant.description}</span>
          {restaurant.descriptionHidden ? <Badge tone="error">{t('descriptionHidden')}</Badge> : null}
        </span>
      ) : (
        t('none')
      ),
    ],
    [t('registered'), day(restaurant.createdAt)],
    [t('published'), restaurant.publishedAt ? day(restaurant.publishedAt) : t('none')],
    [
      t('reviewed'),
      restaurant.reviewedAt ? t('reviewedOn', { date: day(restaurant.reviewedAt) }) : t('notReviewed'),
    ],
  );
  if (subscription) {
    rows.push([
      t('subscription'),
      <span key="subscription" className="flex flex-col gap-1">
        <span>{subscriptionNames(subscription.status)}</span>
        {subscription.expiresAt ? <span>{t('expiresOn', { date: day(subscription.expiresAt) })}</span> : null}
        <Link href={`/admin/subscriptions/${subscription.id}`} className="font-bold text-green-700 underline">
          {t('seeSubscription')}
        </Link>
      </span>,
    ]);
  }

  return (
    <main className="py-8">
      <Container className="flex max-w-2xl flex-col gap-6">
        <BackLink href="/admin/restaurants">{t('back')}</BackLink>
        <Heading level={1}>{t('title')}</Heading>
        <Facts rows={rows} />

        <div className="flex flex-col gap-3">
          {restaurant.visible ? (
            <Link href={`/restaurants/${restaurant.slug}`} className={buttonClasses({ variant: 'outline', fullWidth: true })}>
              <Icon name="eye" />
              {t('publicPage')}
            </Link>
          ) : null}
          {canReadMenus ? (
            <Link
              href={`/admin/restaurants/${restaurant.id}/menus`}
              className={buttonClasses({ variant: 'outline', fullWidth: true })}
            >
              <Icon name="menu" />
              {t('menus')}
            </Link>
          ) : null}
        </div>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('photos')}</Heading>
          {restaurant.photos.length === 0 ? <Text>{t('noPhotos')}</Text> : null}
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {restaurant.photos.map((photo) => (
              <li key={photo.id} className="flex flex-col gap-2">
                <AppImage src={photo.url} alt={photo.alt} ratio="card" sizes="33vw" unoptimized />
                {photo.hidden ? <Badge tone="error">{t('photoHidden')}</Badge> : null}
              </li>
            ))}
          </ul>
        </section>

        {controls ? (
          <section className="flex flex-col gap-3">
            <Heading level={2}>{t('actions')}</Heading>
            {controls}
          </section>
        ) : null}
      </Container>
    </main>
  );
}
