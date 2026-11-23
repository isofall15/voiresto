import { useTranslations } from 'next-intl';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import type { RestaurantSummary } from '../types/restaurant';
import { RestaurantCard } from './RestaurantCard';

/** Bouton d'ajout, bien visible : grand, vert, avec le pictogramme « plus ». */
function AddRestaurantButton({ fullWidth = false }: { fullWidth?: boolean }) {
  const t = useTranslations('manageRestaurants.list');
  return (
    <Link
      href="/dashboard/restaurants/new"
      className={buttonClasses({ variant: 'primary', fullWidth })}
      data-testid="add-restaurant"
    >
      <Icon name="plus" />
      {t('add')}
    </Link>
  );
}

/** État vide illustré : un grand pictogramme dans un cercle, une phrase courte et le bouton d'ajout. */
function EmptyRestaurants() {
  const t = useTranslations('manageRestaurants.list');
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-line bg-white p-8 text-center">
      <span
        aria-hidden="true"
        className="flex size-28 items-center justify-center rounded-full bg-green-50 text-green-700"
      >
        <Icon name="restaurant" size="xl" className="size-16" />
      </span>
      <Heading level={3}>{t('emptyTitle')}</Heading>
      <Text tone="muted">{t('emptyText')}</Text>
      <AddRestaurantButton />
    </div>
  );
}

/**
 * Restaurants du restaurateur sur le tableau de bord : cartes (photo, nom, statut, abonnement), bouton d'ajout bien visible et
 * état vide illustré. Aucune limite de nombre : chaque restaurant a sa fiche et son abonnement.
 */
export function RestaurantsSection({ restaurants }: { restaurants: readonly RestaurantSummary[] }) {
  const t = useTranslations('manageRestaurants.list');

  return (
    <section aria-labelledby="restaurants-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Heading level={2} id="restaurants-title">
          {t('title')}
        </Heading>
        {restaurants.length > 0 ? <AddRestaurantButton /> : null}
      </div>
      {restaurants.length === 0 ? (
        <EmptyRestaurants />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((restaurant) => (
            <li key={restaurant.id} className="flex">
              <RestaurantCard restaurant={restaurant} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
