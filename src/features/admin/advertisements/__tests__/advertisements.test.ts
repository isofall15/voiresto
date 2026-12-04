import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from '../../__tests__/fake-db';

// Publicités vues par l'administration (prompt 22) : URL dangereuse refusée, image invalide refusée, rien d'activé sans
// image. Le seau privé et les politiques sont éprouvés sur la base (pgTAP 36).
vi.mock('server-only', () => ({}));

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

const requirePermission = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission,
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn(async () => true) }));

const { verifyBanner } = await import('../services/banner-check');
const { displayStatus, periodBounds, periodDays, validAdText } = await import('../services/ad-rules');
const { createAdSchema, registerAdImageSchema } = await import('../schemas/advertisement');
const { createAdAction, updateAdAction } = await import('../actions/save-ad');
const { prepareAdImageAction, registerAdImageAction } = await import('../actions/ad-image');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const PATH = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e.webp';
const OLD_PATH = '11111111-2222-4333-8444-555555555555.webp';

async function image(width: number, height: number, format: 'webp' | 'jpeg' | 'png' | 'gif'): Promise<Uint8Array> {
  const base = sharp({ create: { width, height, channels: 3, background: { r: 20, g: 90, b: 40 } } });
  return new Uint8Array(await base.toFormat(format).toBuffer());
}

let banner: Uint8Array;
let square: Uint8Array;
beforeAll(async () => {
  banner = await image(900, 300, 'webp');
  square = await image(600, 600, 'webp');
});

let db: ReturnType<typeof fakeDb>;
let stored: Uint8Array;
const removed: string[][] = [];
const signedPaths: string[] = [];

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  removed.length = 0;
  signedPaths.length = 0;
  stored = banner;
  const bucket = {
    createSignedUploadUrl: async (path: string) => {
      signedPaths.push(path);
      return { data: { token: 'essai-jeton' }, error: null };
    },
    download: async () => ({ data: new Blob([stored.slice()]), error: null }),
    remove: async (paths: string[]) => {
      removed.push(paths);
      return { data: [], error: null };
    },
  };
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: ID,
    roles: ['admin'],
    supabase: { ...db.client, storage: { from: () => bucket } },
  }));
});

describe('contrôle de la bannière', () => {
  it('accepte une image 3 sur 1 du type annoncé', () => {
    expect(verifyBanner(banner, PATH)).toBe(true);
  });

  it.each([
    ['carrée', 600, 600, 'webp', PATH],
    ['trop étroite', 240, 80, 'webp', PATH],
    ['trop large', 1500, 500, 'webp', PATH],
    ['d’un autre type que son nom', 900, 300, 'jpeg', PATH],
    ['au format PNG', 900, 300, 'png', PATH],
    ['au format GIF', 900, 300, 'gif', PATH],
  ] as const)('refuse une image %s', async (_name, width, height, format, path) => {
    expect(verifyBanner(await image(width, height, format), path)).toBe(false);
  });

  it('refuse un fichier vide, déguisé ou trop lourd', () => {
    expect(verifyBanner(new Uint8Array(), PATH)).toBe(false);
    expect(verifyBanner(new TextEncoder().encode('<svg onload="alert(1)"></svg>'), PATH)).toBe(false);
    const heavy = new Uint8Array(512 * 1024 + 1);
    heavy.set(banner);
    expect(verifyBanner(heavy, PATH)).toBe(false);
  });
});

