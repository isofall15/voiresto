import { describe, expect, it } from 'vitest';
import { checkGeoChain, mapChainToSlots } from '../services/chain';
import type {
  GeoChainContext,
  GeoLevelRecord,
  GeoSelection,
  GeoUnit,
  HierarchyLevel,
} from '../types/geography';

// Hiérarchie de l'essai : le pays « SN » a quatre niveaux (région, département, arrondissement, ville ou village) ; le pays
// « KE » n'en a que deux (comté et sous-comté, sans correspondance avec les niveaux du cahier).
const SN = '10000000-0000-4000-8000-000000000001';
const KE = '10000000-0000-4000-8000-000000000002';

function level(
  id: string,
  countryId: string,
  depth: number,
  code: string,
  hierarchyLevel: HierarchyLevel | null,
  isRequired: boolean,
): GeoLevelRecord {
  return { id, countryId, depth, code, hierarchyLevel, isRequired };
}

const L = {
  region: level('l1', SN, 1, 'region', 'region', true),
  department: level('l2', SN, 2, 'departement', 'department', true),
  arrondissement: level('l3', SN, 3, 'arrondissement', 'arrondissement', false),
  locality: level('l4', SN, 4, 'localite', 'locality', false),
  county: level('k1', KE, 1, 'county', null, true),
  subcounty: level('k2', KE, 2, 'subcounty', null, false),
};

function unit(
  id: string,
  countryId: string,
  parentId: string | null,
  levelId: string,
  isActive = true,
): GeoUnit {
  return { id, countryId, parentId, levelId, isActive };
}

const U = {
  dakarRegion: unit('u-region', SN, null, 'l1'),
  dakarDept: unit('u-dept', SN, 'u-region', 'l2'),
  almadies: unit('u-arr', SN, 'u-dept', 'l3'),
  // Un village rattaché directement au département : le niveau « arrondissement » est SAUTÉ (aucune donnée).
  villageUnderDept: unit('u-village', SN, 'u-dept', 'l4'),
  // Donnée corrompue : un département dont le parent est un département (même niveau).
  sameLevel: unit('u-same', SN, 'u-dept', 'l2'),
  otherRegion: unit('u-region-2', SN, null, 'l1'),
  otherDept: unit('u-dept-2', SN, 'u-region-2', 'l2'),
  inactive: unit('u-old', SN, 'u-region', 'l2', false),
  nairobi: unit('u-county', KE, null, 'k1'),
  westlands: unit('u-sub', KE, 'u-county', 'k2'),
};

const context = (selection: readonly string[], countryId = SN): GeoChainContext => ({
  country: { id: countryId },
  levels:
    countryId === SN
      ? [L.region, L.department, L.arrondissement, L.locality]
      : [L.county, L.subcounty],
  units: Object.values(U).filter((candidate) => selection.includes(candidate.id)),
});

const pick = (
  countryId: string,
  unitIds: string[],
  manualLocality: string | null = null,
): GeoSelection => ({
  countryId,
  unitIds,
  manualLocality,
});

const codesOf = (selection: GeoSelection, ctx: GeoChainContext) =>
  checkGeoChain(selection, ctx).map((issue) =>
    issue.index === undefined ? issue.code : `${issue.code}@${issue.index}`,
  );

describe('checkGeoChain : une chaîne cohérente est acceptée', () => {
  it('chaîne complète du pays (région, département, arrondissement)', () => {
    const ids = ['u-region', 'u-dept', 'u-arr'];
    expect(checkGeoChain(pick(SN, ids), context(ids))).toEqual([]);
  });

  it('NIVEAU ABSENT ACCEPTÉ : un arrondissement ou une ville facultatifs peuvent manquer', () => {
    const ids = ['u-region', 'u-dept'];
    expect(checkGeoChain(pick(SN, ids), context(ids))).toEqual([]);
  });

  it('un niveau sans donnée est sauté : le village a pour parent le département choisi juste avant', () => {
    const ids = ['u-region', 'u-dept', 'u-village'];
    expect(checkGeoChain(pick(SN, ids), context(ids))).toEqual([]);
  });

  it('pays à deux niveaux sans correspondance avec le cahier : aucune région ni département n’est imposé', () => {
    const ids = ['u-county', 'u-sub'];
    expect(checkGeoChain(pick(KE, ids), context(ids, KE))).toEqual([]);
    expect(checkGeoChain(pick(KE, ['u-county']), context(['u-county'], KE))).toEqual([]);
  });

  it('localité saisie à la main quand aucune ville ou aucun village n’est choisi', () => {
    const ids = ['u-region', 'u-dept'];
    expect(checkGeoChain(pick(SN, ids, 'Keur Moussa'), context(ids))).toEqual([]);
  });
});

