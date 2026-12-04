import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { RichDescription } from '@/components/ui/RichDescription';
import { Text } from '@/components/ui/Text';
import { MenuSection } from '@/features/menus/components/MenuSection';
import { contentLanguage, type Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { locationText } from '../services/location-text';
import { RESTAURANT_PAGE_MENU_PREVIEW, type PublicRestaurantSnapshot } from '../types/public-pages';
import { ContactButtons } from './ContactButtons';
import { OpenNow } from './OpenNow';
import { RestaurantGallery } from './RestaurantGallery';
import { ServiceHours } from './ServiceHours';

type RestaurantPageProps = { restaurant: PublicRestaurantSnapshot; locale: Locale };

/**
 * Page publique d'un restaurant (statique, régénérée à la demande : docs/rendering-strategy.md). Ordre pensé pour le téléphone :
 * nom, localisation en texte (aucune carte), état « ouvert maintenant » (îlot client), boutons de contact, photos, horaires des
 * quatre services, aperçu des menus par service (les quatre premiers plats, la page des menus montre tout), présentation.
 *
 * Aucune donnée privée : le cliché ne contient que les colonnes des vues publiques. Tous les textes saisis par le restaurateur
 * (nom, plats, description) sont affichés par React, qui les échappe ; la description passe en plus par `RichDescription`.
 */
export async function RestaurantPage({ restaurant, locale }: RestaurantPageProps) {
  const t = await getTranslations('publicPages.restaurant');
  const place = locationText(restaurant, locale);
  const menusWithDishes = restaurant.services.filter((service) => service.menus.length > 0);

  return (
    <main className="flex-1 py-6">
      <Container className="flex flex-col gap-8">
        <Link
          href="/search"
          className="inline-flex min-h-12 items-center gap-2 self-start rounded-lg text-base font-bold text-green-700 underline"
        >
          <Icon name="arrowBack" />
          {t('backToSearch')}
        </Link>

        <header className="flex flex-col gap-3">
          <Heading level={1}>{restaurant.name}</Heading>
          {place ? (
            <p className="flex items-start gap-2 text-base text-ink">
              <Icon name="location" className="mt-0.5 shrink-0 text-green-700" />
              <span>{place}</span>
            </p>
          ) : null}
          <OpenNow locale={locale} timezone={restaurant.timezone} services={restaurant.services} />
        </header>

        <ContactButtons
          name={restaurant.name}
          phoneCountryCode={restaurant.phoneCountryCode}
          phoneNumber={restaurant.phoneNumber}
        />

        <RestaurantGallery name={restaurant.name} photos={restaurant.photos} />

        <ServiceHours services={restaurant.services} />

        {menusWithDishes.length > 0 ? (
          <div className="flex flex-col gap-8" data-testid="menu-preview">
            {menusWithDishes.map((service) => (
              <MenuSection
                key={service.id}
                contentLocale={restaurant.primaryLocale}
                category={{ kind: service.kind, startTime: service.startTime, endTime: service.endTime }}
                menus={service.menus.slice(0, RESTAURANT_PAGE_MENU_PREVIEW).map((dish) => ({
                  id: dish.id,
                  name: dish.name,
                  description: dish.description,
                  photo: dish.photoUrl ? { url: dish.photoUrl, alt: dish.name } : null,
                }))}
              />
            ))}
            <Link
              href={`/restaurants/${restaurant.slug}/menus`}
              className={buttonClasses({ variant: 'primary', fullWidth: true })}
              aria-label={t('menus.seeAllLabel', { name: restaurant.name })}
            >
              <Icon name="cutlery" />
              {t('menus.seeAll')}
            </Link>
          </div>
        ) : (
          <section aria-labelledby="restaurant-menus" className="flex flex-col gap-3">
            <Heading level={2} id="restaurant-menus">
              {t('menus.title')}
            </Heading>
            <Text tone="muted">{t('menus.empty')}</Text>
          </section>
        )}

        {restaurant.description ? (
          <section aria-labelledby="restaurant-about" className="flex flex-col gap-3">
            <Heading level={2} id="restaurant-about">
              {t('about.title')}
            </Heading>
            <div {...contentLanguage(restaurant.primaryLocale)}>
              <RichDescription text={restaurant.description} />
            </div>
          </section>
        ) : null}
      </Container>
    </main>
  );
}
