import { describe, expect, it } from 'vitest';
import { parseCodAb } from '../lib/cod-ab.mjs';
import {
  excelSerialToIsoDate,
  normalizeName,
  searchKey,
  sqlNumber,
  sqlText,
} from '../lib/normalize.mjs';

const HEADER_1 = [
  'adm1_name',
  'adm1_name1',
  'lang1',
  'adm1_pcode',
  'center_lat',
  'center_lon',
  'version',
  'valid_on',
];
const HEADER_2 = [
  'adm2_name',
  'adm2_pcode',
  'adm1_pcode',
  'center_lat',
  'center_lon',
  'version',
  'valid_on',
];

function sheets(overrides: Record<string, string[][]> = {}) {
  return {
    sen_admin1: [
      HEADER_1,
      ['Dakar', 'Dakar (ar)', 'ar', 'SN01', '14.7', '-17.2', 'v02', '45432'],
      ['  Kédougou ', '', '', 'SN11', '12.5', '-12.1', 'v02', '45432'],
    ],
    sen_admin2: [
      HEADER_2,
      ['Dakar', 'SN0101', 'SN01', '14.71101117', '-17.45951477', 'v02', '45432'],
      ['Salémata', 'SN1101', 'SN11', '12.6', '-12.8', 'v02', '45432'],
    ],
    ...overrides,
  };
}

const LEVELS = [
  { sourceLevel: 1, code: 'region' },
  { sourceLevel: 2, code: 'departement' },
];

describe('parseCodAb : tableaux COD-AB d’OCHA', () => {
  it('lit chaque niveau, relie chaque unité à son parent et normalise les noms', () => {
    const { units, versions, validOn } = parseCodAb(sheets(), { iso3: 'SEN', levels: LEVELS });
    expect(units.map((unit) => [unit.level, unit.code, unit.parent, unit.name])).toEqual([
      ['region', 'SN01', null, 'Dakar'],
      ['region', 'SN11', null, 'Kédougou'],
      ['departement', 'SN0101', 'SN01', 'Dakar'],
      ['departement', 'SN1101', 'SN11', 'Salémata'],
    ]);
    expect(versions).toEqual(['v02']);
    expect(validOn).toEqual(['2024-05-20']);
  });

  it('arrondit les centres à six décimales et reprend les noms de langue connue', () => {
    const { units } = parseCodAb(sheets(), { iso3: 'SEN', levels: LEVELS });
    expect(units[2]).toMatchObject({ lat: 14.711011, lon: -17.459515 });
    expect(units[0]?.translations).toEqual({ ar: 'Dakar (ar)' });
    expect(units[1]?.translations).toEqual({});
  });

  it('ignore une langue hors des cinq de l’interface', () => {
    const data = sheets({
      sen_admin1: [
        HEADER_1,
        ['Dakar', 'Dakar (wo)', 'wo', 'SN01', '14.7', '-17.2', 'v02', '45432'],
      ],
    });
    expect(parseCodAb(data, { iso3: 'SEN', levels: [LEVELS[0]!] }).units[0]?.translations).toEqual(
      {},
    );
  });

  it('refuse une feuille absente, une colonne absente, une ligne incomplète et une coordonnée invalide', () => {
    expect(() => parseCodAb({}, { iso3: 'SEN', levels: LEVELS })).toThrow(/sen_admin1/);
    expect(() =>
      parseCodAb({ sen_admin1: [['adm1_name'], ['Dakar']] }, { iso3: 'SEN', levels: [LEVELS[0]!] }),
    ).toThrow(/Colonne/);
    expect(() =>
      parseCodAb(
        sheets({ sen_admin1: [HEADER_1, ['', '', '', 'SN01', '14.7', '-17.2', 'v02', '45432']] }),
        { iso3: 'SEN', levels: [LEVELS[0]!] },
      ),
    ).toThrow(/incomplète/);
    expect(() =>
      parseCodAb(
        sheets({
          sen_admin1: [HEADER_1, ['Dakar', '', '', 'SN01', '99', '-17.2', 'v02', '45432']],
        }),
        { iso3: 'SEN', levels: [LEVELS[0]!] },
      ),
    ).toThrow(/center_lat/);
    expect(() =>
      parseCodAb(
        sheets({ sen_admin1: [HEADER_1, ['Dakar', '', '', 'SN01', '', '-17.2', 'v02', '45432']] }),
        { iso3: 'SEN', levels: [LEVELS[0]!] },
      ),
    ).toThrow(/center_lat/);
  });
});

