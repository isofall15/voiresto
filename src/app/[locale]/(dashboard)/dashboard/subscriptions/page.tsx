import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SubscriptionsScreen } from '@/features/subscriptions/components/SubscriptionsScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'subscriptions' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Abonnements et paiements du restaurateur : privée, rendue à chaque requête. La garde d'authentification est dans les lectures de
// la fonctionnalité (cartes, historique), appelées avant tout affichage ; la page ne fait qu'assembler l'écran.
export default async function SubscriptionsPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <SubscriptionsScreen locale={locale} />;
}
