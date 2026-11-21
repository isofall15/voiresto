import { describe, expect, it } from 'vitest';
import {
  MANUAL_LOCALITY_MAX,
  createGeoChainSchema,
  geoSelectionSchema,
  normalizeManualLocality,
  validateLocationSchema,
} from '../schemas/geography';
import type { GeoChainContext } from '../types/geography';

const COUNTRY = '4a1f0000-0000-4000-8000-000000000001';
const OTHER_COUNTRY = '4a1f0000-0000-4000-8000-000000000002';
const REGION = '4a1f0000-0000-4000-8000-0000000000a1';
const DEPARTMENT = '4a1f0000-0000-4000-8000-0000000000a2';
const OTHER_DEPARTMENT = '4a1f0000-0000-4000-8000-0000000000a3';
const L1 = '4a1f0000-0000-4000-8000-0000000000b1';
const L2 = '4a1f0000-0000-4000-8000-0000000000b2';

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
      isRequired: false,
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

const issues = (input: unknown) => {
  const result = createGeoChainSchema(context).safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join('.')}:${issue.message}`);
};

describe('geoSelectionSchema : structure du choix', () => {
  it('accepte un choix valable et normalise la localité saisie', () => {
    const parsed = geoSelectionSchema.parse({
      countryId: COUNTRY.toUpperCase(),
      unitIds: [REGION],
      manualLocality: '  Keur   Moussa ',
    });
    expect(parsed).toEqual({
      countryId: COUNTRY,
      unitIds: [REGION],
      manualLocality: 'Keur Moussa',
    });
  });

  it.each([undefined, null, ''])('localité absente (%s) : devient nulle', (manualLocality) => {
    const parsed = geoSelectionSchema.parse({ countryId: COUNTRY, unitIds: [], manualLocality });
    expect(parsed.manualLocality).toBeNull();
  });

  it('refuse un champ inattendu (schéma strict), un identifiant mal formé et trop d’unités', () => {
    expect(
      geoSelectionSchema.safeParse({ countryId: COUNTRY, unitIds: [], intrus: 1 }).success,
    ).toBe(false);
    expect(geoSelectionSchema.safeParse({ countryId: 'pas-un-uuid', unitIds: [] }).success).toBe(
      false,
    );
    expect(geoSelectionSchema.safeParse({ countryId: COUNTRY, unitIds: ['x'] }).success).toBe(
      false,
    );
    const eleven = Array.from({ length: 11 }, () => REGION);
    expect(geoSelectionSchema.safeParse({ countryId: COUNTRY, unitIds: eleven }).success).toBe(
      false,
    );
  });

  it.each([
    ['trop courte', 'a', 'too_short'],
    ['trop longue', 'a'.repeat(MANUAL_LOCALITY_MAX + 1), 'too_long'],
    ['avec un signe <', 'Keur <b>', 'invalid_characters'],
    ['avec un signe >', 'Keur >', 'invalid_characters'],
    ['avec un caractère de contrôle', 'Keur\u0007 Moussa', 'invalid_characters'],
  ])('localité saisie %s : refusée avec le code « %s »', (_label, value, code) => {
    const result = geoSelectionSchema.safeParse({
      countryId: COUNTRY,
      unitIds: [],
      manualLocality: value,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toContain(code);
  });

  it('normalizeManualLocality : forme NFC, espaces superflus supprimés', () => {
    expect(normalizeManualLocality('  Saint  Louis\t')).toBe('Saint Louis');
    expect(normalizeManualLocality('Kédougou')).toBe('Kédougou');
  });
});

describe('createGeoChainSchema : chaîne hiérarchique', () => {
  const base = { countryId: COUNTRY, manualLocality: null };

  it('accepte une chaîne cohérente, avec ou sans le niveau facultatif', () => {
    expect(issues({ ...base, unitIds: [REGION] })).toEqual([]);
    expect(issues({ ...base, unitIds: [REGION, DEPARTMENT] })).toEqual([]);
  });

  it('PARENT INCOHÉRENT : refusé, avec la position de l’unité fautive', () => {
    expect(issues({ ...base, unitIds: [REGION, OTHER_DEPARTMENT] })).toEqual([
      'unitIds.1:wrong_parent',
    ]);
  });

  it('PAYS INCORRECT : le pays choisi n’est pas celui lu en base', () => {
    expect(issues({ countryId: OTHER_COUNTRY, unitIds: [REGION], manualLocality: null })).toEqual([
      'unitIds:country_unknown',
    ]);
  });

  it('niveau obligatoire manquant : signalé sur la chaîne entière', () => {
    expect(issues({ ...base, unitIds: [] })).toEqual(['unitIds:required_level_missing']);
  });

  it('une erreur de structure est signalée avant toute vérification de contexte', () => {
    expect(createGeoChainSchema(context).safeParse({ countryId: 'x', unitIds: [] }).success).toBe(
      false,
    );
  });
});

describe('validateLocationSchema : chaîne et coordonnées GPS', () => {
  const valid = {
    countryId: COUNTRY,
    unitIds: [REGION],
    manualLocality: null,
    latitude: 14.6928,
    longitude: -17.4467,
  };

  it('accepte des coordonnées en nombre ou en texte décimal, arrondies à six décimales', () => {
    expect(
      validateLocationSchema.parse({ ...valid, latitude: '14.69281234', longitude: '-17.4467' }),
    ).toMatchObject({
      latitude: 14.692812,
      longitude: -17.4467,
    });
  });

  it.each([
    [{ latitude: 91 }, 'latitude'],
    [{ latitude: -90.0001 }, 'latitude'],
    [{ longitude: 180.5 }, 'longitude'],
    [{ longitude: '1e3' }, 'longitude'],
    [{ latitude: '' }, 'latitude'],
    [{ latitude: Number.NaN }, 'latitude'],
    [{ longitude: Number.POSITIVE_INFINITY }, 'longitude'],
  ])('coordonnées hors bornes ou invalides (%o) : refusées', (patch, field) => {
    const result = validateLocationSchema.safeParse({ ...valid, ...patch });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0])).toContain(field);
  });

  it('le point (0, 0) « Null Island » est refusé', () => {
    const result = validateLocationSchema.safeParse({ ...valid, latitude: 0, longitude: 0 });
    expect(result.error?.issues.map((issue) => issue.message)).toContain('null_island');
  });

  it('schéma strict : un champ inattendu (par exemple l’identifiant d’un restaurant) est refusé', () => {
    expect(validateLocationSchema.safeParse({ ...valid, restaurantId: COUNTRY }).success).toBe(
      false,
    );
  });
});
