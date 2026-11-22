import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDataset, formatDataset } from '../build.mjs';
import {
  boundingBox,
  boundsForCountries,
  generateBoundsSeed,
  readCountryCodes,
} from '../build-country-bounds.mjs';
import { readCountryBounds, readDataset } from '../check-quality.mjs';
import { ALLOWED_HOSTS, assertAllowedUrl, fetchVerified, sha256 } from '../lib/download.mjs';
import { generateCountrySeed } from '../lib/seed-sql.mjs';
import { makeXlsx } from './helpers/make-zip';

const root = path.join(__dirname, '..', '..', '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

const config = {
  iso2: 'SN',
  iso3: 'SEN',
  source: {
    kind: 'cod-ab',
    name: 'Source d’essai',
    publisher: 'Éditeur d’essai',
    datasetPage: 'https://data.humdata.org/dataset/essai',
    downloadUrl: 'https://data.humdata.org/essai.xlsx',
    file: 'essai.xlsx',
    sha256: 'a'.repeat(64),
    licence: 'CC BY-IGO',
    licenceName: 'Licence d’essai',
    licenceUrl: 'http://example.test/licence',
    version: 'v02',
    retrievedOn: '2026-11-21',
  },
  levels: [
    {
      depth: 1,
      code: 'region',
      sourceLevel: 1,
      labels: { fr: 'Région' },
      hierarchyLevel: 'region',
      isRequired: true,
      expectedCount: 1,
    },
    {
      depth: 2,
      code: 'departement',
      sourceLevel: 2,
      labels: { fr: 'Département' },
      hierarchyLevel: 'department',
      isRequired: true,
      expectedCount: 1,
    },
    {
      depth: 3,
      code: 'commune',
      sourceLevel: null,
      labels: { fr: 'Commune' },
      hierarchyLevel: 'commune',
      isRequired: false,
      expectedCount: null,
      coverage: 'non importé',
    },
  ],
};

const workbook = () =>
  makeXlsx({
    sen_admin1: [
      ['adm1_name', 'adm1_pcode', 'center_lat', 'center_lon', 'version', 'valid_on'],
      ["N'Dakar", 'SN01', '14.7', '-17.2', 'v02', '45432'],
    ],
    sen_admin2: [
      ['adm2_name', 'adm2_pcode', 'adm1_pcode', 'center_lat', 'center_lon', 'version', 'valid_on'],
      ['Dakar', 'SN0101', 'SN01', '14.71', '-17.45', 'v02', '45432'],
    ],
  });

describe('buildDataset et formatDataset', () => {
  it('assemble niveaux, unités et provenance (date de validité lue dans le fichier source)', () => {
    const dataset = buildDataset(config, workbook());
    expect(dataset.source.validOn).toBe('2024-05-20');
    expect(dataset.levels.map((level) => level.code)).toEqual(['region', 'departement', 'commune']);
    expect(dataset.levels[2]?.coverage).toBe('non importé');
    expect(dataset.units.map((unit) => unit.code)).toEqual(['SN01', 'SN0101']);
  });

  it('MASQUE les unités nommées par la configuration (avec la raison) et refuse un code inconnu de la source', () => {
    const hidden = buildDataset(
      { ...config, hiddenUnits: { SN0101: 'Raison d’essai' } },
      workbook(),
    );
    expect(hidden.units.find((unit) => unit.code === 'SN0101')).toMatchObject({
      active: false,
      hiddenReason: 'Raison d’essai',
    });
    expect(hidden.units.find((unit) => unit.code === 'SN01')).not.toHaveProperty('active');

    expect(() => buildDataset({ ...config, hiddenUnits: { SN9999: 'x' } }, workbook())).toThrow(
      /Unité masquée inconnue/,
    );
  });

  it('refuse une version de la source différente de celle consignée', () => {
    const changed = { ...config, source: { ...config.source, version: 'v03' } };
    expect(() => buildDataset(changed, workbook())).toThrow(/Version de la source inattendue/);
  });

  it('formatDataset : une unité par ligne, JSON valable, identique après relecture', () => {
    const dataset = buildDataset(config, workbook());
    const text = formatDataset(dataset);
    expect(JSON.parse(text)).toEqual(dataset);
    expect(text.split('\n').filter((line) => line.startsWith('    {"level"'))).toHaveLength(2);
    expect(text.endsWith('\n')).toBe(true);
  });

  it('le fichier du Sénégal du dépôt est exactement ce que le formateur produit (aucune retouche à la main)', () => {
    expect(formatDataset(readDataset('SN'))).toBe(read('scripts/geo/data/sn.json'));
  });
});

describe('source sans centre, sans version ni date (anciens modèles)', () => {
  const bareWorkbook = () =>
    makeXlsx({
      sen_admin1: [
        ['adm1_name', 'adm1_pcode'],
        ["N'Dakar", 'SN01'],
      ],
      sen_admin2: [
        ['adm2_name', 'adm2_pcode', 'adm1_pcode'],
        ['Dakar', 'SN0101', 'SN01'],
      ],
    });
  const withDate = {
    ...config,
    source: { ...config.source, version: 'v1', validOn: '2022-01-01' },
  };

  it('la configuration fournit version et date ; le centre devient null dans les données ET dans la graine', () => {
    const dataset = buildDataset(withDate, bareWorkbook());
    expect(dataset.source).toMatchObject({ version: 'v1', validOn: '2022-01-01' });
    expect(dataset.units.map((unit) => [unit.lat, unit.lon])).toEqual([
      [null, null],
      [null, null],
    ]);
    expect(JSON.parse(formatDataset(dataset))).toEqual(dataset);
    const sql = generateCountrySeed(dataset);
    expect(sql).toContain("('SN01', null, 'N''Dakar', '{}', null, null, true)");
    expect(sql).toContain("('SN0101', 'SN01', 'Dakar', '{}', null, null, true)");
  });

  it('ARRÊTE l’import si ni le classeur ni la configuration ne donnent la date de validité', () => {
    expect(() => buildDataset(config, bareWorkbook())).toThrow(
      /Version et date de validité absentes/,
    );
  });

  it('arrête l’import si le classeur porte plusieurs versions ou plusieurs dates', () => {
    const twoVersions = makeXlsx({
      sen_admin1: [
        ['adm1_name', 'adm1_pcode', 'version', 'valid_on'],
        ['A', 'SN01', 'v02', '45432'],
        ['B', 'SN02', 'v03', '45432'],
      ],
      sen_admin2: [
        ['adm2_name', 'adm2_pcode', 'adm1_pcode'],
        ['C', 'SN0101', 'SN01'],
      ],
    });
    expect(() => buildDataset(config, twoVersions)).toThrow(/Version de la source inattendue/);
    const twoDates = makeXlsx({
      sen_admin1: [
        ['adm1_name', 'adm1_pcode', 'version', 'valid_on'],
        ['A', 'SN01', 'v02', '45432'],
        ['B', 'SN02', 'v02', '45433'],
      ],
      sen_admin2: [
        ['adm2_name', 'adm2_pcode', 'adm1_pcode'],
        ['C', 'SN0101', 'SN01'],
      ],
    });
    expect(() => buildDataset(config, twoDates)).toThrow(/Dates de validité multiples/);
  });
});

describe('generateCountrySeed : script de données de départ', () => {
  const dataset = buildDataset(config, workbook());
  const sql = generateCountrySeed(dataset);

  it('est idempotent : mise à jour sur conflit, clé pays + niveau + code, aucun doublon possible', () => {
    expect(sql).toContain('on conflict (country_id, depth) do update set');
    expect(sql).toContain(
      'on conflict (country_id, level_id, code) where code is not null do update set',
    );
  });

  it('une unité masquée est chargée INACTIVE ; les autres actives ; le rejeu respecte le fichier de données', () => {
    const hidden = generateCountrySeed(
      buildDataset({ ...config, hiddenUnits: { SN0101: 'Raison d’essai' } }, workbook()),
    );
    expect(hidden).toContain("('SN0101', 'SN01', 'Dakar', '{}', -17.45, 14.71, false)");
    expect(hidden).toContain("('SN01', null, 'N''Dakar', '{}', -17.2, 14.7, true)");
    expect(hidden).toContain('is_active = excluded.is_active');
    expect(sql).not.toContain('is_active = true');
  });

  it('cite la source, la licence, la version, la date et l’empreinte ; n’active jamais le pays', () => {
    expect(sql).toContain('-- Licence : Licence d’essai');
    expect(sql).toContain('empreinte SHA-256 du fichier : ' + 'a'.repeat(64));
    // L'activation du pays est une décision d'exploitation : le script ne l'écrit jamais.
    expect(sql).toContain(
      "L'activation du pays (countries.is_active) est une décision d'exploitation",
    );
    expect(sql).not.toMatch(/update public\.countries|insert into public\.countries/);
    expect(sql).not.toMatch(/is_active\s*=\s*true[^;]*countries/);
  });

  it('échappe les apostrophes, relie chaque niveau à celui du dessus, omet les niveaux sans données', () => {
    expect(sql).toContain("'N''Dakar'");
    expect(sql).toContain(
      "join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'region'",
    );
    expect(sql).not.toContain("l.code = 'commune' ");
    expect(sql.match(/^insert into public\.administrative_regions/gm)).toHaveLength(2);
  });

  it('les graines du dépôt correspondent exactement aux données versionnées (aucune retouche à la main)', () => {
    expect(read('supabase/seed/005_geography_sn.sql')).toBe(generateCountrySeed(readDataset('SN')));
    const bounds = readCountryBounds();
    expect(bounds).not.toBeNull();
    const countries = readCountryCodes(read('supabase/seed/002_countries.sql'));
    expect(read('supabase/seed/004_country_bounds.sql')).toBe(
      generateBoundsSeed(countries, bounds!.countries, bounds!.source),
    );
  });
});

describe('emprises des pays (Natural Earth)', () => {
  it('boundingBox : Polygon et MultiPolygon, arrondi vers l’EXTÉRIEUR à trois décimales', () => {
    expect(
      boundingBox({
        type: 'Polygon',
        coordinates: [
          [
            [-1.00049, 2.00051],
            [3.9999, 4.5],
            [0, 0],
          ],
        ],
      }),
    ).toEqual({
      west: -1.001,
      south: 0,
      east: 4,
      north: 4.5,
    });
    expect(
      boundingBox({
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [0, 0],
              [1, 1],
              [0, 1],
            ],
          ],
          [
            [
              [10, 10],
              [11, 12],
              [10, 12],
            ],
          ],
        ],
      }),
    ).toEqual({ west: 0, south: 0, east: 11, north: 12 });
  });

  it('boundsForCountries : recoupe les codes alpha-3 ET alpha-2, et refuse une incohérence', () => {
    const feature = (iso3: string, iso2: string) => ({
      properties: { ADM0_A3: iso3, ISO_A2: iso2, ISO_A2_EH: iso2 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
        ],
      },
    });
    expect(
      boundsForCountries({ features: [feature('SEN', 'SN')] }, [{ iso2: 'SN', iso3: 'SEN' }]).SN,
    ).toBeDefined();
    expect(() =>
      boundsForCountries({ features: [feature('SEN', 'XX')] }, [{ iso2: 'SN', iso3: 'SEN' }]),
    ).toThrow(/Incohérence/);
    expect(() => boundsForCountries({ features: [] }, [{ iso2: 'SN', iso3: 'SEN' }])).toThrow(
      /introuvable/,
    );
  });

  it('les 24 pays du cahier ont une emprise valable, et celle du Sénégal contient Dakar', () => {
    const countries = readCountryCodes(read('supabase/seed/002_countries.sql'));
    expect(countries).toHaveLength(24);
    expect(countries[0]).toEqual({ iso2: 'SN', iso3: 'SEN' });
    const bounds = readCountryBounds()!;
    for (const { iso2 } of countries) {
      const box = bounds.countries[iso2]!;
      expect(box, iso2).toBeDefined();
      expect(box.west).toBeLessThan(box.east);
      expect(box.south).toBeLessThan(box.north);
      expect(Math.abs(box.west)).toBeLessThanOrEqual(180);
      expect(Math.abs(box.south)).toBeLessThanOrEqual(90);
    }
    const sn = bounds.countries.SN!;
    expect(-17.4467).toBeGreaterThan(sn.west);
    expect(14.6928).toBeLessThan(sn.north);
    expect(14.6928).toBeGreaterThan(sn.south);
  });
});

