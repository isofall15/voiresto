import { describe, expect, it } from 'vitest';
import { latitudeSchema, longitudeSchema } from '@/lib/validation/coordinates';
import { manualLocalitySchema } from '../schemas/geography';
import {
  formatCoordinate,
  geolocationErrorKey,
  isNullIsland,
  manualLocalityProblem,
  parseCoordinate,
} from '../services/client-rules';
import { pointErrorCode, selectErrorCode } from '../services/error-codes';
import { localizedLevelLabel, localizedName, sortByName } from '../services/localize';
import { BOUNDS_MARGIN_DEGREES, checkPointPlausibility } from '../services/plausibility';

// Emprise du Sénégal (Natural Earth 1:50m, arrondie vers l'extérieur) : voir scripts/geo/data/country-bounds.json.
const SENEGAL = { west: -17.536, south: 12.328, east: -11.382, north: 16.679 };

describe('checkPointPlausibility : avertissements, jamais un refus', () => {
  it('un point dans le pays : rien à signaler (Dakar, Saint-Louis, Kédougou)', () => {
    for (const [latitude, longitude] of [
      [14.6928, -17.4467],
      [16.0179, -16.4896],
      [12.5605, -12.1747],
    ] as const) {
      expect(checkPointPlausibility({ latitude, longitude }, SENEGAL)).toEqual([]);
    }
  });

  it('un point proche d’une frontière reste accepté (marge de tolérance)', () => {
    const justOutside = { latitude: 14.7, longitude: SENEGAL.west - BOUNDS_MARGIN_DEGREES + 0.01 };
    expect(checkPointPlausibility(justOutside, SENEGAL)).toEqual([]);
  });

  it('un point manifestement hors du pays : « outside_country »', () => {
    expect(checkPointPlausibility({ latitude: 48.8566, longitude: 2.3522 }, SENEGAL)).toEqual([
      'outside_country',
    ]);
    expect(checkPointPlausibility({ latitude: -33.9, longitude: 18.4 }, SENEGAL)).toEqual([
      'outside_country',
    ]);
  });

  it('latitude et longitude INVERSÉES : « maybe_swapped » en plus', () => {
    // Dakar saisi à l'envers : latitude -17.4467, longitude 14.6928.
    expect(checkPointPlausibility({ latitude: -17.4467, longitude: 14.6928 }, SENEGAL)).toEqual([
      'outside_country',
      'maybe_swapped',
    ]);
  });

  it('une longitude hors de l’intervalle d’une latitude ne peut pas être une inversion', () => {
    expect(checkPointPlausibility({ latitude: 14.6, longitude: -120 }, SENEGAL)).toEqual([
      'outside_country',
    ]);
  });

  it('sans emprise connue pour le pays, aucun contrôle n’est possible', () => {
    expect(checkPointPlausibility({ latitude: 48.8566, longitude: 2.3522 }, null)).toEqual([]);
  });
});

