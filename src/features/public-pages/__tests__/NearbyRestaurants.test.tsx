// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { SearchState } from '@/features/search/services/use-search';
import type { SearchResultView } from '@/features/search/types/search';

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

const geo = vi.hoisted(() => ({
  state: { phase: 'idle', position: null as { latitude: number; longitude: number } | null, locate: vi.fn(), forget: vi.fn() } as Record<string, unknown>,
}));
vi.mock('@/features/geolocation/services/use-geolocation', () => ({ useGeolocation: () => geo.state }));

const searchHook = vi.hoisted(() => ({ queries: [] as (string | null)[], state: undefined as unknown }));
vi.mock('@/features/search/services/use-search', () => ({
  useSearch: (query: string | null) => {
    searchHook.queries.push(query);
    return searchHook.state;
  },
}));

const { NearbyRestaurants, HOME_NEARBY_LIMIT } = await import('../components/NearbyRestaurants');

const result = (index: number): SearchResultView => ({
  id: `7a000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  slug: `resto-${index}`,
  name: `Resto ${index}`,
  thumbnailUrl: null,
  distanceMeters: 100 * index,
  phoneCountryCode: '221',
  phoneNumber: '771234567',
});

type Hook = SearchState & { loadMore: () => void; retry: () => void };
const hook = (patch: Partial<Hook> = {}): Hook => ({
  status: 'idle',
  results: [],
  hasMore: false,
  more: 'idle',
  error: null,
  approximate: null,
  loadMore: vi.fn(),
  retry: vi.fn(),
  ...patch,
});

const messages = { ...fr, publicPages: fr.publicPages };
function renderIsland() {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <NearbyRestaurants />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  searchHook.queries.length = 0;
  searchHook.state = hook();
  geo.state = { phase: 'idle', position: null, locate: vi.fn(), forget: vi.fn() };
});
afterEach(cleanup);

describe('restaurants proches sur l’accueil (îlot client)', () => {
  it('sans position : le gros bouton « Autour de moi » est le seul déclencheur, aucune recherche n’est lancée', async () => {
    renderIsland();

    expect(searchHook.queries.every((query) => query === null)).toBe(true);
    const button = screen.getByRole('button', { name: 'Autour de moi' });
    expect(button.className).toContain('bg-green-700');
    expect(button.querySelector('svg')).not.toBeNull();
    await userEvent.click(button);
    expect((geo.state.locate as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
  });

  it('avec une position : la recherche de proximité démarre, les coordonnées sont arrondies à trois décimales', () => {
    geo.state = { ...geo.state, phase: 'ready', position: { latitude: 14.693425, longitude: -17.446789 } };
    renderIsland();

    expect(searchHook.queries.at(-1)).toBe('lat=14.693&lng=-17.447');
  });

  it(`n’affiche que ${HOME_NEARBY_LIMIT} restaurants, sans « Voir plus », et un lien vers tous les résultats`, () => {
    geo.state = { ...geo.state, phase: 'ready', position: { latitude: 14.693, longitude: -17.447 } };
    searchHook.state = hook({ status: 'ready', results: Array.from({ length: 10 }, (_, index) => result(index + 1)), hasMore: true });
    renderIsland();

    expect(screen.getAllByRole('article')).toHaveLength(HOME_NEARBY_LIMIT);
    expect(screen.queryByRole('button', { name: 'Voir plus' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Voir tous les résultats' }).getAttribute('href')).toBe('/fr/search');
  });

  it('chargement : squelettes ; vide : explication ; erreur : message et « Réessayer »', async () => {
    geo.state = { ...geo.state, phase: 'ready', position: { latitude: 14.693, longitude: -17.447 } };

    searchHook.state = hook({ status: 'loading' });
    const loading = renderIsland();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    loading.unmount();

    searchHook.state = hook({ status: 'ready', results: [] });
    const empty = renderIsland();
    expect(screen.getByText('Aucun restaurant trouvé.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Voir tous les résultats' })).toBeNull();
    empty.unmount();

    const failing = hook({ status: 'error', error: 'INTERNAL' });
    searchHook.state = failing;
    renderIsland();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(failing.retry).toHaveBeenCalledTimes(1);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    geo.state = { ...geo.state, phase: 'ready', position: { latitude: 14.693, longitude: -17.447 } };
    searchHook.state = hook({ status: 'ready', results: [result(1), result(2)] });
    const { container } = renderIsland();

    await expectNoA11yViolations(container);
  });
});