describe('téléchargement vérifié', () => {
  const directories: string[] = [];
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const directory of directories.splice(0))
      rmSync(directory, { recursive: true, force: true });
  });
  const temp = () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'geo-'));
    directories.push(directory);
    return directory;
  };

  it('n’accepte que des adresses https d’hôtes de la liste autorisée', () => {
    expect(ALLOWED_HOSTS.has('data.humdata.org')).toBe(true);
    expect(() => assertAllowedUrl('http://data.humdata.org/x')).toThrow(/non sécurisée/);
    expect(() => assertAllowedUrl('https://exemple.test/x')).toThrow(/non autorisé/);
    expect(() => assertAllowedUrl('https://data.humdata.org/x')).not.toThrow();
  });

  it('télécharge, vérifie l’empreinte, puis relit le cache sans retélécharger', async () => {
    const body = Buffer.from('contenu du fichier');
    const fetchMock = vi.fn(async () => new Response(body));
    vi.stubGlobal('fetch', fetchMock);
    const options = {
      url: 'https://data.humdata.org/x.xlsx',
      sha256: sha256(body),
      cacheDirectory: temp(),
      fileName: 'x.xlsx',
    };
    expect(await fetchVerified(options)).toEqual(body);
    expect(await fetchVerified(options)).toEqual(body);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ARRÊTE l’import si l’empreinte diffère (la source a changé) et n’écrit rien dans le cache', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(Buffer.from('autre contenu'))),
    );
    const cacheDirectory = temp();
    await expect(
      fetchVerified({
        url: 'https://data.humdata.org/x.xlsx',
        sha256: 'b'.repeat(64),
        cacheDirectory,
        fileName: 'x.xlsx',
      }),
    ).rejects.toThrow(/Empreinte différente/);
    expect(fs.existsSync(path.join(cacheDirectory, 'x.xlsx'))).toBe(false);
  });

  it('refuse une réponse en erreur', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('non', { status: 404 })),
    );
    await expect(
      fetchVerified({
        url: 'https://data.humdata.org/x.xlsx',
        sha256: undefined,
        cacheDirectory: temp(),
        fileName: 'x.xlsx',
      }),
    ).rejects.toThrow(/404/);
  });
});
