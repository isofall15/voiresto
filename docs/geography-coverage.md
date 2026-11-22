# Rapport de couverture géographique

- **Statut :** état au 22 novembre 2026 (phase 13) : les 24 pays sont importés et activés dans les données de départ locales (décision du propriétaire, 22/11/2026) ; les **deux projets hébergés** sont chargés depuis le 22/11/2026 (24 pays actifs, contrôle « ok » partout) : la **production**, par erreur de désignation (conservée sur décision du propriétaire), puis la **préproduction**. À tenir à jour à chaque import.
- **Sources :** [geography-strategy.md](geography-strategy.md), sections 4.4 et 11 ; `scripts/geo/` ; fiches publiques de la plateforme HDX consultées les 21 et 22/11/2026 ; [geography-review-countries.md](geography-review-countries.md) (détail des 23 autres pays).
- **Règle :** une donnée introuvable est **signalée ici, jamais comblée** (CLAUDE.md, section 8 : aucune donnée officielle inventée).

## 1. Résumé

| Question | Réponse |
| --- | --- |
| Pays chargés en base | **Les 24 pays** : le Sénégal (pays pilote, 185 unités, niveaux 1 à 3) et les 23 autres (13 721 unités, de 2 à 4 niveaux selon le pays), tous issus de la source officielle OCHA COD-AB. |
| Pays activés (`countries.is_active`) | **Les 24 pays**, dans les données de départ locales. Le **Sénégal** l'est depuis le 22/11/2026 (décision du propriétaire), après le recoupement de ses données avec une source indépendante ([geography-review-sn.md](geography-review-sn.md)) ; les **23 autres** le sont depuis le 22/11/2026 (décision du propriétaire, qui a validé la correspondance des niveaux). **Aucun pays n'a été relu par une personne qui connaît le pays**, les **deux projets hébergés** sont chargés et activés depuis le 22/11/2026 : la **production**, par erreur de désignation (le propriétaire a décidé de la conserver), et la **préproduction** ([runbooks/geography-rollout.md](runbooks/geography-rollout.md), section 7). |
| Autres pays du cahier | **23 pays importés et contrôlés automatiquement** (qualité, effectifs, second recoupement des effectifs), **validés et activés par le propriétaire le 22/11/2026**. **Risque accepté, non levé** : la licence d'origine de certains jeux (GADM pour la Guinée équatoriale, GAUL pour le Congo-Brazzaville et le Togo) n'est pas confirmée ([geography-review-countries.md](geography-review-countries.md), 4.1). Autres points ouverts : province de Djibloho, noms de niveaux de la Côte d'Ivoire, libellés génériques. |
| Niveaux « commune » et « ville ou village » du Sénégal | **Non couverts** : la source officielle ouverte retenue s'arrête au troisième niveau. Saisie contrôlée complémentaire en attendant (section 2.4). |
| Emprises des pays (contrôle des coordonnées GPS) | 24 pays sur 24 (Natural Earth 1:10m, domaine public). |
| Centres des unités | Absents de la source pour 7 pays (Burkina Faso, Centrafrique, Gabon, Mali, RDC, Rwanda, Tanzanie) et pour un niveau de l'Ouganda : chargés sans centre, rien n'est inventé. |

## 2. Pays pilote : Sénégal

### 2.1. Ce qui est chargé

| Profondeur | Nom local | Code | Niveau du cahier | Obligatoire | Unités chargées |
| --- | --- | --- | --- | --- | --- |
| 1 | Région | `region` | region | oui | 14 (attendu par la source : 14) |
| 2 | Département | `departement` | department | oui | 46 (attendu par la source : 46) |
| 3 | Arrondissement | `arrondissement` | arrondissement | non | 125 (attendu par la source : 125), dont 1 masquée |
| 4 | Commune | `commune` | commune | non | 0 (non importé) |
| 5 | Ville ou village | `localite` | locality | non | 0 (non importé) |

