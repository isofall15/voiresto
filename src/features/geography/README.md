Géographie multi-pays (phase 13) : listes déroulantes en cascade, position GPS du restaurant et validation serveur. Règles : [docs/geography-strategy.md](../../../docs/geography-strategy.md) (sections 3, 9 et 10), [docs/security.md](../../../docs/security.md), section 22. État des données : [docs/geography-coverage.md](../../../docs/geography-coverage.md).

| Dossier | Contenu |
| --- | --- |
| `api/` | `levelsRoute` et `childrenRoute` : routes publiques en lecture (`safeRoute`, 120 lectures par minute et par adresse IP, réponse minimale cachable) ; `src/app/api/geography/` les ré-exporte seulement |
| `queries/` | `geography-reads.ts` : lectures publiques paramétrées (pays, niveaux d'un pays, enfants d'une unité), mises en cache (un jour, étiquette `geography`), colonnes minimales ; `loadGeoChainContext` (sans cache) lit l'état courant pour la validation |
| `schemas/` | `geoSelectionSchema` (structure du choix), `createGeoChainSchema(contexte)` (chaîne hiérarchique : pays, parent, niveaux), `validateLocationSchema` (chaîne et coordonnées), `manualLocalitySchema` (localité saisie, même règle que la base) |
| `services/` | `chain.ts` (`checkGeoChain` : validation pure de la chaîne ; `mapChainToSlots` : colonnes de la table des restaurants), `plausibility.ts` (point GPS contre l'emprise du pays), `client-rules.ts` (règles de saisie du navigateur, **sans Zod**), `geo-client.ts` (lecteur du navigateur), `localize.ts`, `error-codes.ts` |
| `actions/` | `validateLocationAction` : validation serveur d'un emplacement (compte connecté, limite d'écriture, schéma strict) ; n'enregistre rien |
| `components/` | `GeoSelect` (cascade), `GeoPointInput` (position GPS), `GeoLocationDemo` (page de contrôle, environnement local seulement) |
| `types/` | Types partagés (niveaux, options, contexte de validation, avertissements) |
| `__tests__/` | Chaîne hiérarchique, schémas, services (parité avec Zod comprise), lectures, routes, action, composants |

Règles à retenir :

- **La cascade se pilote par les données** : chaque choix charge les enfants de l'unité choisie ; un niveau sans donnée est sauté, un niveau que le pays n'a pas n'apparaît jamais. Le nom de chaque liste est le nom **local** du niveau (`country_admin_levels.labels`).
- **Le serveur revérifie tout** : l'interface n'est qu'un confort. `checkGeoChain` refuse un parent incohérent, un pays incorrect, un niveau obligatoire manquant, et accepte l'absence d'un niveau facultatif.
- **Position du restaurant ≠ position du visiteur** : `GeoPointInput` ne demande la position qu'après un clic, et le dit en clair ; aucune carte.
- **Un point hors du pays est un avertissement**, jamais un refus de frontière.
- `GeoLocationDemo` n'est montrée que par la page `dashboard/geography-check` (`APP_ENV=local`) ; l'assistant de création d'un restaurant (prompt 14) assemblera les mêmes composants.
