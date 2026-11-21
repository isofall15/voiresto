import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthenticatedError } from '@/lib/security/errors';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, RATE_LIMIT_RULES, type RateLimiter } from '@/lib/security/rate-limit';
import type { GeoChainContext } from '../types/geography';

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_geo',
    ip: '41.82.10.5',
    ipHash: 'e'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

const requireUser = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser,
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn(async () => true) }));

const loadGeoChainContext = vi.fn();
vi.mock('../queries/geography-reads', () => ({ loadGeoChainContext }));

const { validateLocationAction } = await import('../actions/validate-location');

const COUNTRY = '4a1f0000-0000-4000-8000-000000000001';
const REGION = '4a1f0000-0000-4000-8000-0000000000a1';
const DEPARTMENT = '4a1f0000-0000-4000-8000-0000000000a2';
const OTHER_DEPARTMENT = '4a1f0000-0000-4000-8000-0000000000a3';
const L1 = '4a1f0000-0000-4000-8000-0000000000b1';
const L2 = '4a1f0000-0000-4000-8000-0000000000b2';
const SENEGAL = { west: -17.536, south: 12.328, east: -11.382, north: 16.679 };

const context: GeoChainContext = {
  country: { id: COUNTRY },
  levels: [
    {
      id: L1,
      countryId: COUNTRY,
      depth: 1,
      code: 'region',
      hierarchyLevel: 'region',
      isRequired: true,
    },
    {
      id: L2,
      countryId: COUNTRY,
      depth: 2,
      code: 'departement',
      hierarchyLevel: 'department',
      isRequired: true,
    },
  ],
  units: [
    { id: REGION, countryId: COUNTRY, parentId: null, levelId: L1, isActive: true },
    { id: DEPARTMENT, countryId: COUNTRY, parentId: REGION, levelId: L2, isActive: true },
    {
      id: OTHER_DEPARTMENT,
      countryId: COUNTRY,
      parentId: '4a1f0000-0000-4000-8000-0000000000ff',
      levelId: L2,
      isActive: true,
    },
  ],
};

const valid = {
  countryId: COUNTRY,
  unitIds: [REGION, DEPARTMENT],
  manualLocality: null,
  latitude: 14.6928,
  longitude: -17.4467,
};

let logged: LogEntry[];
beforeEach(() => {
  limiter = new MemoryRateLimiter();
  requireUser
    .mockReset()
    .mockResolvedValue({ userId: USER_ID, roles: ['restaurateur'], supabase: {} });
  loadGeoChainContext.mockReset().mockResolvedValue({ context, bounds: SENEGAL });
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});
afterEach(() => {
  // La position d'un restaurant n'est jamais écrite dans les journaux du serveur.
  expect(JSON.stringify(logged)).not.toContain('14.6928');
  setLogSink();
});

describe('validateLocationAction : validation serveur d’un emplacement', () => {
  it('une chaîne cohérente et un point dans le pays : valable, sans avertissement', async () => {
    expect(await validateLocationAction(valid)).toEqual({
      ok: true,
      data: { warnings: [], manualLocalityFlagged: false },
    });
    // Les identifiants du navigateur sont passés comme paramètres au lecteur, qui relit l'état courant de la base.
    expect(loadGeoChainContext).toHaveBeenCalledWith(COUNTRY, [REGION, DEPARTMENT]);
  });

  it('point hors du pays : AVERTISSEMENT, jamais un refus', async () => {
    const result = await validateLocationAction({ ...valid, latitude: 48.8566, longitude: 2.3522 });
    expect(result).toEqual({
      ok: true,
      data: { warnings: ['outside_country'], manualLocalityFlagged: false },
    });
  });

  it('latitude et longitude inversées : avertissement dédié', async () => {
    const result = await validateLocationAction({
      ...valid,
      latitude: -17.4467,
      longitude: 14.6928,
    });
    expect(result.ok && result.data.warnings).toEqual(['outside_country', 'maybe_swapped']);
  });

  it('pays sans emprise connue : aucun avertissement', async () => {
    loadGeoChainContext.mockResolvedValue({ context, bounds: null });
    const result = await validateLocationAction({ ...valid, latitude: 48.8566, longitude: 2.3522 });
    expect(result.ok && result.data.warnings).toEqual([]);
  });

  it('localité saisie à la main : acceptée et marquée pour la modération', async () => {
    const result = await validateLocationAction({ ...valid, manualLocality: '  Keur  Moussa ' });
    expect(result).toEqual({ ok: true, data: { warnings: [], manualLocalityFlagged: true } });
  });

  it('PARENT INCOHÉRENT : erreur de validation avec le code et la position de l’unité fautive', async () => {
    const result = await validateLocationAction({ ...valid, unitIds: [REGION, OTHER_DEPARTMENT] });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { 'unitIds.1': ['wrong_parent'] } },
    });
  });

  it('niveau obligatoire manquant : erreur rattachée au champ du niveau', async () => {
    const result = await validateLocationAction({ ...valid, unitIds: [REGION] });
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'VALIDATION',
        fieldErrors: { 'level.departement': ['required_level_missing'] },
      },
    });
  });

  it('PAYS INCORRECT : pays inexistant', async () => {
    loadGeoChainContext.mockResolvedValue({ context: { ...context, country: null }, bounds: null });
    const result = await validateLocationAction(valid);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { countryId: ['country_unknown'] } },
    });
  });

  it.each([
    ['latitude hors bornes', { latitude: 91 }, 'latitude'],
    ['longitude hors bornes', { longitude: -181 }, 'longitude'],
    ['coordonnée en notation scientifique', { latitude: '1e1' }, 'latitude'],
    ['point (0, 0)', { latitude: 0, longitude: 0 }, 'latitude'],
    ['champ inattendu', { restaurantId: COUNTRY }, '_'],
    ['identifiant de pays mal formé', { countryId: 'abc' }, 'countryId'],
  ])(
    'entrée invalide (%s) : refusée par le schéma strict, aucune lecture en base',
    async (_label, patch, field) => {
      const result = await validateLocationAction({ ...valid, ...patch } as never);
      expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
      expect(
        Object.keys((result as { error: { fieldErrors: object } }).error.fieldErrors),
      ).toContain(field);
      expect(loadGeoChainContext).not.toHaveBeenCalled();
    },
  );

  it('sans compte connecté : refusé, aucune lecture en base', async () => {
    requireUser.mockRejectedValue(new UnauthenticatedError());
    const result = await validateLocationAction(valid);
    expect(result).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(loadGeoChainContext).not.toHaveBeenCalled();
  });

  it('limitation de débit des actions d’écriture : la soixante et unième validation de la minute est refusée', async () => {
    for (let index = 0; index < RATE_LIMIT_RULES.write.limit; index++)
      await validateLocationAction(valid);
    const result = await validateLocationAction(valid);
    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
  });

  it('une panne de lecture donne une erreur générique, sans détail technique', async () => {
    loadGeoChainContext.mockRejectedValue(new Error('Lecture du pays impossible (code 57014)'));
    const result = await validateLocationAction(valid);
    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain('57014');
  });
});
