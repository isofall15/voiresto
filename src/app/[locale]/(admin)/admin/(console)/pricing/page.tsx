import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PricingView } from '@/features/admin/pricing/components/PricingView';
import { listPricing } from '@/features/admin/pricing/queries/list-pricing';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.pricing' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Tarifs et moyens de paiement : permission dédiée « pricing:manage » (réservée au superadministrateur).
export default async function PricingPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'pricing:manage');
  const overview = await listPricing(context.supabase, locale);

  return <PricingView overview={overview} now={new Date()} />;
}
