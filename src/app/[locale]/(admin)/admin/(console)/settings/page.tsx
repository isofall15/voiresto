import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SettingForms } from '@/features/admin/settings/components/SettingForms';
import { SettingsView } from '@/features/admin/settings/components/SettingsView';
import { getPlatformSettings, listSettingHistory } from '@/features/admin/settings/queries/get-settings';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.settings' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Paramètres de la plateforme : réservés au superadministrateur (« settings:manage_sensitive »).
export default async function SettingsPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'settings:manage_sensitive');
  const [settings, history] = await Promise.all([
    getPlatformSettings(context.supabase),
    listSettingHistory(context.supabase),
  ]);

  return <SettingsView forms={<SettingForms settings={settings} />} history={history} />;
}
