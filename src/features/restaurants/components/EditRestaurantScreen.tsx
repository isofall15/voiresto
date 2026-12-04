import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';
import { listDialCodes } from '@/features/auth/queries/list-dial-codes';
import { listGeoCountries } from '@/features/geography/queries/geography-reads';
import { splitPhone } from '@/features/profile/services/split-phone';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { loadOwnerRestaurant } from '../queries/load-restaurant';
import { canEditRestaurant } from '../services/status';
import type { RestaurantFormValues } from '../types/restaurant';
import { RestaurantWizard } from './RestaurantWizard';

/**
 * Page « Modifier le restaurant » : le même assistant, rempli avec la fiche. Un restaurant suspendu par la modération ou archivé
 * n'est plus modifiable par son propriétaire (la base le refuse aussi) : un message l'explique à la place du formulaire.
 */
export async function EditRestaurantScreen({
  locale,
  restaurantId,
}: {
  locale: Locale;
  restaurantId: string;
}) {
  const t = await getTranslations('manageRestaurants');
  const [{ restaurant }, countries, dialOptions] = await Promise.all([
    loadOwnerRestaurant(locale, restaurantId),
    listGeoCountries(locale),
    listDialCodes(locale),
  ]);

  const initial: RestaurantFormValues = {
    name: restaurant.name,
    description: restaurant.description ?? '',
    primaryLocale: restaurant.primaryLocale,
    phoneCountry: splitPhone(`+${restaurant.phoneCountryCode}${restaurant.phoneNumber}`, dialOptions).iso2,
    phoneNumber: restaurant.phoneNumber,
    countryId: restaurant.countryId,
    unitIds: restaurant.unitIds,
    manualLocality: restaurant.manualLocality ?? '',
    neighborhood: restaurant.neighborhood,
    latitude: String(restaurant.latitude),
    longitude: String(restaurant.longitude),
  };

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
          <Heading level={1}>{t('wizard.editTitle')}</Heading>
          {canEditRestaurant(restaurant.status) ? (
            <RestaurantWizard
              locale={locale}
              countries={countries}
              dialOptions={dialOptions}
              mode={{ kind: 'edit', restaurantId: restaurant.id, initial }}
            />
          ) : (
            <Alert tone="warning">{t('detail.editLocked')}</Alert>
          )}
          <Link
            href={`/dashboard/restaurants/${restaurant.id}`}
            className="text-center font-bold text-green-700 underline"
          >
            {t('wizard.cancel')}
          </Link>
        </div>
      </Container>
    </main>
  );
}