Chaque unité porte son code de lieu (P-code) de la source, son nom officiel, le centre fourni par OCHA, la source et la version (`administrative_regions.source`, `data_version`). Aucun polygone n'est stocké. Les noms ne sont pas traduits : la source ne fournit aucun nom dans une autre langue (colonne `translations` vide), l'interface affiche donc le nom officiel (français) dans toutes les langues.

### 2.2. Source, licence et version

| Élément | Valeur |
| --- | --- |
| Jeu de données | COD-AB Sénégal (limites administratives communes, niveaux 0 à 3) |
| Éditeur | OCHA Field Information Services Section (FISS), d'après les données du Gouvernement du Sénégal (2009), mises à jour par OCHA ROWCA |
| Page | https://data.humdata.org/dataset/cod-ab-sen |
| Licence | Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode), lue sur la fiche du jeu de données le 21/11/2026 |
| Version et validité | v02, valide pour la communauté humanitaire depuis le 20/05/2024 ; la fiche indique une revue d'exactitude et d'exhaustivité du 30/10/2025 |
| Fichier | `sen_admin_boundaries.xlsx`, empreinte SHA-256 `6ea6a22e7428aca7277935dc97ad6ab664ff3642f0871f9ec4ebfae2b2c4d23b` (vérifiée à chaque import ; une empreinte différente arrête l'import) |
| Récupération | 21/11/2026, par `npm run geo:build -- SN` |
| Attribution | La licence exige de citer la source : la page des mentions légales (à créer) la reprendra (geography-strategy.md, section 12). |

### 2.3. Vérifications effectuées

- **Effectifs conformes à la source** : la fiche annonce 14 régions, 46 départements et 125 arrondissements ; la base en contient exactement autant (test `26-geography-read-and-import.test.sql` et contrôle de qualité de `scripts/geo/`).
- **Hiérarchie** : aucun orphelin, aucun doublon de code, aucun cycle, chaque unité rattachée au niveau juste au-dessus, chaque région avec au moins un département, chaque département avec au moins un arrondissement (mêmes tests).
- **Plausibilité** : le centre de chaque unité est dans l'emprise du pays (-17.537 à -11.377 de longitude, 12.305 à 16.692 de latitude, avec une marge de 0,5 degré).
- **Rejeu** : le script de données de départ est idempotent (rejoué deux fois, la base ne change pas) ; la base se recrée de zéro avec les mêmes résultats (`npm run test:db`).
- **Recoupement avec une seconde source** : geoBoundaries publie les mêmes données gouvernementales reprises par OCHA ROWCA dans une version antérieure (14 régions, 45 départements, 121 arrondissements). L'écart (un département et quatre arrondissements de plus dans la version d'OCHA retenue) s'explique vraisemblablement par la différence de version de la même source (hypothèse **non vérifiée** : l'écart n'a pas été analysé unité par unité).

### 2.4. Ce qui n'est pas couvert