describe('parseCodAb : anciens modèles, centres absents, noms de repli et doublons', () => {
  const PROVINCES = [
    { sourceLevel: 1, code: 'province' },
    { sourceLevel: 2, code: 'district' },
  ];
  const legacySheets = () => ({
    Gazetteer_ADM1: [
      ['ADM1_EN', 'ADM1_FR', 'ADM1_PCODE'],
      ['Kigali City', 'Ville de Kigali', 'RW01'],
    ],
    Gazetteer_ADM2: [
      ['ADM1_PCODE', 'ADM2_EN', 'ADM2_PCODE'],
      ['RW01', 'Gasabo', 'RW0101'],
      // Les anciens classeurs répètent l'unité : la même ligne deux fois ne donne qu'une unité.
      ['RW01', 'Gasabo', 'RW0101'],
      ['RW01', 'Kicukiro', 'RW0102'],
    ],
  });

  it('modèle « legacy » : feuilles repérées par « ADM<N> », colonnes ADM<N>_EN / ADM<N>_PCODE, unité répétée lue une fois', () => {
    const result = parseCodAb(legacySheets(), {
      iso3: 'RWA',
      template: 'legacy',
      levels: PROVINCES,
    });
    expect(result.units.map((unit) => [unit.level, unit.code, unit.parent, unit.name])).toEqual([
      ['province', 'RW01', null, 'Kigali City'],
      ['district', 'RW0101', 'RW01', 'Gasabo'],
      ['district', 'RW0102', 'RW01', 'Kicukiro'],
    ]);
    // Nom français de l'ancien modèle : repris comme traduction.
    expect(result.units[0]?.translations).toEqual({ fr: 'Ville de Kigali' });
    // Ni centre, ni version, ni date dans ce modèle : la configuration du pays les fournit.
    expect(result.units.every((unit) => unit.lat === null && unit.lon === null)).toBe(true);
    expect(result.withoutCenter).toBe(3);
    expect(result.versions).toEqual([]);
    expect(result.validOn).toEqual([]);
  });

  it('modèle « legacy » : refuse une feuille ambiguë ou absente', () => {
    const ambiguous = {
      ...legacySheets(),
      Autre_ADM1_copie: [
        ['ADM1_EN', 'ADM1_PCODE'],
        ['X', 'RW09'],
      ],
    };
    expect(() =>
      parseCodAb(ambiguous, { iso3: 'RWA', template: 'legacy', levels: PROVINCES }),
    ).toThrow(/ambiguë/);
    expect(() =>
      parseCodAb(
        { Gazetteer_ADM1: legacySheets().Gazetteer_ADM1 },
        {
          iso3: 'RWA',
          template: 'legacy',
          levels: PROVINCES,
        },
      ),
    ).toThrow(/introuvable/);
  });

  it('nom absent de la colonne principale : repris dans la première autre langue renseignée (cas du Cameroun)', () => {
    const data = {
      cmr_admin1: [
        ['adm1_name', 'adm1_name1', 'lang1', 'adm1_pcode'],
        ['', 'Centre', 'fr', 'CM01'],
      ],
    };
    const { units } = parseCodAb(data, {
      iso3: 'CMR',
      levels: [{ sourceLevel: 1, code: 'region' }],
    });
    expect(units[0]).toMatchObject({ name: 'Centre', translations: {} });
  });

  it('refuse deux noms différents pour un même code', () => {
    const data = {
      cmr_admin1: [
        ['adm1_name', 'adm1_pcode'],
        ['Centre', 'CM01'],
        ['Littoral', 'CM01'],
      ],
    };
    expect(() =>
      parseCodAb(data, { iso3: 'CMR', levels: [{ sourceLevel: 1, code: 'region' }] }),
    ).toThrow(/Deux noms/);
  });

  it('centre : absent des deux colonnes = permis (null), mais renseigné d’un seul côté = refusé', () => {
    const noCenter = {
      gab_admin1: [
        ['adm1_name', 'adm1_pcode'],
        ['Estuaire', 'GA01'],
      ],
    };
    const result = parseCodAb(noCenter, {
      iso3: 'GAB',
      levels: [{ sourceLevel: 1, code: 'province' }],
    });
    expect(result.units[0]).toMatchObject({ lat: null, lon: null });
    expect(result.withoutCenter).toBe(1);

    const half = {
      gab_admin1: [
        ['adm1_name', 'adm1_pcode', 'center_lat', 'center_lon'],
        ['Estuaire', 'GA01', '0.4', ''],
      ],
    };
    expect(() =>
      parseCodAb(half, { iso3: 'GAB', levels: [{ sourceLevel: 1, code: 'province' }] }),
    ).toThrow(/Centre incomplet/);
  });
});

describe('fonctions de normalisation', () => {
  it('normalizeName : NFC et espaces superflus, accents conservés', () => {
    expect(normalizeName('  Saint   Louis ')).toBe('Saint Louis');
    expect(normalizeName('Kedougou'.replace('e', 'é'))).toBe('Kédougou');
  });

  it('searchKey : minuscules, sans accents ni ponctuation, apostrophes et tirets unifiés', () => {
    expect(searchKey('Saint-Louis')).toBe('saint louis');
    expect(searchKey('N’Dioum')).toBe(searchKey("N'Dioum"));
    expect(searchKey('Kédougou')).toBe('kedougou');
  });

  it('excelSerialToIsoDate : numéro de série Excel vers date ISO, et refus des valeurs absurdes', () => {
    expect(excelSerialToIsoDate('45432')).toBe('2024-05-20');
    expect(() => excelSerialToIsoDate('')).toThrow();
    expect(() => excelSerialToIsoDate('abc')).toThrow();
  });

  it('sqlText double les apostrophes et refuse les caractères de contrôle ; sqlNumber refuse le non-numérique', () => {
    expect(sqlText("N'Dioum")).toBe("'N''Dioum'");
    expect(() => sqlText('a\u0000b')).toThrow();
    expect(sqlNumber(-17.4467)).toBe('-17.4467');
    expect(() => sqlNumber(Number.NaN)).toThrow();
    expect(() => sqlNumber('12' as unknown as number)).toThrow();
  });
});
