/** Niveaux de la hiérarchie du cahier (énumération `hierarchy_level` de la base). */
export const HIERARCHY_LEVELS = [
  'region',
  'department',
  'arrondissement',
  'commune',
  'locality',
] as const;
export type HierarchyLevel = (typeof HIERARCHY_LEVELS)[number];

/** Pays proposé dans la liste (nom déjà choisi dans la langue de la page). */
export type GeoCountry = { id: string; iso2: string; name: string };

/**
 * Niveau administratif d'un pays, dans l'ordre (`depth`, 1 = le plus haut). `label` est le NOM LOCAL du niveau (celui que le
 * pays emploie) dans la langue de la page, ou à défaut dans la langue officielle du pays ; vide s'il n'y en a aucun (l'interface
 * emploie alors son libellé générique).
 */
export type GeoLevel = {
  id: string;
  depth: number;
  code: string;
  label: string;
  hierarchyLevel: HierarchyLevel | null;
  isRequired: boolean;
};

/** Unité proposée dans une liste déroulante : réponse MINIMALE des lectures publiques (identifiant, nom, niveau). */
export type GeoOption = { id: string; name: string; levelId: string };

/** Emprise d'un pays (rectangle englobant, WGS 84). */
export type GeoBounds = { west: number; south: number; east: number; north: number };

/** Unité administrative telle que lue pour la validation côté serveur. */
export type GeoUnit = {
  id: string;
  countryId: string;
  parentId: string | null;
  levelId: string;
  isActive: boolean;
};

/** Niveau tel que lu pour la validation côté serveur. */
export type GeoLevelRecord = {
  id: string;
  countryId: string;
  depth: number;
  code: string;
  hierarchyLevel: HierarchyLevel | null;
  isRequired: boolean;
};

/**
 * Tout ce qu'il faut savoir pour valider une chaîne, lu en base AVANT la validation (la validation elle-même est une
 * fonction pure, testable sans base) : le pays, ses niveaux et les unités désignées par le navigateur.
 */
export type GeoChainContext = {
  /** Pays choisi ; nul s'il n'existe pas. */
  country: { id: string } | null;
  levels: readonly GeoLevelRecord[];
  units: readonly GeoUnit[];
};

/** Choix du restaurateur : le pays, puis les unités choisies du niveau le plus haut au plus bas, puis une localité saisie. */
export type GeoSelection = {
  countryId: string;
  unitIds: readonly string[];
  manualLocality: string | null;
};

/** Code d'un problème de chaîne (traduit par `geography.errors.*`). */
export type GeoChainIssueCode =
  | 'country_unknown'
  | 'unit_unknown'
  | 'unit_inactive'
  | 'unit_duplicate'
  | 'wrong_country'
  | 'wrong_parent'
  | 'level_order'
  | 'required_level_missing'
  | 'manual_locality_conflict';

export type GeoChainIssue = {
  code: GeoChainIssueCode;
  /** Position de l'unité fautive dans `unitIds`, s'il y en a une. */
  index?: number;
  /** Code du niveau obligatoire manquant (`required_level_missing`). */
  levelCode?: string;
};

/** Avertissement de plausibilité d'un point GPS : jamais un refus (docs/geography-strategy.md, section 9). */
export type GeoPointWarning = 'outside_country' | 'maybe_swapped';
