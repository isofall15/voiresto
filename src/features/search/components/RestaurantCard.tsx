import { useLocale, useTranslations } from 'next-intl';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { buttonClasses, ButtonLink } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { formatDistance } from '../services/distance';
import { buildWhatsAppLink } from '../services/whatsapp';
import type { SearchResultView } from '../types/search';

type RestaurantCardProps = {
  restaurant: SearchResultView;
  /** Affiche la distance. Faux pour une recherche par zone ou par localisation approximative (jamais de distance inexacte). */
  showDistance?: boolean;
};

/**
 * Carte d'un restaurant de la recherche (utilisée partout où des restaurants sont listés pour le public) : photo principale
 * (ratio 4:3), nom, distance, bouton WhatsApp et bouton « Voir le menu ». Pictogrammes explicites, grands boutons, peu de texte.
 *
 * - WhatsApp : lien `https://wa.me/<numéro international nettoyé>`, ouvert dans un nouvel onglet avec `rel="noopener noreferrer"`.
 *   Si le numéro est inutilisable, le bouton n'est PAS affiché (jamais de lien cassé).
 * - Le restaurant mis en avant porte TOUJOURS le marquage « Sponsorisé », au-dessus de son nom.
 * - Les restaurants inactifs, suspendus, expirés ou archivés n'arrivent jamais ici : la base ne les renvoie pas.
 * - Aucun texte venant d'une donnée n'est interprété : le nom est affiché par React (échappé), l'adresse d'image vient du serveur.
 *
 * Ne confondre avec la carte du tableau de bord du restaurateur (`features/restaurants/components/RestaurantCard`).
 */
export function RestaurantCard({ restaurant, showDistance = true }: RestaurantCardProps) {
  const t = useTranslations('search.card');
  const locale = useLocale() as Locale;
  const whatsappLink = buildWhatsAppLink(restaurant.phoneCountryCode, restaurant.phoneNumber);
  const distance =
    showDistance && restaurant.distanceMeters !== null
      ? formatDistance(restaurant.distanceMeters, locale)
      : null;

  return (
    <Card as="article" className="flex flex-col" data-restaurant-id={restaurant.id}>
      {restaurant.thumbnailUrl ? (
        <AppImage
          src={restaurant.thumbnailUrl}
          alt={t('photoAlt', { name: restaurant.name })}
          ratio="card"
          rounded="none"
          sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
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
      <CardBody className="flex-1">
        {restaurant.sponsored ? (
          <p>
            <Badge tone="sponsored" icon="arrowUp">
              {t('sponsored')}
            </Badge>
          </p>
        ) : null}
        <Heading level={3}>{restaurant.name}</Heading>
        {distance ? (
          <p
            className="flex items-center gap-2 text-base font-bold text-ink"
            aria-label={t('distanceLabel', { distance })}
          >
            <Icon name="location" className="text-green-700" />
            <span>{distance}</span>
          </p>
        ) : null}
        <div className="mt-auto flex flex-col gap-3">
          {whatsappLink ? (
            <ButtonLink
              variant="whatsapp"
              fullWidth
              href={whatsappLink}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('whatsappLabel', { name: restaurant.name })}
            >
              {t('whatsapp')}
            </ButtonLink>
          ) : null}
          <Link
            href={`/restaurants/${restaurant.slug}`}
            className={buttonClasses({ variant: 'outline', fullWidth: true })}
            aria-label={t('menuLabel', { name: restaurant.name })}
          >
            <Icon name="cutlery" />
            {t('menu')}
          </Link>
        </div>
      </CardBody>
    </Card>
  );
}
