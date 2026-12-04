// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import type { DbClient } from '@/lib/security/identity';
import { setLogSink } from '@/lib/security/logger';
import fr from '@/messages/fr.json';
import type { SearchQuery } from '../queries/search-restaurants';
import type { SearchResultView } from '../types/search';

// Place sponsorisée dans la recherche (prompt 22). Le classement (proximité d'abord, deuxième place, rayon,
// éligibilité, expiration) est décidé par la base et prouvé par pgTAP 37 ; ici, ce que l'application demande, ce
// qu'elle transmet et ce qu'elle affiche.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique' },
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { searchRestaurants } = await import('../queries/search-restaurants');
const { parseSearchPage } = await import('../services/search-client');
const { RestaurantCard } = await import('../components/RestaurantCard');

const ID_A = '7a000000-0000-4000-8000-00000000000a';
const ID_B = '7a000000-0000-4000-8000-00000000000b';
const dbRow = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  slug: `resto-${id.slice(-1)}`,
  name: `Resto ${id.slice(-1)}`,
  thumbnail_path: null,
  distance_m: 100,
  phone_country_code: '221',
  phone_number: '771234567',
  ...patch,
});

function fakeClient(data: unknown[]) {
  const rpc = vi.fn<(name: string, args: Record<string, unknown>) => unknown>(() => ({
    abortSignal: async () => ({ data, error: null }),
  }));
  const client = { rpc, storage: { from: () => ({}) } } as unknown as DbClient;
  return { client, rpc };
}

const base: SearchQuery = {
  position: { latitude: 14.693, longitude: -17.447 },
  q: null,
  country: null,
  area: null,
  neighborhood: null,
  limit: 10,
  after: null,
};

beforeEach(() => setLogSink(() => {}));
afterEach(cleanup);

describe('demande de la place sponsorisée', () => {
  it('proximité d’une position précise : la fonction avec place sponsorisée', async () => {
    const { client, rpc } = fakeClient([
      dbRow(ID_A, { sponsored: false }),
      dbRow(ID_B, { sponsored: true }),
    ]);

    const results = await searchRestaurants({ ...base, withSponsored: true }, client);

    expect(rpc.mock.calls[0]?.[0]).toBe('search_nearby_with_sponsored');
    // Le marquage n'accompagne QUE le restaurant mis en avant ; la proximité reste devant.
    expect(results.map((result) => result.sponsored)).toEqual([undefined, true]);
    expect(Object.keys(results[0]!)).not.toContain('sponsored');
  });

  it.each([
    ['recherche par nom', { q: 'Resto' }],
    ['recherche par zone', { area: ID_A }],
  ])('%s : jamais de place sponsorisée', async (_name, patch) => {
    const { client, rpc } = fakeClient([dbRow(ID_A)]);

    await searchRestaurants({ ...base, ...patch, withSponsored: true }, client);

    expect(rpc.mock.calls[0]?.[0]).toBe('search_restaurants');
  });
});

const view = (patch: Record<string, unknown> = {}) => ({
  id: ID_A,
  slug: 'chez-awa',
  name: 'Chez Awa',
  thumbnailUrl: null,
  distanceMeters: 120,
  phoneCountryCode: '221',
  phoneNumber: '771234567',
  ...patch,
});

describe('navigateur', () => {
  it('ne garde le marquage que s’il vaut exactement « vrai »', () => {
    const page = parseSearchPage({
      results: [view({ sponsored: true }), view({ id: ID_B, sponsored: 'oui' })],
      nextCursor: null,
    });

    expect(page?.results.map((result) => result.sponsored)).toEqual([true, undefined]);
  });

  it('la carte porte le mot « Sponsorisé » seulement pour le restaurant mis en avant', async () => {
    const show = (restaurant: SearchResultView) =>
      render(
        <NextIntlClientProvider locale="fr" messages={{ search: fr.search }}>
          <RestaurantCard restaurant={restaurant} />
        </NextIntlClientProvider>,
      );

    const { container } = show(view({ sponsored: true }) as SearchResultView);
    expect(screen.getByText('Sponsorisé')).toBeTruthy();
    await expectNoA11yViolations(container);
    cleanup();

    show(view() as SearchResultView);
    expect(screen.queryByText('Sponsorisé')).toBeNull();
  });
});
