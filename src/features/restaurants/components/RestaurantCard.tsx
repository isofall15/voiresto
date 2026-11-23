import { useTranslations } from 'next-intl';
import { AppImage } from '@/components/ui/AppImage';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import type { RestaurantSummary } from '../types/restaurant';
import { RestaurantStatusBadge, SubscriptionBadge } from './StatusBadges';

/**
 * Carte d'un restaurant sur le tableau de bord : photo principale (miniature), nom, badge de statut (icône et couleur) et état
 * de l'abonnement. La carte entière est un lien vers la fiche. Sans photo : un cadre neutre et le pictogramme du restaurant.
 */
export function RestaurantCard({ restaurant }: { restaurant: RestaurantSummary }) {
  const t = useTranslations('manageRestaurants.list');

  return (
    <Card as="article" className="relative flex flex-col" data-restaurant-id={restaurant.id}>
      {restaurant.photo ? (
        <AppImage
          src={restaurant.photo.url}
          alt={restaurant.photo.alt}
          ratio="card"
          rounded="none"
          sizes="400px"
          unoptimized
        />
      ) : (
        <div
          className="flex aspect-4/3 w-full items-center justify-center bg-surface text-green-700"
          role="img"
          aria-label={t('noPhoto')}
        >
          <Icon name="restaurant" size="xl" className="size-16" />
        </div>
      )}
      <CardBody>
        <Heading level={3}>
          {/* Lien étendu à toute la carte (la zone cliquable couvre la carte entière, au toucher comme à la souris). */}
          <Link
            href={`/dashboard/restaurants/${restaurant.id}`}
            className="after:absolute after:inset-0 hover:underline focus-visible:outline-2"
          >
            {restaurant.name}
          </Link>
        </Heading>
        <div className="flex flex-wrap gap-2">
          <RestaurantStatusBadge status={restaurant.status} />
          {restaurant.subscriptionStatus ? (
            <SubscriptionBadge status={restaurant.subscriptionStatus} />
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}
