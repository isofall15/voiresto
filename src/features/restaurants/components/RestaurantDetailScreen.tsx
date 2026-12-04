import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { PhotoManager } from '@/features/restaurant-photos/components/PhotoManager';
import { contentLanguage, type Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { getPublicSettings } from '@/lib/platform/public-settings';
import { loadOwnerRestaurant } from '../queries/load-restaurant';
import { canArchiveRestaurant, canEditRestaurant } from '../services/status';
import { ArchiveRestaurant } from './ArchiveRestaurant';
import { RestaurantStatusBadge, SubscriptionBadge } from './StatusBadges';

/**
 * Fiche d'un restaurant pour son propriétaire : nom, statut (badge avec pictogramme), abonnement, contact, photos et archivage.
 * Un restaurant en attente de paiement n'est pas visible du public : la fiche le dit. Les commandes (modifier, photos,
 * archiver) n'apparaissent que si le statut les permet ; la base et les actions du serveur les refusent de toute façon.
 */
export async function RestaurantDetailScreen({
  locale,
  restaurantId,
}: {
  locale: Locale;
  restaurantId: string;
}) {
  const t = await getTranslations('manageRestaurants');
  const tm = await getTranslations('menus');
  const { restaurant, photos } = await loadOwnerRestaurant(locale, restaurantId);
  const canEdit = canEditRestaurant(restaurant.status);
  const { maxPhotos } = await getPublicSettings();
  const phone = `+${restaurant.phoneCountryCode} ${restaurant.phoneNumber}`;

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <Link href="/dashboard" className="font-bold text-green-700 underline">
            {t('detail.back')}
          </Link>

          <div className="flex flex-col gap-3">
            <Heading level={1}>{restaurant.name}</Heading>
            <div className="flex flex-wrap gap-2">
              <RestaurantStatusBadge status={restaurant.status} />
              {restaurant.subscriptionStatus ? (
                <SubscriptionBadge status={restaurant.subscriptionStatus} />
              ) : null}
            </div>
          </div>

          {restaurant.status === 'pending_payment' ? (
            <>
              <Alert tone="warning">{t('detail.paymentHint')}</Alert>
              <Link
                href="/dashboard/subscriptions"
                className={buttonClasses({ variant: 'primary', fullWidth: true })}
              >
                <Icon name="creditCard" />
                {t('detail.payLink')}
              </Link>
            </>
          ) : null}
          {restaurant.status === 'suspended' ? (
            <Alert tone="error">{t('detail.suspendedHint')}</Alert>
          ) : null}
          {restaurant.adminHold ? <Alert tone="error">{t('adminHold')}</Alert> : null}
          {restaurant.status === 'archived' ? (
            <Alert tone="info">{t('detail.archivedHint')}</Alert>
          ) : null}

          <section
            aria-label={t('detail.contact')}
            className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4"
          >
            <p className="flex items-center gap-2 text-base text-ink">
              <Icon name="whatsapp" className="text-green-700" />
              <span dir="ltr">{phone}</span>
            </p>
            <p className="flex items-center gap-2 text-base text-ink">
              <Icon name="location" className="text-green-700" />
              {restaurant.neighborhood}
            </p>
            {restaurant.description ? (
              <div {...contentLanguage(restaurant.primaryLocale)}>
                <Text className="whitespace-pre-line">{restaurant.description}</Text>
              </div>
            ) : null}
          </section>

          {canEdit ? (
            <Link
              href={`/dashboard/restaurants/${restaurant.id}/edit`}
              className={buttonClasses({ variant: 'outline', fullWidth: true })}
            >
              <Icon name="settings" />
              {t('detail.edit')}
            </Link>
          ) : null}

          <Link
            href={`/dashboard/restaurants/${restaurant.id}/menus`}
            className={buttonClasses({ variant: 'primary', fullWidth: true })}
          >
            <Icon name="cutlery" />
            {tm('open')}
          </Link>

          <PhotoManager restaurantId={restaurant.id} photos={photos} canEdit={canEdit} max={maxPhotos} />

          {canArchiveRestaurant(restaurant.status) ? (
            <div className="flex flex-col gap-2 border-t border-line pt-6">
              <ArchiveRestaurant restaurantId={restaurant.id} />
            </div>
          ) : null}
        </div>
      </Container>
    </main>
  );
}
