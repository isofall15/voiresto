import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { MenuManagementScreen } from '@/features/menus/components/MenuManagementScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type MenusPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'menus' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Gestion des menus d'un restaurant : privée, rendue à chaque requête. La garde (authentification, puis propriété du restaurant :
// un restaurant inexistant ou d'un autre répond « introuvable ») est dans la lecture de la fonctionnalité.
export default async function MenusPage({ params }: MenusPageProps) {
  const locale = await requireLocale(params);
  const { id } = await params;
  return <MenuManagementScreen locale={locale} restaurantId={id} />;
}
