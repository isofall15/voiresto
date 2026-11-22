import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { formatDataset } from '../build.mjs';
import { readCountryCodes } from '../build-country-bounds.mjs';
import { readDataset, type GeoDataset } from '../check-quality.mjs';
import { fetchLevel } from '../crosscheck-counts.mjs';
import {
  DB_TEST_FILE,
  expectedCounts,
  expectedLevels,
  generateDbTest,
  readDatasets,
} from '../generate-db-test.mjs';
import { HOSTED_CHECK_FILE } from '../generate-hosted-check.mjs';
import { assertAllowedUrl } from '../lib/download.mjs';
import { hostedCheckFile, hostedCheckQuery } from '../lib/hosted-check.mjs';
import { generateCountrySeed } from '../lib/seed-sql.mjs';

// Les 24 pays du cahier : chaque fichier de données, sa configuration et sa graine SQL sont cohérents entre eux et avec la source
// citée. Ces tests ne touchent pas au réseau : ils relisent les fichiers versionnés.

const root = path.join(__dirname, '..', '..', '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const countryCodes = readCountryCodes(read('supabase/seed/002_countries.sql')) as {
  iso2: string;
  iso3: string;
}[];
const datasets = readDatasets() as GeoDataset[];

type Config = { iso2: string; iso3: string; levels: { depth: number; code: string }[] };
const readConfig = (iso2: string) =>
  JSON.parse(read(`scripts/geo/countries/${iso2.toLowerCase()}.json`)) as Config;

describe('couverture : les 24 pays du cahier', () => {
  it('chaque pays du cahier a son fichier de données, sa configuration et sa graine (et rien d’autre)', () => {
    const expected = countryCodes.map((country) => country.iso2).sort();
    expect(datasets.map((dataset) => dataset.iso2)).toEqual(expected);
    for (const iso2 of expected) {
      expect(
        fs.existsSync(path.join(root, `scripts/geo/countries/${iso2.toLowerCase()}.json`)),
      ).toBe(true);
      expect(
        fs.existsSync(path.join(root, `supabase/seed/005_geography_${iso2.toLowerCase()}.sql`)),
      ).toBe(true);
    }
    const seeds = fs
      .readdirSync(path.join(root, 'supabase/seed'))
      .filter((file) => /^005_geography_[a-z]{2}\.sql$/.test(file));
    expect(seeds).toHaveLength(24);
  });

  it('les codes alpha-3 des données correspondent à ceux de la table des pays', () => {
    for (const country of countryCodes) {
      expect(readDataset(country.iso2).iso3, country.iso2).toBe(country.iso3);
    }
  });
});

