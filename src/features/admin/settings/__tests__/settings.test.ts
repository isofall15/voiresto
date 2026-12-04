import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from '../../__tests__/fake-db';

// Paramètres de la plateforme (prompt 22) : bornes de validation et écriture. La base impose les mêmes règles et tient
// l'historique (pgTAP 36).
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

const { saveSettingSchema } = await import('../schemas/platform-settings');
const { saveSettingAction } = await import('../actions/save-setting');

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
describe('validation des paramètres', () => {
  it.each([
    ['rayon nul', { key: 'sponsored.radius_km', value: 0 }],
    ['rayon trop grand', { key: 'sponsored.radius_km', value: 101 }],
    ['rayon à virgule', { key: 'sponsored.radius_km', value: 2.5 }],
    ['plus de huit photos', { key: 'photos.max_per_restaurant', value: 9 }],
    ['aucun rappel', { key: 'reminders.days_before', value: [] }],
    ['quatre rappels', { key: 'reminders.days_before', value: [10, 7, 3, 1] }],
    ['rappel répété', { key: 'reminders.days_before', value: [3, 3] }],
    ['clé inconnue', { key: 'security.disable', value: true }],
    ['champ en trop', { key: 'sponsored.radius_km', value: 5, is_sensitive: false }],
  ])('%s : refusé', (_name, input) => {
    expect(saveSettingSchema.safeParse(input).success).toBe(false);
  });

  it('accepte les valeurs dans les bornes', () => {
    expect(saveSettingSchema.safeParse({ key: 'sponsored.radius_km', value: 100 }).success).toBe(true);
    expect(saveSettingSchema.safeParse({ key: 'reminders.days_before', value: [30, 1] }).success).toBe(true);
  });
});

describe('enregistrement', () => {
  it('met à jour la ligne existante, sans en créer une autre, et le journalise', async () => {
    db.answer('platform_settings.update', { data: [{ key: 'sponsored.radius_km' }] });

    const result = await saveSettingAction({ key: 'sponsored.radius_km', value: 8 });

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.to('platform_settings', 'update')[0]?.payload).toEqual({ value: 8 });
    expect(db.to('platform_settings', 'insert')).toEqual([]);
    expect(auditLog.mock.calls.at(-1)?.[0]).toMatchObject({ action: 'admin.setting_change', outcome: 'success' });
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('crée la ligne absente, marquée sensible ; le nombre de photos prend effet tout de suite', async () => {
    db.answer('platform_settings.update', { data: [] });

    await saveSettingAction({ key: 'photos.max_per_restaurant', value: 4 });

    expect(db.to('platform_settings', 'insert')[0]?.payload).toEqual({
      key: 'photos.max_per_restaurant',
      value: 4,
      is_sensitive: true,
    });
    expect(revalidateTag).toHaveBeenCalledWith('public-settings', { expire: 0 });
  });

  it('une valeur refusée par la base devient une erreur de saisie, sans détail technique', async () => {
    db.answer('platform_settings.update', { error: { code: '23514', message: 'contrainte interne' } });

    const result = await saveSettingAction({ key: 'sponsored.radius_km', value: 8 });

    expect(result.ok ? 'OK' : result.error.code).toBe('VALIDATION');
    expect(JSON.stringify(result)).not.toContain('contrainte interne');
  });
});
