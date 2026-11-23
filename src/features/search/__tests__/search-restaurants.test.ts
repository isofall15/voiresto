import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbClient } from '@/lib/security/identity';
import { setLogSink } from '@/lib/security/logger';
import type { SearchQuery } from '../queries/search-restaurants';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique',
  },
}));

const { searchRestaurants, isProximityOnly } = await import('../queries/search-restaurants');

const ID_A = '7a000000-0000-4000-8000-00000000000a';
const ID_B = '7a000000-0000-4000-8000-00000000000b';

const dbRow = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  slug: `resto-${id.slice(-1)}`,
  name: `Resto ${id.slice(-1)}`,
  thumbnail_path: `${id}/miniature.webp`,
  distance_m: 123.456,
  phone_country_code: '221',
  phone_number: '771234567',
  ...patch,
});

type Outcome = { data?: unknown; error?: { code: string; message: string } | null };

/** Un faux client : chaque appel de la fonction SQL rend l'issue suivante (la dernière est répétée). */
function fakeClient(...outcomes: [Outcome, ...Outcome[]]) {
  let call = 0;
  const rpc = vi.fn<(name: string, args: Record<string, unknown>) => unknown>(() => {
    const result = outcomes[Math.min(call, outcomes.length - 1)] as Outcome;
    call += 1;
    return { abortSignal: async () => ({ data: null, error: null, ...result }) };
  });
  const createSignedUrls = vi.fn(async (paths: string[]) => ({
    data: paths.map((path) => ({ path, signedUrl: `https://exemple.test/sign/${path}?token=1`, error: null })),
    error: null,
  }));
  const client = { rpc, storage: { from: () => ({ createSignedUrls }) } } as unknown as DbClient;
  return { client, rpc, createSignedUrls };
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

describe('searchRestaurants : les deux fonctions SQL de la base', () => {
  it('proximité seule : search_nearby_restaurants avec la position, la taille de page et rien d\'autre', async () => {
    const { client, rpc } = fakeClient({ data: [dbRow(ID_A)] });

    await searchRestaurants(base, client);

    expect(rpc).toHaveBeenCalledWith('search_nearby_restaurants', {
      p_latitude: 14.693,
      p_longitude: -17.447,
      p_limit: 10,
    });
  });

  it('proximité, page suivante : le curseur (distance, identifiant) est transmis', async () => {
    const { client, rpc } = fakeClient({ data: [] });

    await searchRestaurants({ ...base, after: { delivered: 10, id: ID_A, distance: 1234.5678 } }, client);

    expect(rpc.mock.calls[0]?.[1]).toEqual({
      p_latitude: 14.693,
      p_longitude: -17.447,
      p_limit: 10,
      p_after_distance: 1234.5678,
      p_after_id: ID_A,
    });
  });

  it('nom et zone sans position : search_restaurants, seuls les critères fournis sont transmis', async () => {
    const { client, rpc } = fakeClient({ data: [] });

    await searchRestaurants({ ...base, position: null, q: 'chez', country: ID_A }, client);

    expect(rpc).toHaveBeenCalledWith('search_restaurants', { p_query: 'chez', p_country_id: ID_A, p_limit: 10 });
  });

  it('nom et zone AVEC position : classé par distance (la position est transmise)', async () => {
    const { client, rpc } = fakeClient({ data: [] });

    await searchRestaurants({ ...base, q: 'chez', area: ID_B, neighborhood: 'Plateau' }, client);

    expect(rpc.mock.calls[0]?.[0]).toBe('search_restaurants');
    expect(rpc.mock.calls[0]?.[1]).toEqual({
      p_query: 'chez',
      p_area_id: ID_B,
      p_neighborhood: 'Plateau',
      p_latitude: 14.693,
      p_longitude: -17.447,
      p_limit: 10,
    });
  });

  it('page suivante d\'un classement par nom : le curseur porte le nom et l\'identifiant', async () => {
    const { client, rpc } = fakeClient({ data: [] });

    await searchRestaurants(
      { ...base, position: null, country: ID_A, after: { delivered: 20, id: ID_B, name: 'Café Awa' } },
      client,
    );

    expect(rpc.mock.calls[0]?.[1]).toEqual({
      p_country_id: ID_A,
      p_limit: 10,
      p_after_id: ID_B,
      p_after_name: 'Café Awa',
    });
  });

  it('plafond de la taille de page : jamais plus de dix, jamais moins d\'un', async () => {
    const { client, rpc } = fakeClient({ data: [] });

    await searchRestaurants({ ...base, limit: 50 }, client);
    await searchRestaurants({ ...base, limit: 0 }, client);

    expect(rpc.mock.calls[0]?.[1]).toMatchObject({ p_limit: 10 });
    expect(rpc.mock.calls[1]?.[1]).toMatchObject({ p_limit: 1 });
  });

  it('isProximityOnly : seule une position sans nom ni zone passe par la fonction de proximité', () => {
    expect(isProximityOnly(base)).toBe(true);
    expect(isProximityOnly({ ...base, q: 'chez' })).toBe(false);
    expect(isProximityOnly({ ...base, country: ID_A })).toBe(false);
    expect(isProximityOnly({ ...base, position: null, q: 'chez' })).toBe(false);
  });
});

describe('searchRestaurants : lecture des lignes', () => {
  it('rend les sept champs, avec une adresse signée par miniature, demandée en UNE requête', async () => {
    const { client, createSignedUrls } = fakeClient({ data: [dbRow(ID_A), dbRow(ID_B, { thumbnail_path: null })] });

    const rows = await searchRestaurants(base, client);

    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(createSignedUrls.mock.calls[0]?.[0]).toEqual([`${ID_A}/miniature.webp`]);
    expect(rows[0]).toEqual({
      id: ID_A,
      slug: 'resto-a',
      name: 'Resto a',
      thumbnailUrl: `https://exemple.test/sign/${ID_A}/miniature.webp?token=1`,
      distanceMeters: 123.456,
      phoneCountryCode: '221',
      phoneNumber: '771234567',
    });
    expect(rows[1]?.thumbnailUrl).toBeNull();
  });

  it('une panne de la signature des adresses ne fait pas échouer la recherche : résultats sans photo', async () => {
    const { client, createSignedUrls } = fakeClient({ data: [dbRow(ID_A)] });
    createSignedUrls.mockRejectedValue(new Error('stockage indisponible'));

    const rows = await searchRestaurants(base, client);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.thumbnailUrl).toBeNull();
  });

  it('aucune miniature : aucune requête de signature', async () => {
    const { client, createSignedUrls } = fakeClient({ data: [dbRow(ID_A, { thumbnail_path: null })] });

    await searchRestaurants(base, client);

    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it('SÉCURITÉ : une colonne en trop renvoyée par la base fait échouer la requête (aucune fuite possible vers le navigateur)', async () => {
    const { client } = fakeClient({ data: [dbRow(ID_A, { owner_id: '00000000-0000-4000-8000-000000000001' })] });

    await expect(searchRestaurants(base, client)).rejects.toThrow();
  });

  it('SÉCURITÉ : plus de dix lignes renvoyées par la base font échouer la requête', async () => {
    const ids = Array.from({ length: 11 }, (_, index) => `7a000000-0000-4000-8000-0000000000${String(index).padStart(2, '0')}`);
    const { client } = fakeClient({ data: ids.map((id) => dbRow(id)) });

    await expect(searchRestaurants(base, client)).rejects.toThrow();
  });

  it('une erreur de la base : seul le code est remonté, jamais son message', async () => {
    const { client } = fakeClient({ error: { code: '57014', message: 'canceling statement due to statement timeout on restaurants' } });

    const failure = await searchRestaurants(base, client).catch((error: Error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('Recherche impossible (code 57014)');
    expect((failure as Error).message).not.toContain('restaurants');
  });

  describe('coupure de transport (aucun code SQL) : rejouée une seule fois', () => {
    const transport = { error: { code: '', message: 'TypeError: fetch failed' } };

    it('une coupure passagère est rejouée et la recherche aboutit', async () => {
      const { client, rpc } = fakeClient(transport, { data: [dbRow(ID_A)] });

      const rows = await searchRestaurants(base, client);

      expect(rpc).toHaveBeenCalledTimes(2);
      expect(rows).toHaveLength(1);
    });

    it('deux coupures de suite : erreur (une seule reprise), sans coordonnée dans les journaux', async () => {
      const logged: string[] = [];
      setLogSink((_level, line) => logged.push(line));
      const { client, rpc } = fakeClient(transport);

      await expect(searchRestaurants(base, client)).rejects.toThrow('Recherche impossible');

      expect(rpc).toHaveBeenCalledTimes(2);
      expect(logged.some((line) => line.includes('search_rpc_transport_retry'))).toBe(true);
      expect(logged.join('')).not.toContain('14.693');
    });

    it("une erreur de la base (avec un code) n'est JAMAIS rejouée", async () => {
      const { client, rpc } = fakeClient({ error: { code: '57014', message: 'statement timeout' } }, { data: [dbRow(ID_A)] });

      await expect(searchRestaurants(base, client)).rejects.toThrow('code 57014');

      expect(rpc).toHaveBeenCalledTimes(1);
    });
  });

  it('distance nulle (recherche sans position) : conservée telle quelle', async () => {
    const { client } = fakeClient({ data: [dbRow(ID_A, { distance_m: null })] });

    const rows = await searchRestaurants({ ...base, position: null, country: ID_A }, client);

    expect(rows[0]?.distanceMeters).toBeNull();
  });
});
