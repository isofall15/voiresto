import { describe, expect, it, vi } from 'vitest';
import { fetchSearchPage, parseSearchPage, SearchRequestError } from '../services/search-client';
import { buildSearchQuery, withCursor } from '../services/search-query';

const result = (index: number, patch: Record<string, unknown> = {}) => ({
  id: `7a000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  slug: `resto-${index}`,
  name: `Resto ${index}`,
  thumbnailUrl: null,
  distanceMeters: 120,
  phoneCountryCode: '221',
  phoneNumber: '771234567',
  ...patch,
});

describe('buildSearchQuery : l\'adresse de la requête, position ARRONDIE', () => {
  it('proximité : latitude et longitude à trois décimales', () => {
    expect(buildSearchQuery({ kind: 'nearby', position: { latitude: 14.693425, longitude: -17.446789 } })).toBe(
      'lat=14.693&lng=-17.447',
    );
  });

  it('localisation approximative : aucune coordonnée, le serveur la lit lui-même', () => {
    expect(buildSearchQuery({ kind: 'approximate' })).toBe('origin=ip');
  });

  it('zone : paramètres dans un ORDRE FIXE (même recherche, même adresse, même réponse en cache)', () => {
    const query = buildSearchQuery({
      kind: 'zone',
      position: { latitude: 14.693425, longitude: -17.446789 },
      q: 'Chez Awa',
      country: 'c-1',
      area: 'a-1',
      neighborhood: 'Plateau',
    });

    expect(query).toBe('area=a-1&country=c-1&lat=14.693&lng=-17.447&neighborhood=Plateau&q=Chez+Awa');
  });

  it('zone : les critères vides sont omis', () => {
    expect(buildSearchQuery({ kind: 'zone', position: null, q: '', country: 'c-1', area: '', neighborhood: '' })).toBe(
      'country=c-1',
    );
    expect(buildSearchQuery({ kind: 'zone', position: null, q: 'chez', country: '', area: '', neighborhood: '' })).toBe(
      'q=chez',
    );
  });

  it('les caractères spéciaux du nom sont encodés (jamais injectés dans l\'adresse)', () => {
    const query = buildSearchQuery({
      kind: 'zone',
      position: null,
      q: 'a&country=x#b',
      country: '',
      area: '',
      neighborhood: '',
    });

    expect(query).toBe('q=a%26country%3Dx%23b');
  });

  it('withCursor ajoute le curseur encodé à la fin', () => {
    expect(withCursor('lat=1&lng=2', 'abc.def')).toBe('lat=1&lng=2&cursor=abc.def');
    expect(withCursor('q=x', 'a b')).toBe('q=x&cursor=a%20b');
  });
});

describe('parseSearchPage : la réponse est vérifiée avant usage', () => {
  it('lit une page valable', () => {
    const page = parseSearchPage({ results: [result(1), result(2)], nextCursor: 'abc' });

    expect(page?.results).toHaveLength(2);
    expect(page?.nextCursor).toBe('abc');
    expect(page?.approximate).toBeUndefined();
  });

  it('localisation approximative : la ville (ou nul)', () => {
    expect(parseSearchPage({ results: [], nextCursor: null, approximate: { city: 'Dakar' } })?.approximate).toEqual({ city: 'Dakar' });
    expect(parseSearchPage({ results: [], nextCursor: null, approximate: { city: null } })?.approximate).toEqual({ city: null });
  });

  it('au plus dix résultats, quoi que dise le serveur', () => {
    const page = parseSearchPage({ results: Array.from({ length: 25 }, (_, index) => result(index + 1)), nextCursor: null });

    expect(page?.results).toHaveLength(10);
  });

  it.each([
    ['pas un objet', 'texte'],
    ['pas de liste', { nextCursor: null }],
    ['curseur de mauvais type', { results: [], nextCursor: 5 }],
    ['résultat incomplet', { results: [{ id: 'x' }], nextCursor: null }],
    ['distance non finie', { results: [result(1, { distanceMeters: 'près' })], nextCursor: null }],
    ['nom absent', { results: [result(1, { name: undefined })], nextCursor: null }],
    ['approximate mal formé', { results: [], nextCursor: null, approximate: { city: 5 } }],
    ['adresse d\'image dangereuse', { results: [result(1, { thumbnailUrl: 'javascript:alert(1)' })], nextCursor: null }],
    ['adresse d\'image relative', { results: [result(1, { thumbnailUrl: '/x.png' })], nextCursor: null }],
  ])('refuse : %s', (_label, body) => {
    expect(parseSearchPage(body)).toBeNull();
  });
});

describe('fetchSearchPage', () => {
  const ok = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
  const status = (code: number) => vi.fn(async () => new Response('{}', { status: code }));

  it('interroge /api/search avec les paramètres et lit la page', async () => {
    const fetcher = ok({ results: [result(1)], nextCursor: null });

    const page = await fetchSearchPage('lat=1&lng=2', new AbortController().signal, fetcher as unknown as typeof fetch);

    expect(page.results).toHaveLength(1);
    expect((fetcher.mock.calls[0] as unknown as [string])[0]).toBe('/api/search?lat=1&lng=2');
  });

  it.each([
    [429, 'RATE_LIMITED'],
    [422, 'VALIDATION'],
    [404, 'NOT_FOUND'],
    [500, 'INTERNAL'],
    [503, 'INTERNAL'],
  ] as const)('HTTP %i : code « %s »', async (code, expected) => {
    await expect(
      fetchSearchPage('q=chez', new AbortController().signal, status(code) as unknown as typeof fetch),
    ).rejects.toMatchObject({ code: expected });
  });

  it('une réponse de forme inattendue est une erreur INTERNAL', async () => {
    await expect(
      fetchSearchPage('q=chez', new AbortController().signal, ok({ results: 'non' }) as unknown as typeof fetch),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('une panne réseau est une erreur NETWORK', async () => {
    const failing = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(
      fetchSearchPage('q=chez', new AbortController().signal, failing as unknown as typeof fetch),
    ).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('un abandon volontaire (nouvelle recherche) est remonté tel quel, sans code d\'erreur affichable', async () => {
    const controller = new AbortController();
    const hanging = vi.fn((_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
    );

    const promise = fetchSearchPage('q=chez', controller.signal, hanging as unknown as typeof fetch);
    controller.abort();

    const error = await promise.catch((caught: unknown) => caught);
    expect(error).not.toBeInstanceOf(SearchRequestError);
  });

  it('délai dépassé (réseau très lent) : erreur NETWORK', async () => {
    vi.useFakeTimers();
    try {
      const hanging = vi.fn((_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
      );
      const promise = fetchSearchPage('q=chez', new AbortController().signal, hanging as unknown as typeof fetch);
      const assertion = expect(promise).rejects.toMatchObject({ code: 'NETWORK' });
      await vi.advanceTimersByTimeAsync(15_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
