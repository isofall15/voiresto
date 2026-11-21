import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { listDialCodes } from '@/features/auth/queries/list-dial-codes';
import { ProfileScreen } from '@/features/profile/components/ProfileScreen';
import { loadProfile } from '@/features/profile/queries/load-profile';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'profile' });
  return { title: t('title') };
}

// Page « Mon profil » : privée, rendue à chaque requête. La garde d'authentification est dans la requête de la fonctionnalité
// (loadProfile), appelée avant tout affichage ; le gabarit de l'espace privé la rappelle (une garde par gabarit ET par page).
export default async function ProfilePage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const profile = await loadProfile(locale);
  const dialOptions = await listDialCodes(locale);

  return <ProfileScreen profile={profile} dialOptions={dialOptions} />;
}
