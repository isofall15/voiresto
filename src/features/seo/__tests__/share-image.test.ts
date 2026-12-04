import { statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { restaurantSnapshot } from '@/features/public-pages/__tests__/snapshot';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));

const position = vi.fn();
const queried: { table: string; columns: string; slug: unknown }[] = [];
vi.mock('@/lib/supabase/public', () => ({
  createPublicClient: () => ({
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (_: string, slug: unknown) => (queried.push({ table, columns, slug }), { abortSignal: () => ({ maybeSingle: position }) }),
      }),
    }),
  }),
}));

const { fetchPhoto, renderShareImage, SHARE_IMAGE_MAX_BYTES } = await import('../services/share-image');
const { shareImageResponse } = await import('../services/share-image-response');
const { loadRestaurantPosition } = await import('../queries/load-restaurant-position');

const photo = () => sharp({ create: { width: 900, height: 1600, channels: 3, background: '#2a7f5e' } }).webp().toBuffer();
const answer = (body: Uint8Array, status = 200) => vi.fn(async () => new Response(Uint8Array.from(body), { status }));

afterEach(() => {
  vi.unstubAllGlobals();
  position.mockReset();
  queried.length = 0;
});

describe('image d’aperçu', () => {
  it('recadre une photo en JPEG de 1 200 × 630 px et de moins de 300 Ko', async () => {
    const output = await renderShareImage(await photo());
    const metadata = await sharp(output).metadata();
    expect(metadata).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
    expect(output.byteLength).toBeLessThanOrEqual(SHARE_IMAGE_MAX_BYTES);
  });

  it('refuse une photo introuvable, vide ou trop lourde', async () => {
    vi.stubGlobal('fetch', answer(new Uint8Array([1]), 404));
    expect(await fetchPhoto('https://exemple.test/p.webp')).toBeNull();
    vi.stubGlobal('fetch', answer(new Uint8Array()));
    expect(await fetchPhoto('https://exemple.test/p.webp')).toBeNull();
    vi.stubGlobal('fetch', answer(new Uint8Array(2 * 1024 * 1024 + 1)));
    expect(await fetchPhoto('https://exemple.test/p.webp')).toBeNull();
  });

  it('lit la photo sans « no-store », que Next.js refuse dans une route gardée en cache (bug corrigé au prompt 24)', async () => {
    const fetcher = answer(new Uint8Array([1]));
    vi.stubGlobal('fetch', fetcher);
    await fetchPhoto('https://exemple.test/p.webp');
    expect(fetcher).toHaveBeenCalledWith('https://exemple.test/p.webp', { signal: expect.any(AbortSignal) });
  });

  it('restaurant inconnu ou inéligible : « introuvable », sans rien lire', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    expect((await shareImageResponse(null)).status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('avec une photo : image JPEG', async () => {
    vi.stubGlobal('fetch', answer(await photo()));
    const response = await shareImageResponse(restaurantSnapshot());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    const metadata = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect(metadata).toMatchObject({ width: 1200, height: 630 });
  });

  it('sans photo, ou photo illisible : renvoi vers l’image par défaut', async () => {
    const empty = await shareImageResponse(restaurantSnapshot({ photos: [] }));
    expect(empty.status).toBe(307);
    expect(empty.headers.get('location')).toBe('/opengraph-image.jpg');

    vi.stubGlobal('fetch', answer(new TextEncoder().encode('pas une image')));
    const broken = await shareImageResponse(restaurantSnapshot());
    expect(broken.status).toBe(307);
    expect(broken.headers.get('location')).toBe('/opengraph-image.jpg');
  });

  it('l’image par défaut du site fait 1 200 × 630 px et reste légère', async () => {
    const path = join(process.cwd(), 'src', 'app', 'opengraph-image.jpg');
    expect(await sharp(path).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
    expect(statSync(path).size).toBeLessThanOrEqual(60 * 1024);
  });
});

describe('position du commerce', () => {
  it('lit les seules coordonnées du restaurant demandé', async () => {
    position.mockResolvedValue({ data: { latitude: 14.69, longitude: -17.44 }, error: null });
    expect(await loadRestaurantPosition('chez-awa-k3j9x2')).toEqual({ latitude: 14.69, longitude: -17.44 });
    expect(queried).toEqual([{ table: 'public_restaurants', columns: 'latitude, longitude', slug: 'chez-awa-k3j9x2' }]);
  });

  it('adresse mal formée, restaurant absent ou erreur : aucune position, sans casser la page', async () => {
    expect(await loadRestaurantPosition('../x')).toBeNull();
    expect(queried).toHaveLength(0);
    position.mockResolvedValue({ data: null, error: null });
    expect(await loadRestaurantPosition('inconnu')).toBeNull();
    position.mockResolvedValue({ data: null, error: { code: 'XX000' } });
    expect(await loadRestaurantPosition('chez-awa-k3j9x2')).toBeNull();
  });
});
