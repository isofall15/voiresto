# Guide d'exploitation : import d'un pays

- **Statut :** phase 13 (22 novembre 2026).
- **Documents liés :** [geography-strategy.md](../geography-strategy.md), [geography-coverage.md](../geography-coverage.md), [environments.md](environments.md).

## 1. Principe

Les données géographiques ne sont **jamais importées par l'application déployée** : un script produit des fichiers versionnés, la base les reçoit comme des données de départ. Rien n'est saisi de mémoire ; une donnée introuvable est signalée dans le rapport de couverture, jamais comblée.

## 2. Importer un pays (exemple : le Sénégal)

1. **Inventaire** : lire la hiérarchie officielle du pays et choisir les niveaux, leurs noms locaux et leur correspondance avec le cahier (région, département, arrondissement, commune, ville ou village). Aucun niveau inexistant n'est déclaré ; un niveau déclaré sans donnée est facultatif.
2. **Source et licence** : repérer la fiche COD-AB du pays (`npm run geo:survey` donne la liste), **relire la licence sur la fiche** et noter l'adresse du classeur XLSX.
3. **Configuration** : créer `scripts/geo/countries/<pays>.json` sur le modèle de `sn.json` (source, licence, version, niveaux, effectifs attendus). Pour la première récupération, laisser l'empreinte vide dans un essai local ; la consigner ensuite.
4. **Import** : `npm run geo:build -- <PAYS>`. Le script télécharge dans `.geo-cache/` (ignoré par Git), vérifie l'empreinte, lit le classeur, contrôle la qualité (orphelins, doublons de code, cycles, homonymes, effectifs, emprise) et **s'arrête au premier problème**. Il écrit `scripts/geo/data/<pays>.json` et `supabase/seed/005_geography_<pays>.sql`.
5. **Vérification en base** : `npm run db:reset` puis `npm run test:db` ; ajouter les effectifs du pays aux tests de base (modèle : `26-geography-read-and-import.test.sql`).
6. **Revue humaine** : une personne qui connaît le pays relit les niveaux, les noms locaux et un échantillon d'unités ; le résultat est consigné dans le rapport de couverture.
7. **Mise en service** : `update public.countries set is_active = true where iso2 = '<PAYS>'`, **seulement** après la revue et sur décision du propriétaire. Invalider le cache : `revalidateTag('geography')` (ou attendre un jour).
8. **Rapport** : mettre à jour [geography-coverage.md](../geography-coverage.md) et la section 4.4 de la stratégie.

## 3. Si l'empreinte change

Un fichier source différent de celui consigné **arrête l'import** : la source a été mise à jour (ou remplacée). Relire la licence et le contenu de la fiche, comparer les effectifs, puis consigner la nouvelle empreinte et la nouvelle version dans le fichier de configuration. Les unités disparues ne sont jamais supprimées si des restaurants y sont rattachés : elles sont désactivées (`is_active`) et reliées à leur remplaçante (geography-strategy.md, section 7).

## 4. Veille (revue annuelle de chaque pays actif)

| Pays | Organismes à consulter |
| --- | --- |
| Sénégal | Fiche COD-AB d'OCHA (`cod-ab-sen`) ; Agence nationale de la statistique et de la démographie (ANSD) ; ministère chargé des collectivités territoriales |
| Autres pays | La fiche COD-AB du pays (voir le rapport de couverture) et l'organisme national de statistique ; la liste détaillée sera complétée au fil des imports |

## 5. Mise à jour du rapport de couverture

`npm run geo:survey` relit les fiches des 24 pays ; `npm run geo:check` contrôle tous les fichiers de données. Les deux sont rejouables sans effet de bord.

## 6. Piège local : cache de données après une recréation de la base

