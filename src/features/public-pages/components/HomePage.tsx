import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/Logo';
import { Container } from '@/components/layout/Container';
import { buttonClasses } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { AdBanner } from '@/features/advertisements/components/AdBanner';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { HomeSearchBar } from './HomeSearchBar';
import { NearbyRestaurants } from './NearbyRestaurants';

type HomePageProps = { locale: Locale };

/**
 * Page d'accueil (STATIQUE, un pré-rendu par langue ; docs/rendering-strategy.md, section 2.1) : le logo, les deux slogans de la marque,
 * le service en trois phrases,
 * l'accès aux restaurants proches (îlot client : bouton « Autour de moi » et liste), la barre de recherche (formulaire HTML), un lien
 * vers la recherche complète et l'accès à l'espace professionnel. L'en-tête (logo, navigation, choix de la langue) est celui du
 * gabarit public.
 *
 * Un SEUL bouton d'accent or par écran : « Espace professionnel ». Le bouton de position est en vert 700. Aucune lecture de cookie,
 * d'en-tête ni de la base : la page est la même pour tous.
 */
export async function HomePage({ locale }: HomePageProps) {
  const t = await getTranslations('home');
  const tp = await getTranslations('publicPages.home');
  const ads = await getTranslations('ads');
  const { search, geolocation, publicPages } = await getMessages();

  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-10">
        <section aria-labelledby="home-title" className="flex flex-col items-start gap-4">
          {/* Le nom est déjà dans le titre : le logo est décoratif ici (le logo de l'en-tête reste le repère de navigation). */}
          <div aria-hidden="true">
            <Logo variant="full" size="xl" />
          </div>
          <Heading level={1} id="home-title">
            {t('title')}
          </Heading>
          {/* Les slogans du logo, écrits en texte (donc traduits et lisibles), jamais dans l'image. */}
          <div className="flex flex-col gap-1 border-s-4 border-gold-500 ps-3">
            <p className="text-lg font-bold text-green-800">{t('slogan')}</p>
            <p className="text-base text-ink">{t('tagline')}</p>
          </div>
          <Text className="text-lg font-bold text-ink">{t('description')}</Text>
          <Text>{tp('intro')}</Text>
        </section>

        {/* Seuls les textes de l'îlot (recherche, position, deux libellés de l'accueil) partent vers le navigateur. */}
        <NextIntlClientProvider
          locale={locale}
          messages={{
            search,
            geolocation,
            publicPages: {
              home: { nearbyTitle: publicPages.home.nearbyTitle, nearbySeeAll: publicPages.home.nearbySeeAll },
            },
          }}
        >
          <NearbyRestaurants />
        </NextIntlClientProvider>

        {/* Sous la liste des restaurants : demandée après l'affichage, absente s'il n'y en a pas. */}
        <AdBanner placement="home_bottom" locale={locale} label={ads('label')} />

        <div className="flex flex-col gap-4">
          <HomeSearchBar locale={locale} />
          <Link
            href="/search"
            className="inline-flex min-h-12 items-center gap-2 self-start rounded-lg text-base font-bold text-green-700 underline"
          >
            <Icon name="location" />
            {tp('advancedSearch')}
          </Link>
        </div>

        <Card as="section" aria-labelledby="home-professional">
          <CardBody>
            <Heading level={2} id="home-professional">
              {tp('professionalTitle')}
            </Heading>
            <Text>{tp('professionalText')}</Text>
            <Link href="/dashboard" prefetch={false} className={buttonClasses({ variant: 'secondary', fullWidth: true })}>
              <Icon name="user" />
              {tp('professionalCta')}
            </Link>
          </CardBody>
        </Card>
      </Container>
    </main>
  );
}
