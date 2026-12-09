import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { GeoLocationDemo } from '@/features/geography/components/GeoLocationDemo';
import { listGeoCountries } from '@/features/geography/queries/geography-reads';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { serverEnv } from '@/lib/env/server';
import { requireUserOrRedirect } from '@/lib/security/page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'geography.demo' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Page de CONTRÔLE de la géographie (prompt 13) : elle n'existe qu'en environnement LOCAL (tests de parcours, recette). Partout
// ailleurs (préproduction, production) elle répond « introuvable ». Elle est privée (espace du restaurateur) : comme toute
// page privée, elle appelle sa garde en plus de celle du gabarit (prompt 28) ; la validation côté serveur exige elle aussi un
// compte connecté. Tous les pays y sont proposés, ouverts ou non : l'activation d'un pays suit la relecture de ses données.
export default async function GeographyCheckPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  if (serverEnv.APP_ENV !== 'local') notFound();
  await requireUserOrRedirect(locale);

  const countries = await listGeoCountries(locale, { includeInactive: true });
  return <GeoLocationDemo locale={locale} countries={countries} />;
}
