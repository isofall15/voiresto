Import des données géographiques (phase 13) : scripts reproductibles, sans dépendance ajoutée et **sans clé de service** (ils produisent des fichiers ; la base les reçoit comme données de départ). Stratégie : [docs/geography-strategy.md](../../docs/geography-strategy.md) ; état par pays : [docs/geography-coverage.md](../../docs/geography-coverage.md) ; procédure : [docs/runbooks/geography-import.md](../../docs/runbooks/geography-import.md).

| Commande | Fichier | Rôle |
| --- | --- | --- |
| `npm run geo:build -- <PAYS>` | `build.mjs` | Téléchargement vérifié, lecture, normalisation, contrôle de qualité, puis écriture de `data/<pays>.json` et de `supabase/seed/005_geography_<pays>.sql` |
| `npm run geo:check` | `check-quality.mjs` | Contrôle de qualité de tous les fichiers de `data/` : aucun orphelin, aucun doublon de code, aucun cycle, effectifs conformes, centres dans l'emprise du pays |
| `npm run geo:bounds` | `build-country-bounds.mjs` | Emprises des 24 pays (Natural Earth) : `data/country-bounds.json` et `supabase/seed/004_country_bounds.sql` |
| `npm run geo:survey` | `survey-sources.mjs` | Sondage des fiches publiques des 24 pays : `data/coverage-survey.json` (aucun téléchargement de données) |
| `npm run geo:crosscheck` | `crosscheck-counts.mjs` | Second recoupement des effectifs avec geoBoundaries (métadonnées publiques, aucun jeu téléchargé) : `data/second-source-counts.json` |
| `npm run geo:dbtest` | `generate-db-test.mjs` | Génère le test de base `supabase/tests/database/27-geography-imported-countries.test.sql` à partir des fichiers de données |
| `npm run geo:hostedcheck` | `generate-hosted-check.mjs` | Génère `hosted-check.sql` : requête de contrôle, **en lecture seule**, des données géographiques d'une base hébergée (24 pays attendus « ok ») ; guide [docs/runbooks/geography-rollout.md](../../docs/runbooks/geography-rollout.md) |

| Dossier | Contenu |
| --- | --- |
| `countries/` | Une configuration par pays (24 fichiers) : source, modèle de classeur (`template`, « legacy » pour Rwanda et Tanzanie), licence, version, empreinte SHA-256, niveaux locaux, effectifs attendus et `hiddenUnits` (unités chargées mais masquées, avec leur raison, par exemple un nom absent de la source) (`sn.json` : le modèle) |
| `data/` | Données normalisées **versionnées** (`<pays>.json`, 24 fichiers), emprises, résultat du sondage et du second recoupement |
| `lib/` | `zip.mjs` et `xlsx.mjs` (lecteurs sans dépendance), `cod-ab.mjs` (format COD-AB d'OCHA, deux modèles de classeur, commun à tous les pays), `download.mjs` (hôtes autorisés, empreinte), `normalize.mjs`, `seed-sql.mjs` |
| `__tests__/` | Tests des lecteurs, de la lecture COD-AB, du contrôle de qualité (y compris sur les fichiers du dépôt), des scripts SQL générés et du téléchargement |

Règles :

- **Aucune donnée n'est inventée** : tout vient d'une source publiée, tracée (adresse, version, licence, empreinte) dans la configuration du pays et en tête du script SQL généré.
- Les fichiers bruts ne sont **pas versionnés** : ils sont gardés dans `.geo-cache/` (ignoré par Git). Une empreinte différente de celle consignée **arrête** l'import.
- Les scripts SQL de `supabase/seed/` sont **générés** : ne pas les modifier à la main (un test le vérifie). Ils sont idempotents.
- Les hôtes de téléchargement sont une liste fermée (`lib/download.mjs`) ; seules des adresses `https` sont acceptées.
