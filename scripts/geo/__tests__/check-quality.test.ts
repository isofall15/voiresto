import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkDataset,
  main,
  readCountryBounds,
  readDataset,
  type GeoDataset,
  type GeoDatasetLevel,
  type GeoDatasetUnit,
} from '../check-quality.mjs';

// Contrôle de qualité des données géographiques importées : (1) le contrôleur lui-même, sur de petits jeux de données qui
// portent chacun UN défaut ; (2) les fichiers de données versionnés du dépôt, qui doivent tous passer (aucun orphelin, aucun
// doublon de code, aucun cycle, effectifs conformes à la source, centres dans l'emprise du pays).

const levels: GeoDatasetLevel[] = [
  {
    depth: 1,
    code: 'region',
    labels: { fr: 'Région' },
    hierarchyLevel: 'region',
    isRequired: true,
    expectedCount: 2,
  },
  {
    depth: 2,
    code: 'departement',
    labels: { fr: 'Département' },
    hierarchyLevel: 'department',
    isRequired: true,
    expectedCount: 2,
  },
];

function unit(
  code: string,
  level: string,
  parent: string | null,
  name = code,
  lat = 14.7,
  lon = -17.2,
): GeoDatasetUnit {
  return { level, code, parent, name, translations: {}, lat, lon };
}

const valid = (): { levels: GeoDatasetLevel[]; units: GeoDatasetUnit[] } => ({
  levels: structuredClone(levels),
  units: [
    unit('R1', 'region', null, 'Région Un'),
    unit('R2', 'region', null, 'Région Deux'),
    unit('D1', 'departement', 'R1', 'Département Un'),
    unit('D2', 'departement', 'R2', 'Département Deux'),
  ],
});

const codes = (dataset: ReturnType<typeof valid>, options?: Parameters<typeof checkDataset>[1]) =>
  checkDataset(dataset, options).map((problem) => problem.code);

describe('checkDataset : chaque défaut est détecté', () => {
  it('accepte un jeu de données cohérent', () => {
    expect(checkDataset(valid())).toEqual([]);
  });

  it('orphelin : le parent n’existe pas', () => {
    const data = valid();
    data.units[2] = unit('D1', 'departement', 'R9', 'Département Un');
    expect(codes(data)).toContain('orphan');
  });

  it('doublon de code', () => {
    const data = valid();
    data.units[3] = unit('D1', 'departement', 'R2', 'Département Deux');
    expect(codes(data)).toContain('unit_code_duplicate');
  });

  it('cycle de parenté', () => {
    const data = valid();
    data.units[0] = unit('R1', 'region', 'D1', 'Région Un');
    const found = codes(data);
    expect(found).toContain('cycle');
    // Une région sans parent d'un niveau plus haut est aussi incohérente.
    expect(found).toContain('level_order');
  });

  it('niveau du parent pas plus haut que celui de l’unité', () => {
    const data = valid();
    data.units[2] = unit('D1', 'departement', 'D2', 'Département Un');
    expect(codes(data)).toContain('level_order');
  });

  it('unité sans parent hors du premier niveau', () => {
    const data = valid();
    data.units[2] = unit('D1', 'departement', null, 'Département Un');
    expect(codes(data)).toContain('unit_without_parent');
  });

  it('niveau inconnu, niveaux en double, libellé vide, niveau du cahier utilisé deux fois', () => {
    const data = valid();
    data.units[3] = unit('D2', 'fantome', 'R2');
    expect(codes(data)).toContain('unit_level');

    const doubled = valid();
    doubled.levels.push({ ...levels[1]!, depth: 2, code: 'departement' });
    expect(codes(doubled)).toEqual(
      expect.arrayContaining([
        'level_depth_duplicate',
        'level_code_duplicate',
        'level_hierarchy_duplicate',
      ]),
    );

    const unlabeled = valid();
    unlabeled.levels[0] = { ...levels[0]!, labels: {} };
    expect(codes(unlabeled)).toContain('level_labels');

    const foreign = valid();
    foreign.levels[0] = { ...levels[0]!, labels: { de: 'Region' } };
    expect(codes(foreign)).toContain('level_labels');
  });

  it('homonymes sous un même parent et un même niveau (accents et tirets ignorés)', () => {
    const data = valid();
    data.levels[1] = { ...levels[1]!, expectedCount: 3 };
    data.units.push(unit('D3', 'departement', 'R1', 'DÉPARTEMENT-UN'));
    expect(codes(data)).toContain('sibling_duplicate');
  });

  it('mêmes noms sous des parents différents : autorisé (homonymes légitimes)', () => {
    const data = valid();
    data.units[3] = unit('D2', 'departement', 'R2', 'Département Un');
    expect(codes(data)).not.toContain('sibling_duplicate');
  });

  it('effectifs différents de ceux de la source', () => {
    const data = valid();
    data.units.pop();
    expect(codes(data)).toContain('count');
  });

  it('noms invalides : vide, espaces autour, caractère de contrôle, trop long', () => {
    for (const name of ['', ' Dakar', 'Da\u0007kar', 'x'.repeat(201)]) {
      const data = valid();
      data.units[0] = unit('R1', 'region', null, name);
      expect(codes(data)).toContain('unit_name');
    }
  });

  it('nom d’attente de la source (« N/A ») : refusé tant que l’unité est visible, accepté si elle est masquée avec sa raison', () => {
    for (const name of ['N/A', 'n/a', 'NA', 'null', 'Inconnu', '??']) {
      const visible = valid();
      visible.units[0] = unit('R1', 'region', null, name);
      expect(codes(visible), name).toContain('placeholder_name');
    }

    const hidden = valid();
    hidden.units[0] = {
      ...unit('R1', 'region', null, 'N/A'),
      active: false,
      hiddenReason: 'Nom absent de la source',
    };
    expect(checkDataset(hidden)).toEqual([]);
  });

  it('unité masquée sans raison consignée : refusée', () => {
    const data = valid();
    data.units[0] = { ...data.units[0]!, active: false };
    expect(codes(data)).toContain('hidden_without_reason');
    data.units[0] = { ...data.units[0]!, active: false, hiddenReason: '   ' };
    expect(codes(data)).toContain('hidden_without_reason');
  });

  it('un nom qui contient « na » sans en être un n’est pas pris pour un nom d’attente', () => {
    const data = valid();
    data.units[0] = unit('R1', 'region', null, 'Dakar Na');
    expect(codes(data)).not.toContain('placeholder_name');
  });

  it('traduction dans une langue hors des cinq', () => {
    const data = valid();
    data.units[0] = { ...data.units[0]!, translations: { de: 'Region' } };
    expect(codes(data)).toContain('unit_translation');
  });

  it('coordonnées invalides, et centre hors de l’emprise du pays (marge comprise)', () => {
    const outOfRange = valid();
    outOfRange.units[0] = unit('R1', 'region', null, 'Région Un', 91, 0);
    expect(codes(outOfRange)).toContain('coordinates');

    const bounds = { west: -17.5, south: 12.3, east: -11.4, north: 16.7 };
    const inside = valid();
    inside.units[0] = unit('R1', 'region', null, 'Région Un', 16.9, -11.0);
    expect(codes(inside, { bounds })).not.toContain('outside_country');

    const outside = valid();
    outside.units[0] = unit('R1', 'region', null, 'Région Un', 48.85, 2.35);
    expect(codes(outside, { bounds })).toContain('outside_country');
  });

  it('centre absent des deux coordonnées (source sans centre) : permis ; renseigné d’un seul côté : refusé', () => {
    const bounds = { west: -17.5, south: 12.3, east: -11.4, north: 16.7 };
    const none = valid();
    none.units[0] = { ...unit('R1', 'region', null, 'Région Un'), lat: null, lon: null };
    expect(codes(none, { bounds })).toEqual([]);

    const half = valid();
    half.units[0] = { ...unit('R1', 'region', null, 'Région Un'), lon: null };
    expect(codes(half, { bounds })).toContain('coordinates');
  });
});

