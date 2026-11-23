import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { EditRestaurantScreen } from '@/features/restaurants/components/EditRestaurantScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type EditRestaurantPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'manageRestaurants.wizard' });
  return { title: t('editTitle'), robots: { index: false, follow: false } };
}

// Modification d'un restaurant : privée, rendue à chaque requête, même garde que la fiche.
export default async function EditRestaurantPage({ params }: EditRestaurantPageProps) {
  const locale = await requireLocale(params);
  const { id } = await params;
  return <EditRestaurantScreen locale={locale} restaurantId={id} />;
}
