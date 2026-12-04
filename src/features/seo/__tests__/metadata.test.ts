import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { restaurantSnapshot } from '@/features/public-pages/__tests__/snapshot';
import { locales, type Locale } from '@/i18n/config';
import ar from '@/messages/ar.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import pt from '@/messages/pt.json';

vi.mock('server-only', () => ({}));

const MESSAGES: Record<Locale, typeof fr> = { fr, en, es, pt, ar } as Record<Locale, typeof fr>;
let enabled: Locale[] = [...locales];

vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
    createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as 'seo' }),
}));
vi.mock('@/lib/env/client', () => ({ clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.voiresto.com/' } }));
vi.mock('@/lib/platform/public-settings', () => ({ getEnabledLocales: async () => enabled }));

const { homeSeo, menusSeo, restaurantSeo, searchSeo } = await import('../services/page-seo');
const { pageMetadata } = await import('../services/metadata');
const { restaurantImageUrl, sharePhoto } = await import('../services/restaurant-images');
const { languageAlternates, localizedUrl, siteOrigin } = await import('../services/urls');

const ORIGIN = 'https://www.voiresto.com';
const PATH = '/restaurants/chez-awa-k3j9x2' as const;

const page = (locale: Locale, offered: readonly Locale[] = locales) =>
  pageMetadata({
    origin: ORIGIN,
    locale,
    locales: offered,
    path: PATH,
    title: `Titre ${locale}`,
    description: `Description ${locale}`,
    image: { url: `${ORIGIN}/opengraph-image.jpg`, alt: 'Texte' },
  });

describe('adresses du référencement', () => {
  it('l’origine est celle du site officiel, sans chemin ni barre finale', () => {
    expect(siteOrigin('https://www.voiresto.com/')).toBe(ORIGIN);
    expect(siteOrigin('https://www.voiresto.com/fr?x=1')).toBe(ORIGIN);
    expect(localizedUrl(ORIGIN, 'ar', '')).toBe(`${ORIGIN}/ar`);
    expect(localizedUrl(ORIGIN, 'pt', '/search')).toBe(`${ORIGIN}/pt/search`);
  });

  it('liste chaque langue proposée et « x-default » vers le français', () => {
    expect(languageAlternates(ORIGIN, locales, '/search')).toEqual({
      fr: `${ORIGIN}/fr/search`,
      en: `${ORIGIN}/en/search`,
      es: `${ORIGIN}/es/search`,
      pt: `${ORIGIN}/pt/search`,
      ar: `${ORIGIN}/ar/search`,
      'x-default': `${ORIGIN}/fr/search`,
    });
  });
});

describe('pageMetadata', () => {
  it('donne l’adresse canonique de la langue et autorise l’indexation', () => {
    for (const locale of locales) {
      const metadata = page(locale);
      expect(metadata.alternates?.canonical).toBe(`${ORIGIN}/${locale}${PATH}`);
      expect(metadata.robots).toEqual({ index: true, follow: true });
      expect(metadata.title).toBe(`Titre ${locale}`);
      expect(metadata.description).toBe(`Description ${locale}`);
    }
  });

  it('les liens entre langues sont réciproques : chaque version annonce la même liste, elle comprise', () => {
    const versions = locales.map((locale) => ({ locale, alternates: page(locale).alternates! }));
    for (const from of versions) {
      for (const to of versions) {
        const languages = from.alternates.languages as Record<string, string>;
        expect(languages[to.locale]).toBe(to.alternates.canonical);
        expect(to.alternates.languages).toEqual(from.alternates.languages);
      }
    }
  });

  it('une langue désactivée par l’administration n’a ni lien ni version d’aperçu', () => {
    const metadata = page('fr', ['fr', 'en']);
    expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual(['fr', 'en', 'x-default']);
    expect(metadata.openGraph).toMatchObject({ locale: 'fr_FR', alternateLocale: ['en_US'] });
  });

  it('remplit l’aperçu de partage (Open Graph) et la carte Twitter avec une image décrite et dimensionnée', () => {
    const metadata = page('ar');
    expect(metadata.openGraph).toMatchObject({
      type: 'website',
      siteName: 'Voiresto',
      url: `${ORIGIN}/ar${PATH}`,
      title: 'Titre ar',
      description: 'Description ar',
      locale: 'ar_AR',
      alternateLocale: ['fr_FR', 'en_US', 'es_ES', 'pt_PT'],
      images: [{ url: `${ORIGIN}/opengraph-image.jpg`, alt: 'Texte', type: 'image/jpeg', width: 1200, height: 630 }],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'Titre ar',
      images: [{ url: `${ORIGIN}/opengraph-image.jpg`, alt: 'Texte' }],
    });
  });
});

describe('image d’aperçu d’un restaurant', () => {
  const restaurant = restaurantSnapshot();

  it('prend la photo principale, sinon la première utilisable', () => {
    expect(sharePhoto(restaurant)?.position).toBe(0);
    const [first, second, third] = restaurant.photos;
    const patched = restaurantSnapshot({ photos: [{ ...first!, fullUrl: null }, { ...second!, isPrimary: false }, third!] });
    expect(sharePhoto(patched)?.id).toBe(second!.id);
  });

  it('donne une adresse stable (sans signature qui expire), une seule pour toutes les langues', () => {
    expect(restaurantImageUrl(ORIGIN, restaurant)).toBe(`${ORIGIN}/fr/restaurants/chez-awa-k3j9x2/share-image?v=55000000`);
  });

  it('sans photo, c’est l’image par défaut du site', () => {
    expect(restaurantImageUrl(ORIGIN, restaurantSnapshot({ photos: [] }))).toBe(`${ORIGIN}/opengraph-image.jpg`);
  });
});

describe('métadonnées des quatre pages publiques', () => {
  const restaurant = restaurantSnapshot();

  it.each([...locales])('titres et descriptions traduits, uniques d’une page à l’autre (%s)', async (locale) => {
    enabled = [...locales];
    const pages = [
      await homeSeo(locale),
      await searchSeo(locale),
      await restaurantSeo(locale, restaurant),
      await menusSeo(locale, restaurant),
    ];
    const titles = pages.map((metadata) => String(metadata.title));
    const descriptions = pages.map((metadata) => String(metadata.description));

    expect(new Set(titles).size).toBe(4);
    expect(new Set(descriptions).size).toBe(4);
    for (const text of [...titles, ...descriptions]) {
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toMatch(/\{|\}|seo\.|publicPages\./);
    }
    // Longueurs raisonnables pour une page de résultats.
    for (const title of titles) expect(title.length).toBeLessThanOrEqual(70);
    for (const description of descriptions) expect(description.length).toBeLessThanOrEqual(170);

    expect(pages.map((metadata) => metadata.alternates?.canonical)).toEqual([
      `${ORIGIN}/${locale}`,
      `${ORIGIN}/${locale}/search`,
      `${ORIGIN}/${locale}/restaurants/chez-awa-k3j9x2`,
      `${ORIGIN}/${locale}/restaurants/chez-awa-k3j9x2/menus`,
    ]);
  });

  it('les titres diffèrent d’une langue à l’autre', async () => {
    enabled = [...locales];
    const titles = await Promise.all(locales.map(async (locale) => String((await searchSeo(locale)).title)));
    expect(new Set(titles).size).toBe(locales.length);
  });

  it('l’image du restaurant est décrite par son nom ; sans photo, image par défaut et sa description', async () => {
    const withPhoto = await restaurantSeo('fr', restaurant);
    expect(withPhoto.openGraph).toMatchObject({
      images: [{ url: `${ORIGIN}/fr/restaurants/chez-awa-k3j9x2/share-image?v=55000000`, alt: 'Photo du restaurant Chez Awa' }],
    });
    const without = await restaurantSeo('fr', restaurantSnapshot({ photos: [] }));
    expect(without.openGraph).toMatchObject({
      images: [{ url: `${ORIGIN}/opengraph-image.jpg`, alt: 'Voiresto, votre guide culinaire en Afrique' }],
    });
  });

  it('aucune adresse privée dans les métadonnées', async () => {
    enabled = [...locales];
    for (const metadata of [await homeSeo('fr'), await restaurantSeo('en', restaurant), await menusSeo('ar', restaurant)]) {
      expect(JSON.stringify(metadata)).not.toMatch(/\/(dashboard|admin|login|signup|reset-password|api)\b|supabase|token=/);
    }
  });
});
