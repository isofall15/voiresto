import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { SearchExperience } from '@/features/search/components/SearchExperience';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// Page STATIQUE (un pré-rendu par langue) : aucune lecture de la base ni des cookies. La position, la liste des pays et les résultats
// sont demandés par le navigateur aux routes publiques en lecture (`/api/search`, `/api/geography/*`), mises en cache par le réseau.
export default async function SearchPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const t = await getTranslations('search');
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
      </Container>
    </main>
  );
}
