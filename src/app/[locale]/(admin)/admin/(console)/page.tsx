import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AdminOverview } from '@/features/admin/components/AdminOverview';
import { openSections } from '@/features/admin/queries/held-permissions';
import { SignOutButton } from '@/features/auth/components/SignOutButton';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Accueil de l'administration : aucune donnée, seulement les rubriques ouvertes au compte (aucune permission précise ici).
export default async function AdminPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale);
  const sections = await openSections(context);

  return <AdminOverview sections={sections} signOut={<SignOutButton locale={locale} />} />;
}
