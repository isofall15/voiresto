// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORED_POSITION_KEY } from '@/features/geolocation/services/stored-position';
import fr from '@/messages/fr.json';

// Nom saisi dans la barre de recherche de l'accueil (prompt 17) : `/search?q=...`, lu dans le navigateur (la page reste statique).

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
let calls: string[];

function stubFetch() {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      calls.push(`${url.pathname}${url.search}`);
      const body =
        url.pathname === '/api/search'
          ? {
              results: [{ id: '7a000000-0000-4000-8000-000000000001', slug: 'chez-awa', name: 'Chez Awa', thumbnailUrl: null, distanceMeters: 120, phoneCountryCode: '221', phoneNumber: '771234567' }],
              nextCursor: null,
            }
          : url.pathname === '/api/geography/countries'
            ? { countries: [{ id: COUNTRY_ID, iso2: 'SN', name: 'Sénégal' }] }
            : { levels: [], options: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
}

function openAt(search: string) {
  window.history.replaceState({}, '', `/fr/search${search}`);
}

function renderSearch() {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <SearchExperience locale="fr" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  stubFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('SearchExperience : nom venu de la barre de recherche de l’accueil', () => {
  it('avec une position connue : le nom est cherché AUTOUR de la position (jamais un nom seul), position arrondie', async () => {
    window.localStorage.setItem(STORED_POSITION_KEY, JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt: Date.now() }));
    openAt('?q=Chez%20Awa');
    renderSearch();

    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual(['/api/search?lat=14.693&lng=-17.447&q=Chez+Awa']);
  });

  it('sans position : aucune recherche n’est lancée, le champ du nom est prérempli et le pays reste à choisir', async () => {
    openAt('?q=Chez%20Awa');
    renderSearch();

    await waitFor(() => expect((screen.getByLabelText(new RegExp(fr.search.manual.name)) as HTMLInputElement).value).toBe('Chez Awa'));
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual([]);
  });

  it('une saisie trop courte, vide ou démesurée dans l’adresse est ignorée ou plafonnée (valeur non fiable)', async () => {
    window.localStorage.setItem(STORED_POSITION_KEY, JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt: Date.now() }));
    openAt('?q=ab');
    renderSearch();

    // Deux lettres : pas un nom valable, donc la recherche ordinaire autour de moi (sans nom).
    await waitFor(() => expect(calls.some((call) => call.startsWith('/api/search'))).toBe(true));
    expect(calls.filter((call) => call.startsWith('/api/search'))).toEqual(['/api/search?lat=14.693&lng=-17.447']);
    cleanup();

    calls.length = 0;
    openAt(`?q=${'x'.repeat(500)}`);
    renderSearch();
    await waitFor(() => expect(calls.some((call) => call.startsWith('/api/search'))).toBe(true));
    const search = calls.find((call) => call.startsWith('/api/search'))!;
    expect(new URL(search, 'http://localhost').searchParams.get('q')).toHaveLength(60);
  });

  it('« Autour de moi » abandonne le nom de l’adresse : la recherche de proximité simple reprend', async () => {
    window.localStorage.setItem(STORED_POSITION_KEY, JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt: Date.now() }));
    Object.defineProperty(window.navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (success: (position: unknown) => void) => success({ coords: { latitude: 14.693, longitude: -17.447 } }) },
    });
    openAt('?q=Chez%20Awa');
    renderSearch();
    await waitFor(() => expect(calls).toContain('/api/search?lat=14.693&lng=-17.447&q=Chez+Awa'));

    await userEvent.click(screen.getByRole('button', { name: fr.geolocation.refresh }));

    await waitFor(() => expect(calls).toContain('/api/search?lat=14.693&lng=-17.447'));
    Reflect.deleteProperty(window.navigator, 'geolocation');
  });
});