describe('checkGeoChain : une chaîne incohérente est refusée', () => {
  it('PARENT INCOHÉRENT : un département qui n’appartient pas à la région choisie avant', () => {
    const ids = ['u-region', 'u-dept-2'];
    expect(codesOf(pick(SN, ids), context(ids))).toContain('wrong_parent@1');
  });

  it('PARENT INCOHÉRENT : un arrondissement choisi sans son département', () => {
    const ids = ['u-region', 'u-arr'];
    expect(codesOf(pick(SN, ids), context(ids))).toContain('wrong_parent@1');
  });

  it('la première unité doit être du premier niveau (sans parent)', () => {
    const ids = ['u-dept'];
    expect(codesOf(pick(SN, ids), context(ids))).toContain('wrong_parent@0');
  });

  it('PAYS INCORRECT : une unité d’un autre pays que celui choisi', () => {
    const ids = ['u-region', 'u-county'];
    const ctx = context(ids);
    expect(codesOf(pick(SN, ids), { ...ctx, units: [U.dakarRegion, U.nairobi] })).toContain(
      'wrong_country@1',
    );
  });

  it('PAYS INCORRECT : le pays choisi n’existe pas, ou n’est pas celui du contexte lu en base', () => {
    expect(checkGeoChain(pick(SN, []), { country: null, levels: [], units: [] })).toEqual([
      { code: 'country_unknown' },
    ]);
    expect(checkGeoChain(pick(KE, []), context([]))).toEqual([{ code: 'country_unknown' }]);
  });

  it('unité inconnue, inactive, en double', () => {
    expect(codesOf(pick(SN, ['u-region', 'u-fantome']), context(['u-region']))).toContain(
      'unit_unknown@1',
    );
    expect(codesOf(pick(SN, ['u-region', 'u-old']), context(['u-region', 'u-old']))).toContain(
      'unit_inactive@1',
    );
    expect(codesOf(pick(SN, ['u-region', 'u-region']), context(['u-region']))).toContain(
      'unit_duplicate@1',
    );
  });

  it('niveau qui ne descend pas : une unité du même niveau que la précédente est refusée', () => {
    const ids = ['u-region', 'u-dept', 'u-same'];
    expect(codesOf(pick(SN, ids), context(ids))).toContain('level_order@2');
  });

  it('niveau obligatoire manquant : le pays déclare la région et le département obligatoires', () => {
    expect(checkGeoChain(pick(SN, []), context([]))).toEqual([
      { code: 'required_level_missing', levelCode: 'region' },
      { code: 'required_level_missing', levelCode: 'departement' },
    ]);
    expect(checkGeoChain(pick(SN, ['u-region']), context(['u-region']))).toEqual([
      { code: 'required_level_missing', levelCode: 'departement' },
    ]);
  });

  it('localité saisie à la main EN PLUS d’une ville ou d’un village choisi : conflit', () => {
    const ids = ['u-region', 'u-dept', 'u-village'];
    expect(codesOf(pick(SN, ids, 'Keur Moussa'), context(ids))).toContain(
      'manual_locality_conflict',
    );
  });

  it('une rupture de chaîne n’empile pas de fausses alertes sur les unités suivantes', () => {
    const ids = ['u-region', 'u-fantome', 'u-arr'];
    const found = codesOf(pick(SN, ids), context(['u-region', 'u-arr']));
    expect(found).toContain('unit_unknown@1');
    expect(found.filter((code) => code.startsWith('wrong_parent'))).toEqual([]);
  });
});

describe('mapChainToSlots : colonnes de la table des restaurants', () => {
  it('répartit la chaîne selon la correspondance de niveaux du pays', () => {
    const ids = ['u-region', 'u-dept', 'u-village'];
    expect(mapChainToSlots(ids, context(ids))).toEqual({
      ok: true,
      slots: {
        regionId: 'u-region',
        departmentId: 'u-dept',
        arrondissementId: null,
        communeId: null,
        localityId: 'u-village',
      },
    });
  });

  it('un niveau sans correspondance avec le cahier est signalé, jamais ignoré en silence', () => {
    const ids = ['u-county'];
    expect(mapChainToSlots(ids, context(ids, KE))).toEqual({ ok: false, unitId: 'u-county' });
  });
});