describe('client-rules : règles de saisie du navigateur', () => {
  it.each([
    ['14.6928', 90, 14.6928],
    ['  -17.4467 ', 180, -17.4467],
    ['14,6928', 90, 14.6928],
    ['90', 90, 90],
    ['-180', 180, -180],
    ['14.12345678', 90, 14.123457],
  ] as const)('parseCoordinate(%j, %i) lit %d', (text, limit, expected) => {
    expect(parseCoordinate(text, limit)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['', 'required'],
    ['   ', 'required'],
    ['abc', 'invalid_decimal'],
    ['1e3', 'invalid_decimal'],
    ['1.2.3', 'invalid_decimal'],
    ['.5', 'invalid_decimal'],
    ['91', 'out_of_range'],
    ['-90.5', 'out_of_range'],
  ] as const)('parseCoordinate(%j, 90) refuse : %s', (text, problem) => {
    expect(parseCoordinate(text, 90)).toEqual({ ok: false, problem });
  });

  it('isNullIsland, formatCoordinate, geolocationErrorKey', () => {
    expect(isNullIsland(0, 0)).toBe(true);
    expect(isNullIsland(0, 1)).toBe(false);
    expect(formatCoordinate(14.69280001)).toBe('14.6928');
    expect(formatCoordinate(-17.446700123)).toBe('-17.4467');
    expect(geolocationErrorKey(1)).toBe('denied');
    expect(geolocationErrorKey(2)).toBe('unavailable');
    expect(geolocationErrorKey(3)).toBe('timeout');
    expect(geolocationErrorKey(99)).toBe('unavailable');
  });

  // PARITÉ : le navigateur (règles sans Zod) et le serveur (Zod) donnent le même verdict. Le serveur reste la référence ;
  // ce test garantit que le confort de saisie ne ment pas.
  it.each([
    '14.6928',
    '-17.4467',
    '90',
    '-90',
    '90.0001',
    '0',
    '',
    'abc',
    '1e3',
    '12.',
    '.5',
    '--1',
    '+5',
    '100',
    '180',
    '-180.1',
    '12345',
  ])('parité avec le schéma serveur des coordonnées pour « %s »', (text) => {
    const latitude = parseCoordinate(text, 90);
    const server = latitudeSchema.safeParse(text);
    expect(latitude.ok, `latitude « ${text} »`).toBe(server.success);
    if (latitude.ok && server.success) expect(latitude.value).toBe(server.data);

    const longitude = parseCoordinate(text, 180);
    const serverLongitude = longitudeSchema.safeParse(text);
    expect(longitude.ok, `longitude « ${text} »`).toBe(serverLongitude.success);
  });

  it.each([
    '',
    'a',
    'Dakar',
    'Keur  Moussa',
    'x'.repeat(120),
    'x'.repeat(121),
    'Keur <b>',
    'Keur >',
    'Ke\u0007ur',
    '  ab  ',
  ])('parité avec le schéma serveur de la localité saisie pour « %s »', (text) => {
    // Le champ vide est valable côté navigateur (saisie facultative) ; côté serveur, le vide est ramené à « absent » AVANT le schéma.
    if (text.trim() === '') {
      expect(manualLocalityProblem(text)).toBeNull();
      return;
    }
    const client = manualLocalityProblem(text);
    const server = manualLocalitySchema.safeParse(text);
    expect(client === null, `verdict pour « ${text} »`).toBe(server.success);
    if (client !== null)
      expect(server.error?.issues.map((issue) => issue.message)).toContain(client);
  });
});

describe('error-codes : codes affichables', () => {
  it('selectErrorCode : un code connu est conservé, un code inattendu devient « unit_unknown »', () => {
    expect(selectErrorCode('wrong_parent')).toBe('wrong_parent');
    expect(selectErrorCode('too_short')).toBe('too_short');
    expect(selectErrorCode('invalid_format')).toBe('unit_unknown');
    expect(selectErrorCode(undefined)).toBeUndefined();
  });

  it('pointErrorCode : les bornes de Zod deviennent « hors bornes » propres à la latitude ou à la longitude', () => {
    expect(pointErrorCode('latitude', 'too_big')).toBe('out_of_range_latitude');
    expect(pointErrorCode('longitude', 'too_small')).toBe('out_of_range_longitude');
    expect(pointErrorCode('latitude', 'null_island')).toBe('null_island');
    expect(pointErrorCode('latitude', 'inconnu')).toBe('invalid_decimal');
    expect(pointErrorCode('longitude', undefined)).toBeUndefined();
  });
});

describe('localize : noms et libellés', () => {
  it('localizedName : traduction si elle existe, sinon nom officiel ; valeurs inattendues ignorées', () => {
    expect(localizedName('Dakar', { ar: 'داكار' }, 'ar')).toBe('داكار');
    expect(localizedName('Dakar', { ar: 'داكار' }, 'en')).toBe('Dakar');
    expect(localizedName('Dakar', { en: '  ' }, 'en')).toBe('Dakar');
    expect(localizedName('Dakar', { en: 12 }, 'en')).toBe('Dakar');
    expect(localizedName('Dakar', null, 'fr')).toBe('Dakar');
  });

  it('localizedLevelLabel : langue de la page, puis langue officielle du pays, puis première langue renseignée', () => {
    expect(localizedLevelLabel({ fr: 'Région', en: 'Region' }, 'en', 'fr')).toBe('Region');
    expect(localizedLevelLabel({ fr: 'Région' }, 'ar', 'fr')).toBe('Région');
    expect(localizedLevelLabel({ pt: 'Região' }, 'ar', 'fr')).toBe('Região');
    expect(localizedLevelLabel({}, 'fr', 'fr')).toBe('');
    expect(localizedLevelLabel(null, 'fr', 'fr')).toBe('');
  });

  it('sortByName : ordre alphabétique de la langue, accents compris, sans modifier la liste d’origine', () => {
    const items = [{ name: 'Thiès' }, { name: 'Dakar' }, { name: 'Éloigné' }, { name: 'Diourbel' }];
    expect(sortByName(items, 'fr').map((item) => item.name)).toEqual([
      'Dakar',
      'Diourbel',
      'Éloigné',
      'Thiès',
    ]);
    expect(items[0]?.name).toBe('Thiès');
  });
});
