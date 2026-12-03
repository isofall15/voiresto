import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { holds } from '@/features/admin/queries/held-permissions';
import { MenuModeration } from '@/features/admin/restaurants/components/MenuModeration';
import { getRestaurantMenus } from '@/features/admin/restaurants/queries/get-restaurant-menus';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type MenusPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.menus' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Menus d'un restaurant : « menus:read_all » pour consulter, « menus:moderate » pour désactiver.
export default async function RestaurantMenusPage({ params }: MenusPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'menus:read_all');
  const { id } = await params;
  const [data, canModerate] = await Promise.all([
    getRestaurantMenus(context.supabase, id),
    holds(context, 'menus:moderate'),
  ]);
  if (!data) notFound();

  return <MenuModeration restaurantId={id} data={data} canModerate={canModerate} />;
}
