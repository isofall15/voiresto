import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { loadMenuForEdit, loadRestaurantMenus } from '../queries/load-menus';
import { MAX_MENUS_PER_CATEGORY, MEAL_SERVICES } from '../types/menu';
import { MenuForm } from './MenuForm';

type MenuFormScreenProps = {
  locale: Locale;
  restaurantId: string;
  /** Modification : le menu à modifier. Création : le service demandé dans l'adresse (« ?category=lunch »), ou le premier non complet. */
  menuId?: string;
  requestedKind?: string | undefined;
};

/** Page « Nouveau menu » ou « Modifier le menu » : le formulaire, rempli avec le menu en modification. */
export async function MenuFormScreen({ locale, restaurantId, menuId, requestedKind }: MenuFormScreenProps) {
  const t = await getTranslations('menus');
  const edited = menuId === undefined ? null : await loadMenuForEdit(locale, restaurantId, menuId);
  const { restaurant, categories } = edited ?? (await loadRestaurantMenus(locale, restaurantId));

  const options = categories.map((category) => ({ id: category.id, kind: category.kind, count: category.menus.length }));
  const requested = (MEAL_SERVICES as readonly string[]).includes(requestedKind ?? '')
    ? categories.find((category) => category.kind === requestedKind)
    : undefined;
  const firstOpen = categories.find((category) => category.menus.length < MAX_MENUS_PER_CATEGORY);
  const defaultCategory = (requested && requested.menus.length < MAX_MENUS_PER_CATEGORY ? requested : firstOpen) ?? categories[0];

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
          <Heading level={1}>{menuId === undefined ? t('form.newTitle') : t('form.editTitle')}</Heading>
          {restaurant.canEdit && defaultCategory ? (
            <MenuForm
              restaurantId={restaurant.id}
              categories={options}
              mode={
                edited
                  ? { kind: 'edit', menu: edited.menu }
                  : { kind: 'create', categoryId: defaultCategory.id }
              }
            />
          ) : (
            <Alert tone="warning">{t('locked')}</Alert>
          )}
          <Link
            href={`/dashboard/restaurants/${restaurant.id}/menus`}
            className="text-center font-bold text-green-700 underline"
          >
            {t('form.cancel')}
          </Link>
        </div>
      </Container>
    </main>
  );
}
