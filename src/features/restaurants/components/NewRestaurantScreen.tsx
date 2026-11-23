import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { listDialCodes } from '@/features/auth/queries/list-dial-codes';
import { listGeoCountries } from '@/features/geography/queries/geography-reads';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { loadRestaurantDraft } from '../queries/load-draft';
import { RestaurantWizard } from './RestaurantWizard';

/**
 * Page « Nouveau restaurant » : l'assistant en quatre étapes. Les pays et les indicatifs sont lus par le serveur (lectures
 * publiques mises en cache), le brouillon éventuel du restaurateur est repris (lu sous la RLS, revalidé).
 */
export async function NewRestaurantScreen({ locale }: { locale: Locale }) {
  const t = await getTranslations('manageRestaurants.wizard');
  const [countries, dialOptions, draft] = await Promise.all([
    listGeoCountries(locale),
    listDialCodes(locale),
    loadRestaurantDraft(locale),
  ]);

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          <RestaurantWizard
            locale={locale}
            countries={countries}
            dialOptions={dialOptions}
            mode={{ kind: 'create', draft }}
          />
          <Link href="/dashboard" className="text-center font-bold text-green-700 underline">
            {t('cancel')}
          </Link>
        </div>
      </Container>
    </main>
  );
}
