import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink } from '@/lib/security/logger';
import { MemoryRateLimiter } from '@/lib/security/rate-limit';
import { MAX_CURSOR_LENGTH } from '../schemas/search';
import { SEARCH_MAX_DEPTH, SEARCH_PAGE_SIZE, SEARCH_RESPONSE_MAX_BYTES, type SearchResultView } from '../types/search';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com' },
}));
const limiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_size',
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
const searchRestaurants = vi.fn();
vi.mock('../queries/search-restaurants', () => ({ searchRestaurants }));

const { searchRoute } = await import('../api/search-route');

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;

/** Adresse signée réaliste : hôte, chemin du seau, deux identifiants, jeton JWT d'environ 350 caractères. */
const SIGNED_URL =
  'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/sign/restaurant-photos/' +
  '7a000000-0000-4000-8000-000000000001/7a000000-0000-4000-8000-000000000002.webp?token=' +
  'e'.repeat(350);

/** Le PIRE restaurant possible : tous les champs à leur taille maximale (nom en alphabet à deux octets par caractère). */
const worst = (index: number): SearchResultView => ({
  id: `7a000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  slug: `${'a'.repeat(77)}-${String(index % 10)}${String(index % 10)}`.slice(0, 80),
  name: 'م'.repeat(120),
  thumbnailUrl: SIGNED_URL,
  distanceMeters: 1234567.891234567,
  phoneCountryCode: '1234',
  phoneNumber: '12345678901234',
});

const typical = (index: number): SearchResultView => ({
  id: `7a000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  slug: `chez-awa-${index}`,
  name: `Chez Awa ${index}`,
  thumbnailUrl: SIGNED_URL,
  distanceMeters: 237.5,
  phoneCountryCode: '221',
  phoneNumber: '771234567',
});

beforeEach(() => setLogSink(() => {}));

describe('Performance : plafond de la taille de la réponse JSON', () => {
  it('le curseur le plus long possible reste dans la borne acceptée en entrée', () => {
    // Nom de 120 caractères (deux octets chacun) + identifiant + profondeur, encodé en base64url, plus la signature de 64 caractères.
    const payload = JSON.stringify({ k: SEARCH_MAX_DEPTH - 1, i: '7a000000-0000-4000-8000-000000000001', n: 'م'.repeat(120) });
    const token = `${Buffer.from(payload, 'utf8').toString('base64url')}.${'f'.repeat(64)}`;

    expect(token.length).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
  });

  it(`la page la plus lourde possible (dix restaurants au pire cas) pèse au plus ${SEARCH_RESPONSE_MAX_BYTES / 1024} Kio avant compression`, async () => {
    searchRestaurants.mockResolvedValue(Array.from({ length: SEARCH_PAGE_SIZE }, (_, index) => worst(index + 1)));

    const response = await searchRoute(new Request('https://www.nearesto.com/api/search?lat=14.693&lng=-17.447'));
    const text = await response.text();
    const body = JSON.parse(text) as { results: unknown[]; nextCursor: string };

    expect(body.results).toHaveLength(SEARCH_PAGE_SIZE);
    expect(body.nextCursor).toBeTruthy();
    expect(bytes(text)).toBeLessThanOrEqual(SEARCH_RESPONSE_MAX_BYTES);
  });

  it('une page typique pèse environ 6 Kio : bien en deçà du budget', async () => {
    searchRestaurants.mockResolvedValue(Array.from({ length: SEARCH_PAGE_SIZE }, (_, index) => typical(index + 1)));

    const response = await searchRoute(new Request('https://www.nearesto.com/api/search?lat=14.693&lng=-17.447'));
    const size = bytes(await response.text());

    expect(size).toBeLessThan(SEARCH_RESPONSE_MAX_BYTES * 0.7);
  });

  it('même si la base (par erreur) renvoyait trop de lignes, la réponse n\'en contient jamais plus de dix', async () => {
    searchRestaurants.mockResolvedValue(Array.from({ length: 40 }, (_, index) => typical(index + 1)));

    const response = await searchRoute(new Request('https://www.nearesto.com/api/search?q=chez&country=4a1f0000-0000-4000-8000-000000000001&limit=1000'));
    const body = (await response.json()) as { results: unknown[] };

    expect(body.results.length).toBeLessThanOrEqual(SEARCH_PAGE_SIZE);
  });

  it('une taille de page réduite réduit d\'autant la réponse', async () => {
    searchRestaurants.mockResolvedValue(Array.from({ length: 10 }, (_, index) => typical(index + 1)));

    const response = await searchRoute(new Request('https://www.nearesto.com/api/search?q=chez&country=4a1f0000-0000-4000-8000-000000000001&limit=3'));
    const body = (await response.json()) as { results: unknown[] };

    expect(body.results).toHaveLength(3);
  });
});
