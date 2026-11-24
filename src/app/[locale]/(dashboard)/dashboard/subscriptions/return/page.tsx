import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PaymentReturnScreen } from '@/features/subscriptions/components/PaymentReturnScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type ReturnPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ ref?: string | string[] }>;
};

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'subscriptions.return' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Page de retour du prestataire de paiement : privée, rendue à chaque requête. Seule la référence du paiement est lue dans
// l'adresse ; l'ÉTAT affiché vient de la base (aucun paramètre « succès » n'est pris en compte).
export default async function PaymentReturnPage({ params, searchParams }: ReturnPageProps) {
  const locale = await requireLocale(params);
  const { ref } = await searchParams;
  return <PaymentReturnScreen locale={locale} reference={typeof ref === 'string' ? ref : ''} />;
}