describe('règles et validation', () => {
  const ad = {
    advertiserName: 'Annonceur',
    title: 'Essai',
    targetUrl: 'https://exemple.com',
    placement: 'home_bottom',
    countryId: null,
    locale: null,
    startsOn: '2026-12-01',
    endsOn: '2026-12-31',
  };

  it.each(['javascript:alert(1)', 'http://exemple.com', 'data:text/html,x', 'https://127.0.0.1/', '//exemple.com'])(
    'refuse la destination « %s »',
    (targetUrl) => {
      expect(createAdSchema.safeParse({ ...ad, targetUrl }).success).toBe(false);
    },
  );

  it('refuse une période à l’envers, une balise et un nom de fichier choisi par le navigateur', () => {
    expect(createAdSchema.safeParse({ ...ad, endsOn: '2026-11-30' }).success).toBe(false);
    expect(createAdSchema.safeParse({ ...ad, title: '<b>Promo</b>' }).success).toBe(false);
    expect(validAdText('a'.repeat(121))).toBe(false);
    expect(registerAdImageSchema.safeParse({ adId: ID, path: '../secret.webp' }).success).toBe(false);
  });

  it('la période couvre du début du premier jour à la fin du dernier', () => {
    const bounds = periodBounds('2026-12-01', '2026-12-31');
    expect(bounds).toEqual({ startsAt: '2026-12-01T00:00:00.000Z', endsAt: '2027-01-01T00:00:00.000Z' });
    expect(periodDays(bounds.startsAt, bounds.endsAt)).toEqual({ startsOn: '2026-12-01', endsOn: '2026-12-31' });
  });

  it('une publicité active est à venir, en cours ou terminée selon ses dates', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    expect(displayStatus('active', '2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z', now)).toBe('active');
    expect(displayStatus('active', '2026-12-20T00:00:00Z', '2026-12-31T00:00:00Z', now)).toBe('scheduled');
    expect(displayStatus('active', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z', now)).toBe('expired');
    expect(displayStatus('paused', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z', now)).toBe('paused');
  });
});

const fields = {
  advertiserName: 'Annonceur',
  title: 'Essai',
  targetUrl: 'https://Exemple.com/offre',
  placement: 'search_bottom' as const,
  countryId: null,
  locale: null,
  startsOn: '2026-12-01',
  endsOn: '2026-12-31',
};

describe('enregistrement d’une publicité', () => {
  it('une nouvelle publicité est toujours un brouillon, à l’adresse normalisée', async () => {
    db.answer('advertisements.insert', { data: { id: ID } });

    const result = await createAdAction(fields);

    expect(result).toEqual({ ok: true, data: { outcome: 'done', id: ID } });
    expect(db.to('advertisements', 'insert')[0]?.payload).toMatchObject({
      status: 'draft',
      target_url: 'https://exemple.com/offre',
      placement_code: 'search_bottom',
    });
  });

  it('sans image, elle ne s’active pas', async () => {
    db.answer('advertisements.select', { data: { image_path: null } });

    const result = await updateAdAction({ ...fields, adId: ID, status: 'active' });

    expect(result).toEqual({ ok: true, data: { outcome: 'image_required' } });
    expect(db.to('advertisements', 'update')).toEqual([]);
  });

  it('se désactive à tout moment', async () => {
    db.answer('advertisements.select', { data: { image_path: PATH } });
    db.answer('advertisements.update', { data: [{ id: ID }] });

    await updateAdAction({ ...fields, adId: ID, status: 'paused' });

    expect(db.to('advertisements', 'update')[0]?.payload).toMatchObject({ status: 'paused' });
  });
});

describe('image', () => {
  it('le serveur choisit le nom du fichier envoyé', async () => {
    db.answer('advertisements.select', { data: { id: ID } });

    const result = await prepareAdImageAction({ adId: ID, format: 'webp' });

    expect(result.ok && result.data.upload?.path).toMatch(/^[0-9a-f-]{36}\.webp$/);
    expect(signedPaths).toHaveLength(1);
  });

  it('une image invalide est refusée et supprimée', async () => {
    stored = square;
    db.answer('advertisements.select', { data: { image_path: null } }, { data: [] });

    const result = await registerAdImageAction({ adId: ID, path: PATH });

    expect(result).toEqual({ ok: true, data: { outcome: 'invalid_image' } });
    expect(removed).toEqual([[PATH]]);
    expect(db.to('advertisements', 'update')).toEqual([]);
  });

  it('une image valide est rattachée et l’ancienne, devenue inutile, supprimée', async () => {
    db.answer('advertisements.select', { data: { image_path: OLD_PATH } }, { data: [] });
    db.answer('advertisements.update', { data: [{ id: ID }] });

    const result = await registerAdImageAction({ adId: ID, path: PATH });

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.to('advertisements', 'update')[0]?.payload).toEqual({ image_path: PATH });
    expect(removed).toEqual([[OLD_PATH]]);
  });
});