Les listes de pays, de niveaux et d’unités sont mises en cache par Next.js (dossier `.next/cache/fetch-cache`, un jour). Une recréation de la base (`npm run db:reset`, `npm run test:db`) donne de **nouveaux identifiants** aux pays : si l’application a été construite avant, les tests de parcours de la géographie reçoivent d’anciens identifiants et la validation répond « pays inconnu ». Après toute recréation de la base, **reconstruire** (`npm run build`) ou supprimer `.next/cache/fetch-cache` avant de lancer les tests de parcours. Aucun effet en production : les identifiants des pays y sont stables (les données de départ sont idempotentes).

## 7. Unité sans nom dans la source

Un nom d’attente de la source (« N/A », « null »...) ne doit jamais être montré à un restaurateur. Le contrôle de qualité (`npm run geo:check`) refuse ce nom sur une unité visible. Ne rien inventer : déclarer l’unité dans `hiddenUnits` du fichier du pays (`scripts/geo/countries/<pays>.json`, code de lieu et raison), puis relancer `npm run geo:build -- <PAYS>` : l’unité est chargée **masquée** (`is_active` faux). Quand son vrai nom est connu (nouvelle version de la source, ou nom confirmé par une personne qui connaît la zone), retirer l’entrée de `hiddenUnits`. Exemple : l’arrondissement `SN010404` du Sénégal.

## 8. Activation du Sénégal (22/11/2026)

Le Sénégal est **actif** dans les données de départ locales (premier chargement de `002_countries.sql`), sur décision du propriétaire, après le recoupement de ses données ([geography-review-sn.md](../geography-review-sn.md)). Les environnements **déjà créés** (préproduction, production) ne se mettent pas à jour tout seuls : rejouer le script ne réécrit jamais `is_active` (décision d’exploitation). Pour chacun : (1) charger les données de départ du Sénégal (`004_country_bounds.sql` puis `005_geography_sn.sql`, voir [environments.md](environments.md), étape « Charger les données de départ ») ; (2) vérifier les effectifs (14 régions, 46 départements, 125 arrondissements dont 1 masqué) ; (3) activer le pays avec `update public.countries set is_active = true where iso2 = 'SN';`. Retour arrière : la même instruction avec `false` ; aucune donnée n’est perdue.

## 9. Les 23 autres pays (22/11/2026)

Les 23 autres pays sont importés, contrôlés et **activés dans les données de départ locales** (décision du propriétaire du 22/11/2026) : [geography-review-countries.md](../geography-review-countries.md) consigne la correspondance des niveaux validée, les points encore ouverts (licence d'origine de certains jeux, province de Djibloho, noms de niveaux de la Côte d'Ivoire) et la procédure d'activation des environnements déjà créés.

- **Deux modèles de classeur** : « standard » (`<iso3>_admin<N>`) et « legacy » (Rwanda, Tanzanie : `template: "legacy"` dans la configuration, avec `version` et `validOn` lues sur la fiche, car le classeur n'en porte pas). Un classeur qui porte une autre version ou plusieurs dates arrête l'import.
- **Centre absent** : permis (colonnes `center_lat` et `center_lon` vides des deux côtés : `centroid` reste vide) ; un centre renseigné d'un seul côté arrête l'import.
- **Nom absent** : la première autre langue renseignée sert de repli ; rien n'est inventé. Un nom d'attente reste refusé tant que l'unité est visible (section 7).
- **Test de base généré** : après tout import, `npm run geo:dbtest` régénère `supabase/tests/database/27-geography-imported-countries.test.sql` (niveaux, effectifs, unités masquées de chaque pays) ; un test Vitest vérifie qu'il est à jour.
- **Second recoupement des effectifs** : `npm run geo:crosscheck` interroge les métadonnées publiques de geoBoundaries (aucun jeu téléchargé) et consigne le résultat dans `scripts/geo/data/second-source-counts.json`. Un écart est un signal à expliquer, pas une erreur.
- **Activer un pays** : section 2, étape 7 ; pour charger et activer les 24 pays dans les bases hébergées (préproduction puis production), suivre pas à pas [geography-rollout.md](geography-rollout.md) (requête de contrôle, activation journalisée, retour arrière et journal des exécutions : **les deux projets hébergés ont été chargés le 22/11/2026, la production par erreur de désignation**).
