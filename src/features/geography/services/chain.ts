import type {
  GeoChainContext,
  GeoChainIssue,
  GeoLevelRecord,
  GeoSelection,
  GeoUnit,
  HierarchyLevel,
} from '../types/geography';

/**
 * Cohérence de la chaîne géographique choisie par le restaurateur : fonction PURE (le contexte est lu en base avant l'appel).
 * Le navigateur est une source non fiable : chaque identifiant reçu est revérifié ici, sans se fier à l'interface.
 *
 * Règles (docs/geography-strategy.md, sections 3.2 et 8) :
 *  - le pays existe, et chaque unité appartient à CE pays ;
 *  - chaque unité est active, désignée une seule fois ;
 *  - la première unité n'a pas de parent, et chacune des suivantes a pour parent EXACT la précédente (« chaque identifiant
 *    appartient bien au parent choisi ») ; un niveau intermédiaire peut être sauté lorsqu'il n'a aucune donnée sous ce
 *    parent : le parent reste la précédente unité choisie, et la profondeur augmente ;
 *  - un niveau que le pays déclare obligatoire est présent ; un niveau que le pays n'a pas (ou ne déclare pas obligatoire)
 *    est ACCEPTÉ absent : aucun niveau inexistant n'est imposé ;
 *  - une localité saisie à la main n'accompagne pas une unité de niveau « ville ou village » déjà choisie.
 */
export function checkGeoChain(selection: GeoSelection, context: GeoChainContext): GeoChainIssue[] {
  if (!context.country || context.country.id !== selection.countryId) {
    return [{ code: 'country_unknown' }];
  }

  const issues: GeoChainIssue[] = [];
  const levels = new Map(context.levels.map((level) => [level.id, level]));
  const units = new Map(context.units.map((unit) => [unit.id, unit]));

  const chosen: { unit: GeoUnit; level: GeoLevelRecord | undefined }[] = [];
  const seen = new Set<string>();
  // Parent attendu de l'unité suivante : nul pour la première ; `undefined` une fois la chaîne rompue (on n'empile pas les
  // fausses alertes sur les unités suivantes).
  let expectedParent: string | null | undefined = null;
  let previousDepth = 0;

  selection.unitIds.forEach((id, index) => {
    if (seen.has(id)) {
      issues.push({ code: 'unit_duplicate', index });
      expectedParent = undefined;
      return;
    }
    seen.add(id);

    const unit = units.get(id);
    if (!unit) {
      issues.push({ code: 'unit_unknown', index });
      expectedParent = undefined;
      return;
    }

    let valid = true;
    if (unit.countryId !== selection.countryId) {
      issues.push({ code: 'wrong_country', index });
      valid = false;
    }
    if (!unit.isActive) {
      issues.push({ code: 'unit_inactive', index });
      valid = false;
    }
    if (valid && expectedParent !== undefined && unit.parentId !== expectedParent) {
      issues.push({ code: 'wrong_parent', index });
      valid = false;
    }

    const level = levels.get(unit.levelId);
    if (valid && level) {
      if (level.countryId !== selection.countryId) {
        issues.push({ code: 'wrong_country', index });
        valid = false;
      } else if (level.depth <= previousDepth) {
        issues.push({ code: 'level_order', index });
        valid = false;
      }
    }

    chosen.push({ unit, level });
    if (valid) {
      previousDepth = level?.depth ?? previousDepth;
      expectedParent = unit.id;
    } else {
      expectedParent = undefined;
    }
  });

  // Niveaux obligatoires du pays.
  const chosenLevelIds = new Set(chosen.map((entry) => entry.unit.levelId));
  for (const level of [...context.levels].sort((a, b) => a.depth - b.depth)) {
    if (level.isRequired && !chosenLevelIds.has(level.id)) {
      issues.push({ code: 'required_level_missing', levelCode: level.code });
    }
  }

  // Localité saisie à la main : pas en plus d'une ville ou d'un village déjà choisi (contrainte de la table des restaurants).
  if (selection.manualLocality !== null && selection.manualLocality !== '') {
    if (chosen.some((entry) => entry.level?.hierarchyLevel === 'locality')) {
      issues.push({ code: 'manual_locality_conflict' });
    }
  }
  return issues;
}

/** Clé de champ d'un problème de chaîne, telle que l'interface la retrouve (`unitIds.<position>`, `level.<code>`, `countryId`...). */
export function chainIssueField(issue: GeoChainIssue): string {
  switch (issue.code) {
    case 'country_unknown':
      return 'countryId';
    case 'required_level_missing':
      return `level.${issue.levelCode ?? ''}`;
    case 'manual_locality_conflict':
      return 'manualLocality';
    default:
      return issue.index === undefined ? 'unitIds' : `unitIds.${issue.index}`;
  }
}

/** Codes de problème par champ (jamais un message technique) : forme attendue par `ValidationError` et par l'interface. */
export function chainIssuesToFieldErrors(issues: readonly GeoChainIssue[]): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) (fieldErrors[chainIssueField(issue)] ??= []).push(issue.code);
  return fieldErrors;
}

/** Colonnes de localisation de la table des restaurants (une par niveau du cahier). */
export type LocationSlots = {
  regionId: string | null;
  departmentId: string | null;
  arrondissementId: string | null;
  communeId: string | null;
  localityId: string | null;
};

const SLOT_BY_LEVEL: Record<HierarchyLevel, keyof LocationSlots> = {
  region: 'regionId',
  department: 'departmentId',
  arrondissement: 'arrondissementId',
  commune: 'communeId',
  locality: 'localityId',
};

/**
 * Répartit une chaîne VALIDÉE dans les colonnes de la table des restaurants, d'après la correspondance de niveaux du pays
 * (`country_admin_levels.hierarchy_level`). Un niveau du pays qui ne correspond à aucun niveau du cahier ne peut pas être
 * enregistré dans ces colonnes : il est signalé, pas ignoré en silence.
 */
export function mapChainToSlots(
  unitIds: readonly string[],
  context: Pick<GeoChainContext, 'levels' | 'units'>,
): { ok: true; slots: LocationSlots } | { ok: false; unitId: string } {
  const levels = new Map(context.levels.map((level) => [level.id, level]));
  const units = new Map(context.units.map((unit) => [unit.id, unit]));
  const slots: LocationSlots = {
    regionId: null,
    departmentId: null,
    arrondissementId: null,
    communeId: null,
    localityId: null,
  };
  for (const id of unitIds) {
    const hierarchyLevel = levels.get(units.get(id)?.levelId ?? '')?.hierarchyLevel;
    if (!hierarchyLevel) return { ok: false, unitId: id };
    slots[SLOT_BY_LEVEL[hierarchyLevel]] = id;
  }
  return { ok: true, slots };
}
