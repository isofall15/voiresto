import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NotificationsScreen } from '@/features/notifications/components/NotificationsScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'notifications' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Centre de notifications du restaurateur : privée, rendue à chaque requête. La garde d'authentification est dans l'écran de la
// fonctionnalité, appelée avant tout affichage ; la page ne fait qu'assembler l'écran.
export default async function NotificationsPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <NotificationsScreen locale={locale} />;
}
