// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';
import { STORED_POSITION_KEY } from '@/features/geolocation/services/stored-position';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={`/fr${href}`} {...rest}>
      {children}
    </a>
  ),
}));
/* eslint-disable @next/next/no-img-element -- double de next/image */
vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));
/* eslint-enable @next/next/no-img-element */

const { SearchExperience } = await import('../components/SearchExperience');

const COUNTRY_ID = '4a1f0000-0000-4000-8000-000000000001';
const messages = { search: fr.search, geolocation: fr.geolocation, geography: fr.geography };

const row = (index: number, distanceMeters: number | null = 100 * index) => ({
  id: `7a000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  slug: `resto-${index}`,
  name: `Resto ${index}`,
  thumbnailUrl: null,
  distanceMeters,
  phoneCountryCode: '221',
  phoneNumber: '771234567',
});
const pageOf = (from: number, count: number, extra: Record<string, unknown> = {}) => ({
  results: Array.from({ length: count }, (_, index) => row(from + index)),
  nextCursor: null as string | null,
  ...extra,
});

type Handler = (url: URL) => { status?: number; body: unknown } | undefined;
let searchHandler: Handler;
let calls: string[];

function stubFetch() {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      calls.push(`${url.pathname}${url.search}`);
      let outcome: { status?: number; body: unknown } | undefined;
      if (url.pathname === '/api/search') outcome = searchHandler(url);
      else if (url.pathname === '/api/geography/countries') {
        outcome = { body: { countries: [{ id: COUNTRY_ID, iso2: 'SN', name: 'Sénégal' }] } };
      } else if (url.pathname === '/api/geography/levels') outcome = { body: { levels: [] } };
      else if (url.pathname === '/api/geography/children') outcome = { body: { options: [] } };
      const { status = 200, body } = outcome ?? { status: 404, body: {} };
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    }),
  );
}

type Geo = { getCurrentPosition: ReturnType<typeof vi.fn> };
function stubGeolocation(behavior: 'granted' | 'denied' | 'unavailable' | 'timeout'): Geo {
  const getCurrentPosition = vi.fn(
    (success: (position: unknown) => void, failure: (error: { code: number }) => void) => {
      if (behavior === 'granted') success({ coords: { latitude: 14.693425, longitude: -17.446789 } });
      else failure({ code: behavior === 'denied' ? 1 : behavior === 'timeout' ? 3 : 2 });
    },
  );
  Object.defineProperty(window.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
  return { getCurrentPosition };
}

function renderSearch() {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <SearchExperience locale="fr" />
    </NextIntlClientProvider>,
  );
}

const names = () => screen.queryAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);

beforeEach(() => {
  window.localStorage.clear();
  searchHandler = () => ({ body: pageOf(1, 3) });
  stubFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window.navigator, 'geolocation');
});

describe('SearchExperience : géolocalisation après un geste', () => {
  it('au chargement : aucune demande de position, aucune recherche (la demande ne vient qu\'après le clic)', async () => {
    const geo = stubGeolocation('granted');
    renderSearch();

    expect(screen.getByRole('button', { name: fr.geolocation.button })).toBeTruthy();
    // La liste des pays de la recherche manuelle est chargée, mais aucune recherche de restaurants n'est faite.
    await screen.findByRole('combobox', { name: new RegExp(fr.geography.select.country.label) });
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([]);
  });

  it('autorisation accordée : les plus proches d\'abord, position ARRONDIE dans la requête, distances affichées', async () => {
    const geo = stubGeolocation('granted');
    searchHandler = () => ({ body: pageOf(1, 3) });
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));

    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(names()).toEqual(['Resto 1', 'Resto 2', 'Resto 3']));
    // Position précise jamais envoyée : trois décimales, paramètres dans l'ordre fixe.
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual(['/api/search?lat=14.693&lng=-17.447']);
    expect(screen.getByText(/100\s?m/)).toBeTruthy();
    // La position est mémorisée sur l'appareil, arrondie.
    expect(JSON.parse(window.localStorage.getItem(STORED_POSITION_KEY) ?? '{}')).toMatchObject({
      latitude: 14.693,
      longitude: -17.447,
    });
  });

  it('« Voir plus » charge les dix suivants avec le curseur, à la suite de la liste', async () => {
    stubGeolocation('granted');
    searchHandler = (url) => {
      const cursor = url.searchParams.get('cursor');
      return cursor === 'curseur-1'
        ? { body: pageOf(11, 2) }
        : { body: pageOf(1, 10, { nextCursor: 'curseur-1' }) };
    };
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(10));
    await userEvent.click(screen.getByRole('button', { name: fr.search.results.more }));

    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(12));
    expect(names().slice(10)).toEqual(['Resto 11', 'Resto 12']);
    expect(calls.filter((call) => call.startsWith('/api/search')).at(-1)).toBe(
      '/api/search?lat=14.693&lng=-17.447&cursor=curseur-1',
    );
    // Plus de curseur : le bouton disparaît.
    expect(screen.queryByRole('button', { name: fr.search.results.more })).toBeNull();
  });

  it('un échec du chargement suivant garde la liste et propose de réessayer', async () => {
    stubGeolocation('granted');
    let failNext = true;
    searchHandler = (url) => {
      if (url.searchParams.get('cursor')) {
        if (failNext) {
          failNext = false;
          return { status: 500, body: { error: { code: 'INTERNAL' } } };
        }
        return { body: pageOf(11, 1) };
      }
      return { body: pageOf(1, 10, { nextCursor: 'curseur-1' }) };
    };
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(10));
    await userEvent.click(screen.getByRole('button', { name: fr.search.results.more }));

    await screen.findByText(fr.search.results.moreError);
    expect(screen.getAllByRole('article')).toHaveLength(10);
    await userEvent.click(screen.getByRole('button', { name: fr.search.results.more }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(11));
  });
});

describe('SearchExperience : position refusée, indisponible, délai dépassé', () => {
  it.each([
    ['denied', fr.geolocation.denied],
    ['unavailable', fr.geolocation.unavailable],
    ['timeout', fr.geolocation.timeout],
  ] as const)('%s : message clair, recherche manuelle toujours disponible, aucune recherche de proximité', async (behavior, message) => {
    stubGeolocation(behavior);
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByRole('button', { name: fr.search.manual.submit })).toBeTruthy();
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([]);
    // Le bouton propose de réessayer.
    expect(screen.getByRole('button', { name: fr.geolocation.retry })).toBeTruthy();
  });

  it('refus : explique comment l\'autoriser', async () => {
    stubGeolocation('denied');
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));

    expect(await screen.findByText(fr.geolocation.deniedHelp)).toBeTruthy();
  });

  it('navigateur sans géolocalisation : message « indisponible sur cet appareil » et repli proposé', async () => {
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));

    expect(await screen.findByText(fr.geolocation.unsupported)).toBeTruthy();
    expect(screen.getByRole('button', { name: fr.search.approximate.button })).toBeTruthy();
  });

  it('la localisation par la connexion n\'est PAS proposée avant un échec de la position', () => {
    stubGeolocation('granted');
    renderSearch();

    expect(screen.queryByRole('button', { name: fr.search.approximate.button })).toBeNull();
  });

  it('localisation approximative : demandée au serveur (aucune coordonnée envoyée), annoncée comme approximative, sans distance', async () => {
    stubGeolocation('denied');
    searchHandler = (url) =>
      url.searchParams.get('origin') === 'ip'
        ? { body: { results: pageOf(1, 2).results.map((item) => ({ ...item, distanceMeters: null })), nextCursor: null, approximate: { city: 'Dakar' } } }
        : undefined;
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));
    await userEvent.click(await screen.findByRole('button', { name: fr.search.approximate.button }));

    await waitFor(() => expect(names()).toEqual(['Resto 1', 'Resto 2']));
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual(['/api/search?origin=ip']);
    expect(screen.getByText(/Dakar/)).toBeTruthy();
    expect(screen.getByText(/approximatif/)).toBeTruthy();
    expect(screen.queryByText(/\d\s?(m|km)\b/)).toBeNull();
  });

  it('localisation approximative indisponible (404) : propose de chercher par zone', async () => {
    stubGeolocation('denied');
    searchHandler = () => ({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));
    await userEvent.click(await screen.findByRole('button', { name: fr.search.approximate.button }));

    expect(await screen.findByText(fr.search.approximate.unavailable)).toBeTruthy();
  });
});

describe('SearchExperience : dernière position mémorisée', () => {
  const remember = (savedAt: number) =>
    window.localStorage.setItem(STORED_POSITION_KEY, JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt }));

  it('une position récente lance la recherche SANS nouvelle demande d\'autorisation, et affiche sa date', async () => {
    const geo = stubGeolocation('granted');
    remember(Date.now() - 5 * 60_000);
    renderSearch();

    await waitFor(() => expect(names()).toEqual(['Resto 1', 'Resto 2', 'Resto 3']));
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    expect(screen.getByText(/Position mémorisée il y a 5 minutes/)).toBeTruthy();
  });

  it('une position périmée (plus de 24 heures) est ignorée', async () => {
    const geo = stubGeolocation('granted');
    remember(Date.now() - 25 * 3_600_000);
    renderSearch();

    await screen.findByRole('combobox', { name: new RegExp(fr.geography.select.country.label) });
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([]);
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('« Oublier ma position » efface la mémoire et la liste', async () => {
    stubGeolocation('granted');
    remember(Date.now() - 60_000);
    renderSearch();
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3));

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.forget }));

    await waitFor(() => expect(screen.queryAllByRole('article')).toHaveLength(0));
    expect(window.localStorage.getItem(STORED_POSITION_KEY)).toBeNull();
  });

  it('« Actualiser ma position » redemande la position', async () => {
    const geo = stubGeolocation('granted');
    remember(Date.now() - 60_000);
    renderSearch();
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3));

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.refresh }));

    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
  });
});

describe('SearchExperience : recherche manuelle', () => {
  it('un nom de moins de trois lettres est refusé avec un message clair, sans requête', async () => {
    renderSearch();

    await userEvent.type(screen.getByLabelText(new RegExp(fr.search.manual.name)), 'ab');
    await userEvent.click(screen.getByRole('button', { name: fr.search.manual.submit }));

    expect(await screen.findByText(fr.search.manual.nameShort)).toBeTruthy();
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([]);
  });

  it('sans pays ni nom : refusé (jamais la liste complète de la plateforme)', async () => {
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.search.manual.submit }));

    expect(await screen.findByText(fr.search.manual.needCriterion)).toBeTruthy();
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([]);
  });

  it('un nom SEUL (ni pays ni position) est refusé avec un message clair, sans requête', async () => {
    renderSearch();

    await userEvent.type(screen.getByLabelText(new RegExp(fr.search.manual.name)), 'chez awa');
    await userEvent.click(screen.getByRole('button', { name: fr.search.manual.submit }));

    expect(await screen.findByText(/Choisissez aussi un pays/)).toBeTruthy();
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([]);
  });

  it('par nom ET pays : requête avec le pays et le nom, sans position, sans distance affichée', async () => {
    searchHandler = () => ({ body: { results: pageOf(1, 2).results.map((item) => ({ ...item, distanceMeters: null })), nextCursor: null } });
    renderSearch();

    await userEvent.selectOptions(
      await screen.findByRole('combobox', { name: new RegExp(fr.geography.select.country.label) }),
      COUNTRY_ID,
    );
    await userEvent.type(screen.getByLabelText(new RegExp(fr.search.manual.name)), 'chez awa');
    await userEvent.click(screen.getByRole('button', { name: fr.search.manual.submit }));

    await waitFor(() => expect(names()).toEqual(['Resto 1', 'Resto 2']));
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([`/api/search?country=${COUNTRY_ID}&q=chez+awa`]);
    expect(screen.queryByText(/\d\s?(m|km)\b/)).toBeNull();
  });

  it('par pays : le pays choisi dans la liste est transmis', async () => {
    renderSearch();

    const select = await screen.findByRole('combobox', { name: new RegExp(fr.geography.select.country.label) });
    await userEvent.selectOptions(select, COUNTRY_ID);
    await userEvent.click(screen.getByRole('button', { name: fr.search.manual.submit }));

    await waitFor(() => expect(names()).toHaveLength(3));
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([`/api/search?country=${COUNTRY_ID}`]);
  });

  it('avec une position connue, la recherche par zone est classée par distance (position arrondie transmise)', async () => {
    stubGeolocation('granted');
    renderSearch();
    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));
    await waitFor(() => expect(names()).toHaveLength(3));

    await userEvent.type(screen.getByLabelText(new RegExp(fr.search.manual.name)), 'chez');
    await userEvent.click(screen.getByRole('button', { name: fr.search.manual.submit }));

    await waitFor(() =>
      expect(calls.filter((call) => call.startsWith('/api/search')).at(-1)).toBe('/api/search?lat=14.693&lng=-17.447&q=chez'),
    );
  });

  it('le quartier n\'est proposé qu\'une fois une zone choisie', async () => {
    renderSearch();

    const neighborhood = screen.getByLabelText(new RegExp(fr.search.manual.neighborhood)) as HTMLInputElement;
    expect(neighborhood.disabled).toBe(true);
    expect(screen.getByText(fr.search.manual.neighborhoodNeedsArea)).toBeTruthy();
  });

  it('la saisie d\'une localité absente des données n\'est pas proposée dans une recherche', async () => {
    renderSearch();

    const select = await screen.findByRole('combobox', { name: new RegExp(fr.geography.select.country.label) });
    await userEvent.selectOptions(select, COUNTRY_ID);
    await waitFor(() => expect(screen.queryByText(fr.geography.select.loading)).toBeNull());

    expect(screen.queryByRole('button', { name: fr.geography.select.manual.toggle })).toBeNull();
  });
});

describe('SearchExperience : erreurs de recherche', () => {
  it('erreur serveur : message et « Réessayer » qui relance la même recherche', async () => {
    stubGeolocation('granted');
    let attempts = 0;
    searchHandler = () => {
      attempts += 1;
      return attempts === 1 ? { status: 500, body: { error: { code: 'INTERNAL' } } } : { body: pageOf(1, 2) };
    };
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));
    await screen.findByText(fr.search.results.error);
    await userEvent.click(screen.getByRole('button', { name: fr.search.results.retry }));

    await waitFor(() => expect(names()).toEqual(['Resto 1', 'Resto 2']));
  });

  it('trop de recherches (429) : message dédié', async () => {
    stubGeolocation('granted');
    searchHandler = () => ({ status: 429, body: { error: { code: 'RATE_LIMITED' } } });
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));

    expect(await screen.findByText(fr.search.results.tooMany)).toBeTruthy();
  });

  it('réponse de forme inattendue : erreur, jamais un affichage à moitié', async () => {
    stubGeolocation('granted');
    searchHandler = () => ({ body: { results: [{ id: 'x' }], nextCursor: null } });
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));

    expect(await screen.findByText(fr.search.results.error)).toBeTruthy();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  });

  it('liste vide : explication', async () => {
    stubGeolocation('granted');
    searchHandler = () => ({ body: { results: [], nextCursor: null } });
    renderSearch();

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.button }));

    expect(await screen.findByRole('heading', { name: fr.search.results.empty })).toBeTruthy();
  });
});

describe('SearchExperience : structure', () => {
  it('le bouton de position a un pictogramme et une phrase d\'aide', () => {
    renderSearch();
    const button = screen.getByRole('button', { name: fr.geolocation.button });

    expect(button.querySelector('svg')).not.toBeNull();
    expect(screen.getByText(fr.geolocation.hint)).toBeTruthy();
  });

  it('les trois zones de la page sont des sections nommées', () => {
    renderSearch();

    expect(screen.getByRole('region', { name: fr.search.nearMe.title })).toBeTruthy();
    const manual = screen.getByRole('region', { name: fr.search.manual.title });
    expect(within(manual).getByRole('button', { name: fr.search.manual.submit })).toBeTruthy();
  });
});
