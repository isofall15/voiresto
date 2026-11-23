import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { loadRestaurantMenus } from '../queries/load-menus';
import { CategoryBlock } from './CategoryBlock';

/**
 * Écran de gestion des menus d'un restaurant : quatre blocs, un par service (pictogramme, horaires, interrupteur, compteur, liste
 * des menus). Un restaurant suspendu ou archivé n'est plus modifiable (la base le refuse aussi) : un message l'explique et les
 * commandes disparaissent.
 */
export async function MenuManagementScreen({ locale, restaurantId }: { locale: Locale; restaurantId: string }) {
  const t = await getTranslations('menus');
  const { restaurant, categories } = await loadRestaurantMenus(locale, restaurantId);

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <Link href={`/dashboard/restaurants/${restaurant.id}`} className="font-bold text-green-700 underline">
            {t('back')}
          </Link>
          <div className="flex flex-col gap-2">
            <Heading level={1}>{t('title')}</Heading>
            <Text className="font-bold">{restaurant.name}</Text>
            <Text tone="muted">{t('intro')}</Text>
          </div>
          {restaurant.canEdit ? null : <Alert tone="warning">{t('locked')}</Alert>}
          {categories.map((category) => (
            <CategoryBlock key={category.id} restaurantId={restaurant.id} category={category} canEdit={restaurant.canEdit} />
          ))}
        </div>
      </Container>
    </main>
  );
}
