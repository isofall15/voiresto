import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { MenuFormScreen } from '@/features/menus/components/MenuFormScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type NewMenuPageProps = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ category?: string }>;
};

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'menus.form' });
  return { title: t('newTitle'), robots: { index: false, follow: false } };
}

// Nouveau menu : privée, rendue à chaque requête, même garde que la liste des menus. Le service demandé (« ?category=lunch ») n'est
// qu'une préférence d'affichage : le serveur revalide la catégorie et la limite de quinze menus à l'enregistrement.
export default async function NewMenuPage({ params, searchParams }: NewMenuPageProps) {
  const locale = await requireLocale(params);
  const { id } = await params;
  const { category } = await searchParams;
  return <MenuFormScreen locale={locale} restaurantId={id} requestedKind={category} />;
}
