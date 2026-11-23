// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';
import { MemoryRateLimiter, RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { setLogSink } from '@/lib/security/logger';
import { fetchGeoCountries, parseCountries } from '../services/geo-client';
import type { GeoFetcher } from '../services/geo-client';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com' },
}));
let limiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_countries',
    ip: '41.82.10.5',
    ipHash: 'd'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn(async () => true) }));
const listGeoCountries = vi.fn();
vi.mock('../queries/geography-reads', () => ({
  listGeoCountries,
  listGeoLevels: vi.fn(),
  listGeoChildren: vi.fn(),
}));

const { countriesRoute } = await import('../api/geography-routes');
const { GeoSelect } = await import('../components/GeoSelect');

const SENEGAL = { id: '4a1f0000-0000-4000-8000-000000000001', iso2: 'SN', name: 'Sénégal' };
const get = (query: string) => new Request(`https://www.nearesto.com/api/geography/countries?${query}`);

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  listGeoCountries.mockReset().mockResolvedValue([SENEGAL]);
  setLogSink(() => {});
});
afterEach(cleanup);

describe('GET /api/geography/countries (page de recherche statique : le navigateur charge la liste)', () => {
  it('renvoie les pays ouverts dans la langue demandée, cachables par le réseau de diffusion', async () => {
    const response = await countriesRoute(get('locale=fr'));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ countries: [SENEGAL] });
    expect(listGeoCountries).toHaveBeenCalledWith('fr');
    expect(response.headers.get('Cache-Control')).toMatch(/^public, .*s-maxage=3600.*stale-while-revalidate=86400/);
  });

  it('refuse une langue inconnue ou un paramètre en trop (422)', async () => {
    expect((await countriesRoute(get('locale=xx'))).status).toBe(422);
    expect((await countriesRoute(get('locale=fr&x=1'))).status).toBe(422);
    expect((await countriesRoute(get(''))).status).toBe(422);
    expect(listGeoCountries).not.toHaveBeenCalled();
  });

  it('limitation de débit de la lecture publique de la géographie', async () => {
    for (let i = 0; i < RATE_LIMIT_RULES.geographyRead.limit; i += 1) {
      expect((await countriesRoute(get('locale=fr'))).status).toBe(200);
    }

    expect((await countriesRoute(get('locale=fr'))).status).toBe(429);
  });
});

describe('parseCountries et fetchGeoCountries : le navigateur vérifie la réponse', () => {
  it('lit une liste valable', () => {
    expect(parseCountries({ countries: [SENEGAL] })).toEqual([SENEGAL]);
    expect(parseCountries({ countries: [] })).toEqual([]);
  });

  it.each([
    ['pas un objet', 'texte'],
    ['pas de liste', {}],
    ['pays incomplet', { countries: [{ id: 'x' }] }],
    ['nom de mauvais type', { countries: [{ id: 'x', iso2: 'SN', name: 5 }] }],
  ])('refuse : %s', (_label, body) => {
    expect(() => parseCountries(body)).toThrow();
  });

  it('fetchGeoCountries interroge la route avec la langue', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ countries: [SENEGAL] }), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);

    await expect(fetchGeoCountries('fr')).resolves.toEqual([SENEGAL]);
    expect((fetcher.mock.calls[0] as unknown as [string])[0]).toBe('/api/geography/countries?locale=fr');
    vi.unstubAllGlobals();
  });

  it('une réponse en erreur est une erreur', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));

    await expect(fetchGeoCountries('fr')).rejects.toThrow();
    vi.unstubAllGlobals();
  });
});

describe('GeoSelect : allowManualLocality', () => {
  const fetcher: GeoFetcher = {
    levels: async () => [],
    children: async () => [],
  };

  const renderSelect = (allowManualLocality?: boolean) =>
    render(
      <NextIntlClientProvider locale="fr" messages={{ geography: fr.geography }}>
        <GeoSelect
          locale="fr"
          countries={[SENEGAL]}
          fetcher={fetcher}
          {...(allowManualLocality === undefined ? {} : { allowManualLocality })}
        />
      </NextIntlClientProvider>,
    );

  it('par défaut (assistant de création d\'un restaurant) : la saisie d\'une localité absente reste proposée', async () => {
    renderSelect();

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: /Pays/ }), SENEGAL.id);

    expect(await screen.findByRole('button', { name: fr.geography.select.manual.toggle })).toBeTruthy();
  });

  it('pour une recherche (allowManualLocality faux) : jamais proposée', async () => {
    renderSelect(false);

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: /Pays/ }), SENEGAL.id);
    await waitFor(() => expect(screen.queryByText(fr.geography.select.loading)).toBeNull());

    expect(screen.queryByRole('button', { name: fr.geography.select.manual.toggle })).toBeNull();
  });
});
