import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LanguagesView } from '@/features/admin/languages/components/LanguagesView';
import { listLanguages } from '@/features/admin/languages/queries/get-languages';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.languages' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Langues du site : permission « settings:manage ».
export default async function LanguagesPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'settings:manage');
  return <LanguagesView languages={await listLanguages(context.supabase)} />;
}
