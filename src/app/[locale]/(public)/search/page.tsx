import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { AdBanner } from '@/features/advertisements/components/AdBanner';
import { SearchExperience } from '@/features/search/components/SearchExperience';
import { searchSeo } from '@/features/seo/services/page-seo';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// Seules les langues de la liste blanche existent pour cette page statique : toute autre valeur répond 404 sans rien générer. (Le
// gabarit de langue ne ferme plus ses paramètres depuis la phase 17 : un segment fermé ferme toute la route, y compris les fiches de
// restaurants qui doivent se produire à la demande.)
export const dynamicParams = false;

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  return isSupportedLocale(locale) ? searchSeo(locale) : {};
}

// Page STATIQUE (un pré-rendu par langue) : aucune lecture de la base ni des cookies. La position, la liste des pays et les résultats
// sont demandés par le navigateur aux routes publiques en lecture (`/api/search`, `/api/geography/*`), mises en cache par le réseau.
export default async function SearchPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const t = await getTranslations('search');
  const ads = await getTranslations('ads');
  const { search, geolocation, geography } = await getMessages();

  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
        </div>
        {/* Seuls les textes de la recherche, de la position et des listes en cascade partent vers le navigateur. */}
        <NextIntlClientProvider locale={locale} messages={{ search, geolocation, geography }}>
          <SearchExperience locale={locale} />
        </NextIntlClientProvider>
        {/* Sous les résultats : demandée après l'affichage, absente s'il n'y en a pas. */}
        <AdBanner placement="search_bottom" locale={locale} label={ads('label')} />
      </Container>
    </main>
  );
}
