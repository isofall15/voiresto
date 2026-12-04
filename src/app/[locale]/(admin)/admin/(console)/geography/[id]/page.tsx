import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { CountryView } from '@/features/admin/geography/components/CountryView';
import { getAdminCountry, getAdminUnit, listAdminUnits } from '@/features/admin/geography/queries/get-geography';
import { parseUnitFilters } from '@/features/admin/geography/schemas/geography';
import type { SearchParams } from '@/features/admin/schemas/list-params';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type CountryPageProps = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<SearchParams>;
};

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.geography' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Fiche d'un pays : permission « geography:manage » ; filtres validés, 20 zones par page.
export default async function CountryPage({ params, searchParams }: CountryPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'geography:manage');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const found = await getAdminCountry(context.supabase, id, locale);
  if (!found) notFound();

  const filters = parseUnitFilters(await searchParams);
  const parent = filters.parent ? await getAdminUnit(context.supabase, id, filters.parent) : null;
  // Une zone parente inconnue (ou d'un autre pays) est ignorée.
  const applied = parent ? filters : { ...filters, parent: undefined };
  const result = await listAdminUnits(context.supabase, id, applied);

  return (
    <CountryView
      locale={locale}
      country={found.country}
      levels={found.levels}
      filters={applied}
      result={result}
      parent={parent}
    />
  );
}
