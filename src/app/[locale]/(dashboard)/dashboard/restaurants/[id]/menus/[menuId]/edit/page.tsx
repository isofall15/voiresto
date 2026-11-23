import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { MenuFormScreen } from '@/features/menus/components/MenuFormScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type EditMenuPageProps = { params: Promise<{ locale: string; id: string; menuId: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'menus.form' });
  return { title: t('editTitle'), robots: { index: false, follow: false } };
}

// Modification d'un menu : privée, rendue à chaque requête. Un menu inexistant ou d'un autre restaurant répond « introuvable ».
export default async function EditMenuPage({ params }: EditMenuPageProps) {
  const locale = await requireLocale(params);
  const { id, menuId } = await params;
  return <MenuFormScreen locale={locale} restaurantId={id} menuId={menuId} />;
}