describe.each(datasets.map((dataset) => [dataset.iso2, dataset] as const))(
  '%s',
  (iso2, dataset) => {
    it('le fichier de données est exactement ce que le formateur produit, et la graine exactement ce que le générateur produit', () => {
      const lower = iso2.toLowerCase();
      expect(formatDataset(dataset)).toBe(read(`scripts/geo/data/${lower}.json`));
      expect(generateCountrySeed(dataset)).toBe(read(`supabase/seed/005_geography_${lower}.sql`));
    });

    it('provenance : source officielle citée, licence, version, dates et empreinte du fichier renseignées', () => {
      const { source } = dataset;
      expect(source.kind).toBe('cod-ab');
      expect(source.licence).toBe('CC BY-IGO');
      expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(source.version.trim()).not.toBe('');
      expect(source.validOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(source.retrievedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // Téléchargement : https, hôte de la liste autorisée.
      expect(() => assertAllowedUrl(source.downloadUrl)).not.toThrow();
      expect(source.datasetPage).toMatch(/^https:\/\/data\.humdata\.org\/dataset\//);
    });

    it('niveaux : profondeurs 1, 2, 3… sans trou ; deux premiers obligatoires, suivants facultatifs ; un seul niveau par emplacement du cahier', () => {
      const depths = dataset.levels.map((level) => level.depth);
      expect(depths).toEqual(depths.map((_, index) => index + 1));
      for (const level of dataset.levels) {
        expect(level.isRequired, `${iso2} ${level.code}`).toBe(level.depth <= 2);
        expect(Object.keys(level.labels).length).toBeGreaterThan(0);
        for (const language of Object.keys(level.labels)) {
          expect(['fr', 'en', 'es', 'pt', 'ar']).toContain(language);
        }
        // Un niveau obligatoire sans aucune unité rendrait la fiche d'un restaurant impossible à valider.
        if (level.isRequired) {
          expect(dataset.units.some((unit) => unit.level === level.code)).toBe(true);
        }
      }
      const slots = dataset.levels
        .map((level) => level.hierarchyLevel)
        .filter((slot) => slot !== null);
      expect(new Set(slots).size).toBe(slots.length);
    });

    it('configuration : mêmes niveaux (profondeur et code) que le fichier de données', () => {
      const config = readConfig(iso2);
      expect(config.iso2).toBe(iso2);
      expect(config.iso3).toBe(dataset.iso3);
      expect(config.levels.map((level) => [level.depth, level.code])).toEqual(
        dataset.levels.map((level) => [level.depth, level.code]),
      );
    });

    it('centres : tous présents ou tous absents par niveau, jamais à moitié', () => {
      for (const level of dataset.levels) {
        const units = dataset.units.filter((unit) => unit.level === level.code);
        const withCenter = units.filter((unit) => unit.lat !== null && unit.lon !== null).length;
        const without = units.filter((unit) => unit.lat === null && unit.lon === null).length;
        expect(withCenter + without, `${iso2} ${level.code}`).toBe(units.length);
      }
    });
  },
);

describe('generate-db-test : le test de base généré est celui du dépôt', () => {
  it('le fichier 27-geography-imported-countries.test.sql est exactement ce que produit le générateur', () => {
    expect(fs.readFileSync(DB_TEST_FILE, 'utf8')).toBe(generateDbTest(datasets));
  });

  it('un test par pays (niveaux, effectifs, unités masquées) et le plan compte tous les contrôles', () => {
    const text = generateDbTest(datasets);
    expect(text).toContain(`select plan(${datasets.length * 3 + 6});`);
    expect((text.match(/^select is\(/gm) ?? []).length).toBe(datasets.length * 3 + 6);
    expect(expectedLevels(readDataset('SN'))).toBe(
      'region:region:true,departement:department:true,arrondissement:arrondissement:false,commune:commune:false,localite:locality:false',
    );
    expect(expectedCounts(readDataset('SN'))).toBe('region=14,departement=46,arrondissement=125');
  });
});

describe('hosted-check : requête de contrôle des bases hébergées', () => {
  const query = hostedCheckQuery(datasets);

  it('le fichier scripts/geo/hosted-check.sql est exactement ce que produit le générateur', () => {
    expect(fs.readFileSync(HOSTED_CHECK_FILE, 'utf8')).toBe(hostedCheckFile(datasets));
  });

  it('couvre les 24 pays avec leurs niveaux, effectifs et unités masquées attendus', () => {
    for (const dataset of datasets) {
      const hidden = dataset.units.filter((unit) => unit.active === false).length;
      expect(query).toContain(
        `('${dataset.iso2}', ${dataset.levels.length}, ${dataset.units.length}, ${hidden})`,
      );
    }
    // Sénégal : 5 niveaux déclarés, 185 unités dont une masquée.
    expect(query).toContain("('SN', 5, 185, 1)");
    // Le tarif actif dans la devise du pays fait partie du contrôle : sans lui, un restaurateur ne peut pas payer.
    expect(query).toContain('has_price');
    expect(query).toContain('tarif_actif');
  });

  it('est en LECTURE SEULE : une seule instruction « select », aucune écriture ni définition', () => {
    const file = hostedCheckFile(datasets);
    const statements = file
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part !== '');
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/^with expected/);
    expect(file).not.toMatch(/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke)\b/i);
  });
});

describe('crosscheck-counts : second recoupement des effectifs (geoBoundaries)', () => {
  const recorded = JSON.parse(read('scripts/geo/data/second-source-counts.json')) as {
    checkedOn: string;
    countries: {
      iso2: string;
      levels: {
        depth: number;
        code: string;
        ours: number;
        geoBoundaries: { count: number } | null;
      }[];
    }[];
  };

  it('le résultat consigné décrit les mêmes pays et les mêmes effectifs que les fichiers de données', () => {
    expect(recorded.countries.map((country) => country.iso2)).toEqual(
      datasets.map((dataset) => dataset.iso2),
    );
    for (const country of recorded.countries) {
      const dataset = readDataset(country.iso2);
      for (const level of country.levels) {
        const ours = dataset.units.filter((unit) => unit.level === level.code).length;
        expect(level.ours, `${country.iso2} ${level.code}`).toBe(ours);
      }
    }
  });

  it('fetchLevel : lit l’effectif et l’année dans les métadonnées, n’interroge qu’un hôte autorisé, et renvoie null en cas d’échec', async () => {
    const requested: string[] = [];
    const ok = vi.fn(async (url: string) => {
      requested.push(url);
      return new Response(
        JSON.stringify({
          admUnitCount: '14',
          boundaryYearRepresented: '2020',
          boundaryLicense: 'CC BY 4.0',
          boundarySource: 'ANSD',
        }),
      );
    });
    expect(await fetchLevel('SEN', 1, ok as unknown as typeof fetch)).toEqual({
      count: 14,
      year: '2020',
      licence: 'CC BY 4.0',
      source: 'ANSD',
    });
    expect(requested).toEqual(['https://www.geoboundaries.org/api/current/gbOpen/SEN/ADM1/']);
    const notFound = vi.fn(async () => new Response('non', { status: 404 }));
    expect(await fetchLevel('SEN', 9, notFound as unknown as typeof fetch)).toBeNull();
    const broken = vi.fn(async () => {
      throw new Error('réseau');
    });
    expect(await fetchLevel('SEN', 1, broken as unknown as typeof fetch)).toBeNull();
  });
});
