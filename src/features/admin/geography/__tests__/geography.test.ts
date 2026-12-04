import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from '../../__tests__/fake-db';

// Géographie (prompt 22) : validation, corrections et ajouts. La base vérifie la hiérarchie et journalise (pgTAP 36).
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

const refreshGeography = vi.hoisted(() => vi.fn());
vi.mock('../services/refresh', () => ({ refreshGeography }));

const { countryNamesSchema, levelSchema, newUnitSchema, parseUnitFilters } = await import('../schemas/geography');
const { setCountryStatusAction } = await import('../actions/update-country');
const { saveLevelAction, createUnitAction, saveUnitAction } = await import('../actions/update-areas');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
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
describe('validation', () => {
  const level = { countryId: ID, levelId: ID, hierarchyLevel: null, isRequired: false };

  it('les cinq noms d’un pays sont obligatoires', () => {
    const names = { fr: 'Sénégal', en: 'Senegal', es: 'Senegal', pt: 'Senegal' };
    expect(countryNamesSchema.safeParse({ countryId: ID, names }).success).toBe(false);
    expect(countryNamesSchema.safeParse({ countryId: ID, names: { ...names, ar: 'السنغال' } }).success).toBe(true);
  });

  it('un niveau garde au moins un libellé, dans une langue connue', () => {
    expect(levelSchema.safeParse({ ...level, labels: {} }).success).toBe(false);
    expect(levelSchema.safeParse({ ...level, labels: { wo: 'Diiwaan' } }).success).toBe(false);
    expect(levelSchema.safeParse({ ...level, labels: { fr: 'Région' } }).success).toBe(true);
  });

  it('un nom de zone sans texte ou avec un caractère de contrôle est refusé', () => {
    const unit = { countryId: ID, parentId: null, levelId: ID };
    expect(newUnitSchema.safeParse({ ...unit, name: '   ' }).success).toBe(false);
    expect(newUnitSchema.safeParse({ ...unit, name: 'Da\u0007kar' }).success).toBe(false);
    expect(newUnitSchema.safeParse({ ...unit, name: ' Dakar ' }).data?.name).toBe('Dakar');
  });

  it('les filtres d’adresse invalides sont ignorés', () => {
    expect(parseUnitFilters({ level: 'x', parent: '1 or 1=1', page: '-3', q: '  Pikine ' })).toEqual({
      q: 'Pikine',
      level: undefined,
      parent: undefined,
      page: 1,
    });
  });
});

describe('écritures', () => {
  it('fermer un pays le désactive sans rien supprimer, et rafraîchit les listes publiques', async () => {
    db.answer('countries.update', { data: [{ id: ID }] });

    const result = await setCountryStatusAction({ countryId: ID, active: false });

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.to('countries', 'update')[0]?.payload).toEqual({ is_active: false });
    expect(db.calls.filter((call) => call.op === 'delete')).toEqual([]);
    expect(refreshGeography).toHaveBeenCalledTimes(1);
  });

  it('une correspondance déjà prise par un autre niveau est expliquée', async () => {
    db.answer('country_admin_levels.update', { error: { code: '23505' } });

    const result = await saveLevelAction({
      countryId: ID,
      levelId: ID,
      labels: { fr: 'Région' },
      hierarchyLevel: 'region',
      isRequired: true,
    });

    expect(result).toEqual({ ok: true, data: { outcome: 'hierarchy_taken' } });
    expect(refreshGeography).not.toHaveBeenCalled();
  });

  it('une zone ajoutée à la main porte sa source et la date', async () => {
    await createUnitAction({ countryId: ID, parentId: null, levelId: ID, name: 'Keur Essai' });

    expect(db.to('administrative_regions', 'insert')[0]?.payload).toMatchObject({
      name: 'Keur Essai',
      source: 'administration',
      data_version: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it('corriger une zone d’un autre pays que celui annoncé ne change rien', async () => {
    db.answer('administrative_regions.update', { data: [] });

    const result = await saveUnitAction({ countryId: ID, unitId: OTHER, name: 'Dakar', active: true });

    expect(result).toEqual({ ok: true, data: { outcome: 'not_found' } });
    expect(db.to('administrative_regions', 'update')[0]?.filters).toEqual([
      ['eq', 'id', OTHER],
      ['eq', 'country_id', ID],
    ]);
  });
});