describe('fichiers de données versionnés', () => {
  const dataDirectory = path.join(__dirname, '..', 'data');
  const files = fs.readdirSync(dataDirectory).filter((file) => /^[a-z]{2}\.json$/.test(file));

  it('le dépôt contient au moins le pays pilote', () => {
    expect(files).toContain('sn.json');
  });

  it.each(files)(
    '%s : aucun orphelin, aucun doublon de code, aucun cycle, effectifs et emprise conformes',
    (file) => {
      const dataset = JSON.parse(
        fs.readFileSync(path.join(dataDirectory, file), 'utf8'),
      ) as GeoDataset;
      const bounds = readCountryBounds()?.countries[dataset.iso2];
      expect(bounds, `emprise de ${dataset.iso2}`).toBeDefined();
      expect(checkDataset(dataset, { bounds: bounds! })).toEqual([]);
    },
  );

  it('la commande « geo:check » réussit sur tout le dépôt', () => {
    expect(main()).toBe(0);
  });

  it('Sénégal : 14 régions, 46 départements, 125 arrondissements, chaque unité reliée au niveau juste au-dessus', () => {
    const sn = readDataset('SN');
    const count = (level: string) => sn.units.filter((u) => u.level === level).length;
    expect([count('region'), count('departement'), count('arrondissement')]).toEqual([14, 46, 125]);
    expect(count('commune') + count('localite')).toBe(0);

    // Recalcul indépendant du contrôleur : le parent direct est du niveau juste au-dessus.
    const byCode = new Map(sn.units.map((u) => [u.code, u]));
    const above: Record<string, string | null> = {
      region: null,
      departement: 'region',
      arrondissement: 'departement',
    };
    for (const u of sn.units) {
      const parent = u.parent === null ? null : byCode.get(u.parent);
      expect(parent === null ? null : parent?.level, u.code).toBe(above[u.level]);
    }
  });

  it('Sénégal : la seule unité masquée est l’arrondissement sans nom de la source, avec sa raison ; tout nom d’attente est masqué', () => {
    const sn = readDataset('SN');
    const hidden = sn.units.filter((u) => u.active === false);
    expect(hidden.map((u) => [u.code, u.name, u.parent])).toEqual([['SN010404', 'N/A', 'SN0104']]);
    expect(hidden[0]?.hiddenReason).toMatch(/Nom absent de la source/);
    for (const u of sn.units) {
      if (/^(n\/?a|na|null|none|inconnu|unknown)$/i.test(u.name))
        expect(u.active, u.code).toBe(false);
    }
  });

  it('Sénégal : région et département obligatoires, arrondissement (décision du propriétaire) et niveaux non importés facultatifs', () => {
    const sn = readDataset('SN');
    expect(sn.levels.map((l) => [l.code, l.hierarchyLevel, l.isRequired])).toEqual([
      ['region', 'region', true],
      ['departement', 'department', true],
      ['arrondissement', 'arrondissement', false],
      ['commune', 'commune', false],
      ['localite', 'locality', false],
    ]);
    // Provenance et licence : renseignées, jamais vides.
    expect(sn.source.licence).toBe('CC BY-IGO');
    expect(sn.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(sn.source.validOn).toBe('2024-05-20');
  });
});
