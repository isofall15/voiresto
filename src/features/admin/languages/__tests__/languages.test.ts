import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from '../../__tests__/fake-db';

// Langues (prompt 22) : avancement des traductions et activation. Le français ne se désactive jamais.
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

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidateTag, unstable_cache: (load: unknown) => load }));
vi.mock('@/lib/platform/public-settings', () => ({ PUBLIC_SETTINGS_TAG: 'public-settings' }));

const { completeness } = await import('../services/completeness');
const { listLanguages } = await import('../queries/get-languages');
const { setLanguageAction } = await import('../actions/set-language');

const OTHER = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: OTHER,
    roles: ['admin'],
    supabase: db.client,
  }));
});
describe('avancement d’une traduction', () => {
  it('compte les textes absents ou vides et n’annonce 100 % que si rien ne manque', () => {
    const reference = { a: 'Un', b: { c: 'Deux', d: 'Trois' } };
    expect(completeness(reference, { a: 'One', b: { c: '  ' } })).toEqual({
      total: 3,
      translated: 1,
      percent: 33,
      missing: ['b.c', 'b.d'],
    });
    expect(completeness(reference, reference).percent).toBe(100);
  });

  it('liste les cinq langues avec leur état, le français toujours complet et actif', async () => {
    db.answer('platform_settings.select', { data: { value: ['pt', 'fr'] } });

    const languages = await listLanguages(db.client as never);

    expect(languages.map((language) => [language.locale, language.enabled])).toEqual([
      ['fr', true],
      ['en', true],
      ['es', true],
      ['pt', false],
      ['ar', true],
    ]);
    expect(languages[0]).toMatchObject({ percent: 100, missing: [] });
  });
});

describe('activation d’une langue', () => {
  it('ajoute la langue à la liste des désactivées et rafraîchit le site', async () => {
    db.answer('platform_settings.select', { data: { value: ['ar'] } });
    db.answer('platform_settings.update', { data: [{ key: 'languages.disabled' }] });

    await setLanguageAction({ locale: 'es', enabled: false });

    expect(db.to('platform_settings', 'update')[0]?.payload).toEqual({ value: ['es', 'ar'] });
    expect(revalidateTag).toHaveBeenCalledWith('public-settings', { expire: 0 });
  });

  it('réactiver retire la langue ; sans ligne existante, elle est créée comme paramètre ordinaire', async () => {
    db.answer('platform_settings.select', { data: null });
    db.answer('platform_settings.update', { data: [] });

    await setLanguageAction({ locale: 'en', enabled: true });

    expect(db.to('platform_settings', 'insert')[0]?.payload).toEqual({
      key: 'languages.disabled',
      value: [],
      is_sensitive: false,
    });
  });

  it('le français ne se désactive pas', async () => {
    const result = await setLanguageAction({ locale: 'fr' as 'en', enabled: false });
    expect(result.ok ? 'OK' : result.error.code).toBe('VALIDATION');
    expect(db.calls).toEqual([]);
  });
});
