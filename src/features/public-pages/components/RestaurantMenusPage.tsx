import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Badge } from '@/components/ui/Badge';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { CATEGORY_ICONS } from '@/features/menus/components/category-icons';
import { MenuSection } from '@/features/menus/components/MenuSection';
import { endsNextDay } from '@/features/menus/services/times';
import { MEAL_SERVICES } from '@/features/menus/types/menu';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import type { PublicRestaurantSnapshot, PublicService } from '../types/public-pages';
import { ContactButtons } from './ContactButtons';
import { OpenNow } from './OpenNow';

type RestaurantMenusPageProps = { restaurant: PublicRestaurantSnapshot; locale: Locale };

/**
 * Page publique des menus d'un restaurant : les QUATRE services dans l'ordre de la journée, chacun avec ses horaires et tous ses
 * plats (composant `MenuSection` du prompt 15). Un service sans plat ou non proposé reste visible avec une courte explication : le
 * visiteur voit toujours les quatre catégories. Même régime de rendu que la page du restaurant (ISR, régénérée à la demande).
 */
export async function RestaurantMenusPage({ restaurant, locale }: RestaurantMenusPageProps) {
  const t = await getTranslations('publicPages.restaurant');
  const tMenus = await getTranslations('menus');

  return (
    <main className="flex-1 py-6">
      <Container className="flex flex-col gap-8">
        <Link
          href={`/restaurants/${restaurant.slug}`}
          className="inline-flex min-h-12 items-center gap-2 self-start rounded-lg text-base font-bold text-green-700 underline"
        >
          <Icon name="arrowBack" />
          {t('menusPage.backToRestaurant', { name: restaurant.name })}
        </Link>

        <header className="flex flex-col gap-3">
          <Heading level={1}>{t('menusPage.title', { name: restaurant.name })}</Heading>
          <OpenNow locale={locale} timezone={restaurant.timezone} services={restaurant.services} />
        </header>

        {MEAL_SERVICES.map((kind) => {
          const service = restaurant.services.find((item) => item.kind === kind);
          if (service && service.menus.length > 0) {
            return (
              <MenuSection
                key={kind}
                category={{ kind, startTime: service.startTime, endTime: service.endTime }}
                menus={service.menus.map((dish) => ({
                  id: dish.id,
                  name: dish.name,
                  description: dish.description,
                  photo: dish.photoUrl ? { url: dish.photoUrl, alt: dish.name } : null,
                }))}
              />
            );
          }
          return (
            <EmptyService
              key={kind}
              kind={kind}
              service={service}
              title={tMenus(`categories.${kind}`)}
              message={service ? t('menusPage.noDish') : t('menusPage.notOffered')}
              hours={
                service && service.startTime !== null && service.endTime !== null
                  ? {
                      text: tMenus('section.hours', { start: service.startTime, end: service.endTime }),
                      label: tMenus('section.hoursLabel', { start: service.startTime, end: service.endTime }),
                      nextDay: endsNextDay(service.startTime, service.endTime) ? tMenus('section.nextDay') : null,
                    }
                  : null
              }
            />
          );
        })}

        <section aria-labelledby="menus-contact" className="flex flex-col gap-3">
          <Heading level={2} id="menus-contact">
            {t('contact.title')}
          </Heading>
          <ContactButtons
            name={restaurant.name}
            phoneCountryCode={restaurant.phoneCountryCode}
            phoneNumber={restaurant.phoneNumber}
          />
        </section>
      </Container>
    </main>
  );
}

type EmptyServiceProps = {
  kind: (typeof MEAL_SERVICES)[number];
  service: PublicService | undefined;
  title: string;
  message: string;
  hours: { text: string; label: string; nextDay: string | null } | null;
};

/** Service sans plat (ou non proposé) : même en-tête que `MenuSection` (pictogramme, nom, horaires), puis une phrase courte. */
function EmptyService({ kind, title, message, hours }: EmptyServiceProps) {
  const titleId = `menu-section-${kind}`;
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3" data-category={kind}>
      <div className="flex flex-wrap items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700"
        >
          <Icon name={CATEGORY_ICONS[kind]} size="xl" />
        </span>
        <div className="flex flex-col gap-1">
          <Heading level={2} id={titleId}>
            {title}
          </Heading>
          {hours ? (
            <p className="flex flex-wrap items-center gap-2 text-base font-bold text-ink">
              <Icon name="clock" className="text-green-700" />
              <span className="sr-only">{hours.label}</span>
              <span aria-hidden="true" dir="ltr">
                {hours.text}
              </span>
              {hours.nextDay ? (
                <Badge tone="info" icon="sunrise">
                  {hours.nextDay}
                </Badge>
              ) : null}
            </p>
          ) : null}
        </div>
      </div>
      <Text tone="muted">{message}</Text>
    </section>
  );
}
