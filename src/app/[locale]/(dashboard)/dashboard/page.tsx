import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SignOutButton } from '@/features/auth/components/SignOutButton';
import { DashboardHome } from '@/features/dashboard/components/DashboardHome';
import { loadDashboardProfile } from '@/features/dashboard/queries/load-dashboard-profile';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'dashboard' });
  return { title: t('title') };
}

// Page d'accueil de l'espace restaurateur : privée, rendue à chaque requête. La garde d'authentification est dans la
// requête de la fonctionnalité (loadDashboardProfile), appelée avant tout affichage ; la page assemble l'accueil et le bouton
// de déconnexion de la fonctionnalité d'authentification.
export default async function DashboardPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const profile = await loadDashboardProfile(locale);

  return <DashboardHome name={profile.fullName} signOut={<SignOutButton locale={locale} />} />;
}
