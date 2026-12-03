import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AdminLink } from '@/features/admin/components/AdminLink';
import { SignOutButton } from '@/features/auth/components/SignOutButton';
import { DashboardHome } from '@/features/dashboard/components/DashboardHome';
import { loadDashboardProfile } from '@/features/dashboard/queries/load-dashboard-profile';
import { RestaurantsSection } from '@/features/restaurants/components/RestaurantsSection';
import { listOwnerRestaurants } from '@/features/restaurants/queries/list-restaurants';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { isAdministrator } from '@/lib/security/guards';
import { requireUserOrRedirect } from '@/lib/security/page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'dashboard' });
  return { title: t('title') };
}

// Page d'accueil de l'espace restaurateur : privée, rendue à chaque requête. La garde d'authentification est dans les lectures
// des fonctionnalités (loadDashboardProfile, listOwnerRestaurants), appelées avant tout affichage ; la page assemble l'accueil,
// les cartes des restaurants et le bouton de déconnexion de la fonctionnalité d'authentification.
export default async function DashboardPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const profile = await loadDashboardProfile(locale);
  const restaurants = await listOwnerRestaurants(locale);
  const { roles } = await requireUserOrRedirect(locale);

  return (
    <DashboardHome
      name={profile.fullName}
      signOut={<SignOutButton locale={locale} />}
      restaurants={<RestaurantsSection restaurants={restaurants} />}
      adminLink={isAdministrator(roles) ? <AdminLink /> : undefined}
    />
  );
}