| Manque | Conséquence | Piste (aucune n'est appliquée sans décision) |
| --- | --- | --- |
| Communes (niveau 4) | Niveau déclaré, facultatif, sans unité : l'interface le saute. | Liste officielle des collectivités territoriales à obtenir auprès de l'administration ; à défaut, le tableau d'effectifs de l'ANSD (RGPHAE 2013, jeu HDX sous licence CC BY) donne la structure « ville et commune d'arrondissement ou communauté rurale » de 2013, qui date d'avant les dernières réformes. |
| Villes et villages (niveau 5) | Niveau déclaré, facultatif, sans unité : le restaurateur saisit sa localité dans la zone contrôlée, qui part à la modération (colonne `restaurants.manual_locality`). | GeoNames (CC BY 4.0, hiérarchie non officielle : rattachement à calculer et à contrôler), OpenStreetMap (licence ODbL : décision sur la question ouverte 16), Wikidata (CC0, couverture inégale). |
| Un arrondissement sans nom | L'arrondissement `SN010404` (département de Rufisque) s'appelle « N/A » **dans la source officielle elle-même**. Il est chargé tel quel (rien n'est inventé) mais **masqué** : `is_active` est faux, il n'est jamais proposé dans les listes (raison consignée dans `scripts/geo/countries/sn.json`). | Faire donner son vrai nom par une personne qui connaît la zone, puis retirer le masquage : voir [geography-review-sn.md](geography-review-sn.md), section 2. |
| Noms dans les autres langues | Le nom officiel (français) s'affiche dans les cinq langues. | Wikidata ou CLDR pour les noms principaux ; à relire. |
| Revue humaine du pays | Recoupées le 22/11/2026 avec une source indépendante (régions et départements conformes ; écarts d'arrondissements à confirmer), mais **pas relues par une personne qui connaît le Sénégal** ; le pays est actif. | À faire dès que possible : [geography-review-sn.md](geography-review-sn.md), section 3. |
| Rattachement des restaurants existants | Sans objet : aucun restaurant n'est encore enregistré. | — |

## 3. Les 23 autres pays du cahier : importés et activés

Sondage des fiches publiques « COD-AB » de la plateforme HDX (OCHA) du 21/11/2026 : licence, période, effectifs annoncés. Les 23 pays ont ensuite été **importés le 22/11/2026** (`npm run geo:build -- <PAYS>`). Le tableau ci-dessous garde les effectifs **annoncés par la fiche** ; ce qui est réellement chargé, la correspondance proposée avec les niveaux du cahier, les écarts et les points à confirmer sont dans [geography-review-countries.md](geography-review-countries.md). Un nom de niveau absent signifie que la fiche ne le précise pas sur la ligne lue.

| Pays | Fiche HDX | Licence | Niveaux annoncés par la fiche | Période de validité | Fiche mise à jour le | État |
| --- | --- | --- | --- | --- | --- | --- |
| Sénégal (SN) | `cod-ab-sen` | cc-by-igo | niveau 1 : 14 region ; niveau 2 : 46 departement ; niveau 3 : 125 arrondissement | 2024-05-20 → 2025-10-30 | 26/01/2026 | Chargé (niveaux 1 à 3) |
| Côte d’Ivoire (CI) | `cod-ab-civ` | cc-by-igo | niveau 1 : 33 District, Autonomous City ; niveau 2 : 108 Region ; niveau 3 : 510 Department | 2018-07-06 → 2025-10-30 | 14/08/2026 | Chargé, actif |
| Bénin (BJ) | `cod-ab-ben` | cc-by-igo | niveau 1 : 12 ; niveau 2 : 77 | 2019-08-16 → 2025-10-30 | 26/01/2026 | Chargé, actif |
| Togo (TG) | `cod-ab-tgo` | cc-by-igo | niveau 1 : 5 Region ; niveau 2 : 40 Prefecture ; niveau 3 : 373 | 2021-01-07 → 2025-10-30 | 26/01/2026 | Chargé, actif |
| Burkina Faso (BF) | `cod-ab-bfa` | cc-by-igo | niveau 1 : 17 Région ; niveau 2 : 47 Province ; niveau 3 : 351 Commune | 2025-08-01 → 2025-12-16 | 02/04/2026 | Chargé, actif |
| Mali (ML) | `cod-ab-mli` | cc-by-igo | niveau 1 : 20 Région ; niveau 2 : 160 Cercle | 2025-09-04 → 2025-09-04 | 02/04/2026 | Chargé, actif |
| Niger (NE) | `cod-ab-ner` | cc-by-igo | niveau 1 : 8 Region (Région) ; niveau 2 : 67 SD0 ; niveau 3 : 266 Commune | 2023-07-20 → 2025-10-30 | 26/01/2026 | Chargé, actif |
| Guinée-Bissau (GW) | `cod-ab-gnb` | cc-by-igo | niveau 1 : 9 ; niveau 2 : 39 | 2021-06-09 → 2024-10-24 | 14/08/2026 | Chargé, actif |
| Cameroun (CM) | `cod-ab-cmr` | cc-by-igo | niveau 1 : 10 Region (Région) ; niveau 2 : 58 Department (Département) ; niveau 3 : 360 Arrondissement | 2019-01-04 → 2025-10-30 | 26/01/2026 | Chargé, actif |
| République centrafricaine (CF) | `cod-ab-caf` | cc-by-igo | niveau 1 : 20 Préfecture ; niveau 2 : 85 Sous-préfecture | 2024-05-30 → 2026-03-06 | 01/04/2026 | Chargé, actif |
| Congo-Brazzaville (CG) | `cod-ab-cog` | cc-by-igo | niveau 1 : 12 Department ; niveau 2 : 89 District | 2019-06-17 → 2025-10-30 | 26/01/2026 | Chargé, actif |
| Gabon (GA) | `cod-ab-gab` | cc-by-igo | niveau 1 : 9 Province ; niveau 2 : 48 Departement | 2026-06-01 → 2026-06-01 | 08/09/2026 | Chargé, actif |
| Tchad (TD) | `cod-ab-tcd` | cc-by-igo | niveau 1 : 23 Province ; niveau 2 : 70 Departement | 2025-02-12 → 2025-10-30 | 26/01/2026 | Chargé, actif |
| Guinée équatoriale (GQ) | `cod-ab-gnq` | cc-by-igo | niveau 1 : 7 ; niveau 2 : 32 | 2021-07-15 → 2025-10-30 | 26/01/2026 | Chargé, actif |
| Nigeria (NG) | `cod-ab-nga` | cc-by-igo | niveau 1 : 37 State ; niveau 2 : 774 Local Governement Area ; niveau 3 : 714 Ward, partial coverage | 2019-04-17 → 2025-10-30 | 16/04/2026 | Chargé, actif |
| Ghana (GH) | `cod-ab-gha` | cc-by-igo | niveau 1 : 16 ; niveau 2 : 260 | 2021-03-08 → 2025-10-30 | 14/08/2026 | Chargé, actif |
| Guinée (GN) | `cod-ab-gin` | cc-by-igo | niveau 1 : 8 Region ; niveau 2 : 34 Prefecture ; niveau 3 : 340 Sub-prefecture | 2016-03-04 → 2024-10-24 | 26/01/2026 | Chargé, actif |
| Rwanda (RW) | `cod-ab-rwa` | cc-by-igo | non lisible sur la fiche | 2018-09-27 → 2025-01-09 | 09/06/2022 | Chargé, actif |
| Tanzanie (TZ) | `cod-ab-tza` | cc-by-igo | non lisible sur la fiche | 2018-10-19 → (sans fin) | 12/07/2023 | Chargé, actif |
| Kenya (KE) | `cod-ab-ken` | cc-by-igo | niveau 1 : 47 ; niveau 2 : 290 | 2019-10-31 → 2025-01-28 | 14/08/2026 | Chargé, actif |
| Ouganda (UG) | `cod-ab-uga` | cc-by-igo | niveau 1 : 4 Region ; niveau 2 : 135 District ; niveau 3 : 203 Sub-county, parish, village ; niveau 4 : 1520 | 2020-08-24 → 2026-09-21 | 24/09/2026 | Chargé, actif |
| Zambie (ZM) | `cod-ab-zmb` | cc-by-igo | niveau 1 : 10 ; niveau 2 : 116 ; niveau 3 : 156 ; niveau 4 : 1853 | 2023-06-29 → 2025-10-30 | 26/01/2026 | Chargé, actif |
| Malawi (MW) | `cod-ab-mwi` | cc-by-igo | niveau 1 : 3 ; niveau 2 : 32 ; niveau 3 : 433 | 2023-04-05 → 2024-10-04 | 26/01/2026 | Chargé, actif |
| Congo-Kinshasa (CD) | `cod-ab-cod` | cc-by-igo | niveau 1 : 26 Province ; niveau 2 : 164 Territory / Territorie ; niveau 3 : 519 Health zone / Zone de santé | 2019-09-11 → 2024-12-20 | 16/04/2026 | Chargé, actif |

### 3.1. Ce que le sondage et les contrôles automatiques ne disent pas

- La **justesse** des données (exhaustivité, noms, orthographe) : les contrôles automatiques vérifient la cohérence interne et les effectifs annoncés, pas la réalité du terrain ; une relecture par une personne qui connaît le pays reste à faire.
- La **hiérarchie du cahier** applicable : par exemple, la fiche de la Côte d'Ivoire annonce des districts, des régions et des départements ; celle du Cameroun des régions, des départements et des arrondissements ; celle de la RDC des provinces, des territoires et des zones de santé. Le niveau « commune » et le niveau « ville ou village » ne figurent pas sur la plupart des fiches.
- Les **niveaux plus fins** (communes, villages) : ils relèvent d'autres sources (organismes statistiques nationaux, GeoNames, OpenStreetMap), à décider.
- La **licence de chaque fichier** : seule la licence de la fiche est annoncée ; elle se relit au moment de chaque import (geography-strategy.md, section 1, principe 5).

### 3.2. Ordre prévu (plan de déploiement du cahier)

1. **Lot 1 : Sénégal** (pilote) : chargé et actif, à relire.
2. **Lot 2 : zone UEMOA** (Côte d'Ivoire, Bénin, Togo, Burkina Faso, Mali, Niger, Guinée-Bissau) : importé et actif.
3. **Lot 3 : zone CEMAC** (Cameroun, République centrafricaine, Congo, Gabon, Tchad, Guinée équatoriale) : importé et actif.
4. **Lot 4 : autres marchés** (Nigeria, Ghana, Guinée, Rwanda, Tanzanie, Kenya, Ouganda, Zambie, Malawi, RDC) : importé et actif.

Pour chaque pays, la chaîne est la même : un fichier `scripts/geo/countries/<pays>.json` (source, empreinte, niveaux locaux), puis `npm run geo:build -- <pays>`. Le lecteur des classeurs COD-AB est commun à tous les pays (même format) ; le fichier de configuration décrit seulement les niveaux du pays et leurs noms locaux ([runbooks/geography-import.md](runbooks/geography-import.md)).

## 4. Décisions et actions attendues du propriétaire

1. **Faire confirmer** par une personne qui connaît le Sénégal les points à vérifier de la fiche [geography-review-sn.md](geography-review-sn.md) (arrondissements différents de la source de recoupement), le pays étant déjà **actif**. Le niveau « arrondissement » est **facultatif** (décision du propriétaire du 22/11/2026, pour les villes sans arrondissement dans la source) ; à rouvrir si la relecture montre que tous les arrondissements sont connus.
2. **Décider** des sources des communes et des villes ou villages (section 2.4), en particulier la licence ODbL d'OpenStreetMap (question ouverte 16).
3. **Valider les 23 autres pays**, un par un, sur la fiche [geography-review-countries.md](geography-review-countries.md) : correspondance des niveaux, points signalés (section 4 de cette fiche), puis décision d'activer ou non. **Trancher en priorité** la licence d'origine des jeux issus de GADM (Guinée équatoriale) et de GAUL (Congo-Brazzaville, Togo), avant toute activation.
4. **Confirmer** l'ordre des lots d'activation.

## 5. Tenir ce rapport à jour

- `npm run geo:survey` relit les fiches des 24 pays et réécrit `scripts/geo/data/coverage-survey.json` ; `npm run geo:check` contrôle la qualité de tous les fichiers de données versionnés ; `npm run geo:crosscheck` compare les effectifs à ceux de geoBoundaries (résultat dans `scripts/geo/data/second-source-counts.json`) ; `npm run geo:dbtest` régénère le test de base `27-geography-imported-countries.test.sql` ; `npm run geo:hostedcheck` régénère la requête de contrôle des bases hébergées (`scripts/geo/hosted-check.sql`, guide [runbooks/geography-rollout.md](runbooks/geography-rollout.md)).
- À chaque import d'un pays : mettre à jour la section 1, ajouter la section du pays sur le modèle de la section 2, et mettre à jour [geography-strategy.md](geography-strategy.md), section 4.4.
