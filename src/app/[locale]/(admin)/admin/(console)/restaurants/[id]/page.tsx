import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { holds } from '@/features/admin/queries/held-permissions';
import { RestaurantDetailView } from '@/features/admin/restaurants/components/RestaurantDetailView';
import { RestaurantStatusControls } from '@/features/admin/restaurants/components/RestaurantStatusControls';
import { getRestaurantDetail } from '@/features/admin/restaurants/queries/get-restaurant';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type RestaurantPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.restaurant' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Fiche d'un restaurant : « restaurants:read_all » ; chaque commande n'apparaît qu'avec SA permission (et son action la revérifie).
export default async function RestaurantPage({ params }: RestaurantPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'restaurants:read_all');
  const { id } = await params;
  const [canActivate, canSuspend, canDeactivate, canReadUsers, canReadMenus] = await Promise.all([
    holds(context, 'restaurants:activate'),
    holds(context, 'restaurants:suspend'),
    holds(context, 'restaurants:deactivate'),
    holds(context, 'users:read'),
    holds(context, 'menus:read_all'),
  ]);

  const restaurant = await getRestaurantDetail(context.supabase, id, { withOwner: canReadUsers });
  if (!restaurant) notFound();

  return (
    <RestaurantDetailView
      locale={locale}
      restaurant={restaurant}
      canReadMenus={canReadMenus}
      controls={
        canActivate || canSuspend || canDeactivate ? (
          <RestaurantStatusControls
            restaurantId={restaurant.id}
            status={restaurant.status}
            canActivate={canActivate}
            canSuspend={canSuspend}
            canDeactivate={canDeactivate}
          />
        ) : undefined
      }
    />
  );
}
