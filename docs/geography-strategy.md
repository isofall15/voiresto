# Stratégie des données géographiques

- **Statut :** proposition de la phase 1, à valider avant la phase 5.
- **Date :** 19 novembre 2026.
- **Note de la phase 6 :** la table de subdivisions réalisée s'appelle `administrative_regions` (et non `administrative_units`), avec les noms traduits dans une colonne `translations` et la provenance dans les colonnes `source` et `data_version` ; les écarts sont listés dans [database.md](database.md), section 0.2. Les 24 pays sont chargés et leurs données vérifiées : section 4.3.
- **Note de la phase 13 :** les subdivisions des 24 pays (Sénégal : pays pilote ; 23 autres : importées ; les 24 pays sont activés dans les données de départ locales) et leurs emprises sont chargées ; sources, licences et vérifications : section 4.4 ; état pays par pays et lacunes : [geography-coverage.md](geography-coverage.md) ; mise en œuvre : sections 9 et 10, guide [runbooks/geography-import.md](runbooks/geography-import.md).
- **Sources :** cahier des charges, parties 2.1, 4.2, 4.3 et 14 ; CLAUDE.md (aucune donnée officielle inventée).
- **Documents liés :** [database.md](database.md), [architecture.md](architecture.md), [roles-permissions.md](roles-permissions.md).

Ce document définit comment Nearesto collecte, normalise, stocke et met à jour les subdivisions administratives de chaque pays, sans jamais imposer de subdivision qui n'existe pas. Il ne contient aucune donnée : aucune liste de régions, de communes ou de villages n'est écrite de mémoire. Toute donnée sera importée depuis une source vérifiée et tracée.

## 1. Principes

1. **Le pays commande.** La hiérarchie de chaque pays est décrite par des données (table de correspondance), pas par du code. Ajouter un pays ne demande aucune modification du schéma ni de l'interface.
2. **Aucune subdivision artificielle.** Un niveau qui n'existe pas dans un pays n'est ni affiché ni exigé.
3. **Chaque donnée a une provenance.** Source, version, licence et empreinte de chaque import sont enregistrées.
4. **Les sources officielles priment**, puis les jeux de données ouverts de référence, puis les contributions communautaires.
5. **La licence est vérifiée avant l'import**, jamais après.
6. **La donnée évolue** : fusions, créations et changements de nom sont gérés sans casser les restaurants déjà enregistrés.
7. **Légèreté.** On ne stocke ni polygones ni cartes : noms, hiérarchie, codes et centroïdes suffisent à la saisie et à la recherche (le cahier n'impose aucune carte).

## 2. Le problème : des hiérarchies qui diffèrent

Le cahier décrit la chaîne Pays → Région → Département → Arrondissement → Commune → Ville ou village, tout en précisant que « les pays dont le découpage administratif ne correspond pas exactement à cette hiérarchie devront disposer d'un mécanisme de correspondance adapté, sans imposer artificiellement des subdivisions inexistantes ». Les exemples suivants sont **indicatifs** : ils illustrent le type de différences à gérer et seront confirmés ou corrigés par la source officielle de chaque pays lors de l'import.

```mermaid
flowchart TB
  subgraph A["Exemple A : six niveaux comme dans le cahier"]
    A1["Pays"] --> A2["Région"] --> A3["Département"] --> A4["Arrondissement"] --> A5["Commune"] --> A6["Ville ou village"]
  end
  subgraph B["Exemple B : l'arrondissement est sous la commune"]
    B1["Pays"] --> B2["Département"] --> B3["Commune"] --> B4["Arrondissement"] --> B5["Village ou quartier de ville"]
  end
  subgraph C["Exemple C : trois niveaux seulement"]
    C1["Pays"] --> C2["Comté"] --> C3["Sous-comté"] --> C4["Ward"]
  end
```

Constats :

- Le nombre de niveaux varie (de trois à cinq ou six selon les pays).
- Les noms et l'ordre des niveaux varient : l'arrondissement peut se trouver au-dessus ou au-dessous de la commune, selon le pays.
- Certains niveaux n'existent que pour certaines zones d'un même pays.
- Dans certains pays, circonscriptions administratives et collectivités territoriales ne s'emboîtent pas strictement.
- Le dernier niveau officiel peut être trop grossier pour un restaurant (un quartier ou un village n'y figure pas).

Le cahier dit que chaque sélection filtre le niveau inférieur : cette propriété est conservée telle quelle. Ce qui devient flexible, c'est la liste des niveaux (question ouverte 14 de [architecture.md](architecture.md)).

## 3. Modèle générique

### 3.1. Tables

```mermaid
erDiagram
  COUNTRIES ||--o{ COUNTRY_ADMIN_LEVELS : "définit les niveaux"
  COUNTRIES ||--o{ ADMINISTRATIVE_UNITS : "contient"
  COUNTRY_ADMIN_LEVELS ||--o{ ADMINISTRATIVE_UNITS : "type"
  ADMINISTRATIVE_UNITS ||--o{ ADMINISTRATIVE_UNITS : "parent de"
  ADMINISTRATIVE_UNITS ||--o{ ADMINISTRATIVE_UNIT_NAMES : "nom par langue"
  GEO_IMPORT_BATCHES ||--o{ ADMINISTRATIVE_UNITS : "provenance"
  ADMINISTRATIVE_UNITS ||--o{ ADMINISTRATIVE_UNIT_SUGGESTIONS : "sous"

  COUNTRY_ADMIN_LEVELS {
    uuid id PK
    uuid country_id FK
    smallint depth
    text code
    jsonb labels
    text slot
    boolean is_required
  }
  ADMINISTRATIVE_UNITS {
    uuid id PK
    uuid country_id FK
    uuid level_id FK
    uuid parent_id FK
    text name
    text name_search
    text external_ref
    boolean is_active
    uuid replaced_by_id FK
    uuid import_batch_id FK
  }
  GEO_IMPORT_BATCHES {
    uuid id PK
    text source_code
    text source_version
    text licence_code
    timestamptz retrieved_at
    text checksum_sha256
  }
```

- **`country_admin_levels`** (table de correspondance des niveaux propres à chaque pays). Une ligne par niveau et par pays : `depth` (rang dans le pays, à partir de 1), `code` (identifiant du niveau dans ce pays), `labels` (libellés par langue, par exemple « Département » en français), `slot` (rattachement facultatif à un champ du cahier : région, département, arrondissement, commune, localité), `is_required` (le restaurateur doit-il choisir ce niveau ?). Un pays ne déclare que les niveaux qui existent.
- **`administrative_units`** : table hiérarchique unique. `parent_id` pointe vers l'unité parente ; `level_id` indique son niveau propre au pays. Règles : le parent appartient au même pays ; la profondeur du parent est strictement inférieure à celle de l'enfant (un niveau peut être sauté lorsqu'une unité n'a pas d'intermédiaire) ; la combinaison pays, niveau, parent et nom normalisé est unique.
- **`administrative_unit_names`** : noms de chaque unité par langue de l'interface ; `administrative_units.name` porte le nom officiel.
- **`geo_import_batches`** : provenance et licence de chaque import.
- **`administrative_unit_suggestions`** : localités proposées par des restaurateurs, en attente de validation.

### 3.2. Comportement du formulaire géographique

1. Le restaurateur choisit un pays.
2. L'interface lit les niveaux de ce pays dans l'ordre de `depth`, avec leurs libellés dans la langue courante.
3. Pour chaque niveau, elle propose uniquement les enfants de l'unité choisie au niveau précédent.
4. Si l'unité choisie n'a aucun enfant au niveau suivant, ce niveau est sauté.
5. Si la localité cherchée est absente, le restaurateur peut saisir son nom dans une zone contrôlée (section 8) ; le restaurant est alors rattaché à l'unité la plus fine connue.
6. Le serveur revalide la cohérence de la chaîne complète (appartenance au pays, parenté, niveaux), sans se fier à l'interface.

Le restaurant stocke l'unité la plus fine connue (`admin_unit_id`) et la liste de ses ancêtres (`admin_path`). Les filtres de recherche par pays, région ou ville s'appuient sur ce chemin sans requête récursive ([database.md](database.md), section 6).

### 3.3. Correspondance avec les champs du cahier

| Champ du cahier | Traitement |
| --- | --- |
| Pays | Obligatoire ; table `countries` |
| Région, département, arrondissement, commune | Affichés **seulement si le pays possède ce niveau**, avec le libellé local ; obligatoires selon `is_required` |
| Ville ou village | Dernier niveau de la hiérarchie, ou saisie contrôlée si absent des données |
| Quartier | Obligatoire ; texte contrôlé avec suggestions tirées des restaurants existants (question ouverte 15) |

C'est la précision de la partie 4.2 du cahier sur les découpages différents qui justifie ce traitement. Elle remplace l'obligation de renseigner six niveaux fixes par l'obligation de renseigner tous les niveaux réels du pays.

## 4. Sources candidates et licences

Contrôle de fiabilité : les licences de GADM et de geoBoundaries ont été vérifiées dans leurs pages officielles ou dans des sources secondaires le 19 novembre 2026 ; GeoNames n'a été retrouvé que dans une source secondaire. Les autres lignes proviennent de connaissances générales non revérifiées. **La licence de chaque source sera relue sur sa page officielle, et conservée dans `geo_import_batches`, avant tout import.**

### 4.1. Hiérarchie administrative et noms

| Source | Contenu utile | Licence | Usage proposé | Précautions |
| --- | --- | --- | --- | --- |
| Organismes statistiques et administratifs nationaux (par exemple l'agence nationale de statistique de chaque pays, les textes officiels de découpage) | Hiérarchie officielle, noms, codes, textes de loi | Propre à chaque institution ; à demander ou à lire pays par pays | Source de vérité de la hiérarchie et des noms officiels | Formats variables ; mise à jour irrégulière ; autorisation de réutilisation à obtenir si absente |
| OCHA, jeux de limites administratives communes (COD-AB), publiés sur la plateforme HDX | Limites, noms et codes de lieux normalisés (« P-codes ») pour de nombreux pays | Indiquée sur la fiche de chaque jeu de données ; à vérifier un par un | Squelette de la hiérarchie et codes de rapprochement lorsque le pays est couvert | Couverture et niveau de détail inégaux ; version et date à enregistrer |
| geoBoundaries | Limites administratives de plusieurs niveaux, métadonnées de provenance | Licence Creative Commons Attribution 4.0 pour le jeu ouvert, avec des exceptions possibles par frontière : lire la métadonnée de chaque jeu | Contrôle croisé, emprises, centroïdes | Peu de noms multilingues ; certaines frontières ont une licence différente |
| OpenStreetMap | Limites administratives et lieux (villes, villages, quartiers) | Open Database License (ODbL) : attribution et partage à l'identique pour les bases dérivées | Complément pour les villages et les quartiers lorsque la licence est acceptée (question ouverte 16) | Couverture très inégale ; données saisies par des contributeurs, non officielles ; obligations d'attribution à afficher |
| GeoNames | Répertoire de lieux, codes de subdivisions, noms alternatifs | Creative Commons Attribution 4.0 (à confirmer sur le site officiel) | Noms alternatifs, localités, recoupement | Hiérarchie non officielle ; qualité variable |
| Wikidata | Identifiants croisés, noms multilingues, codes ISO de subdivisions | Domaine public (CC0) | Noms dans les cinq langues, recoupement | Couverture inégale ; données collaboratives |
| Natural Earth | Pays et premières subdivisions à petite échelle | Domaine public | Emprises de pays, contrôle de plausibilité | Échelle trop grossière pour les niveaux fins |
| Overture Maps (thème des divisions) | Divisions administratives dérivées de plusieurs sources | Variable selon le thème et l'origine des données (une partie dérivée d'OpenStreetMap relève de l'ODbL) ; à vérifier | Recoupement uniquement | Ne pas en faire une source primaire sans lecture de la licence du thème |
| **GADM** | Limites administratives mondiales | **Usage non commercial uniquement ; redistribution et usage commercial interdits sans autorisation préalable** | **Exclue** pour Nearesto (service payant), sauf accord écrit | Très répandue dans les outils : vérifier qu'aucun import ne s'en inspire par inadvertance |

### 4.2. Référentiels du pays (indicatifs, devises, fuseaux, noms)

| Besoin | Source candidate | Licence | Précautions |
| --- | --- | --- | --- |
| Codes de pays | Norme ISO 3166-1, relayée par des listes ouvertes | Le texte de la norme est protégé ; la réutilisation des codes est à vérifier | Utiliser une liste ouverte publiée avec une licence claire |
| Indicatifs téléphoniques | Plan de numérotation de l'Union internationale des télécommunications (recommandation E.164) | À vérifier | Recouper avec une autre source avant import |
| Devises et unité minimale | Liste ISO 4217 publiée par l'organisme d'enregistrement | À vérifier | Contrôler l'exposant (nombre de décimales) devise par devise |
| Fuseaux horaires | Base de données de fuseaux de l'IANA | Domaine public | Un pays peut compter plusieurs fuseaux : le restaurant porte le sien |
| Noms de pays et de langues dans cinq langues | Données de localisation Unicode (CLDR) | Licence Unicode, permissive | Vérifier les formes en arabe |

Aucune de ces valeurs n'est saisie de mémoire dans les jeux de données : elles sont importées, contrôlées par un script, et relues par une personne.

### 4.3. Données chargées en phase 6 : sources et vérification

Les fichiers `supabase/seed/001_currencies.sql` et `002_countries.sql` chargent 12 devises et les **24 pays du cahier** (partie 2.1). Aucune valeur n'a été saisie de mémoire : chacune a été lue dans une source publiée, puis **recoupée avec une seconde source indépendante**. Vérification du 19 novembre 2026. Les sources sont aussi citées en tête des fichiers de seed.

| Donnée | Source principale (version, date) | Recoupement | Résultat |
| --- | --- | --- | --- |
| Codes ISO 3166-1 alpha-2, alpha-3 et code numérique | Unicode CLDR 49 (`release-49`, 21/10/2026), `common/supplemental/supplementalData.xml`, éléments `territoryCodes` | Tableau M49 de la Division de statistique de l'ONU, colonnes « ISO-alpha3 code » et « M49 code » (https://unstats.un.org/unsd/methodology/m49/ ; la page n'affiche pas de date) | **24 pays concordants** (alpha-3 et code numérique) |
| Noms des pays en français, anglais, espagnol, portugais et arabe | Unicode CLDR 49, `common/main/{fr,en,es,pt,ar}.xml` (noms d'affichage sans variante) | Noms anglais de l'ONU (M49) et de la liste ISO 4217 : cohérents | 24 pays × 5 langues. Les noms français de la RDC et du Congo sont les formes courtes de CLDR (« Congo-Kinshasa », « Congo-Brazzaville »), pas les noms officiels longs |
| Indicatifs téléphoniques | UIT, annexe du bulletin d'exploitation n° 1114 : liste des indicatifs E.164 attribués, 15/12/2016 (https://www.itu.int/dms_pub/itu-t/opb/sp/T-SP-E.164D-2016-PDF-E.pdf) | Métadonnées de libphonenumber (`PhoneNumberMetadata.xml`, licence Apache-2.0), consultées le 19/11/2026 | **24 pays concordants** |
| Devises et nombre de décimales | ISO 4217, liste « list one » publiée par l'agence de maintenance SIX Group, édition du 17/09/2026 (https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml) | CLDR 49, `currencyData` (devise en cours par pays) | **12 devises, 24 pays concordants.** Les entités de la liste ISO pour XOF sont exactement les huit pays de la zone UEMOA, et pour XAF les six de la zone CEMAC |
| Fuseaux horaires | Base IANA tzdb 2026f, `zone.tab` (https://data.iana.org/time-zones/tzdb/zone.tab) | Chaque nom est aussi contrôlé par la base de fuseaux de PostgreSQL 17 (déclencheur de la table `countries` et test pgTAP) | 24 fuseaux valides. **La RDC en compte deux** (`Africa/Kinshasa`, ouest, et `Africa/Lubumbashi`, est) : le fuseau par défaut est celui de la capitale ; chaque restaurant portera le sien |
| Zone UEMOA | Page « Etats membres de l'UMOA » de la BCEAO (https://www.bceao.int/fr/etats-membres) : « Les huit (8) Etats membres de l'UMOA sont : le Bénin, le Burkina, la Côte d'Ivoire, la Guinée-Bissau, le Mali, le Niger, le Sénégal et le Togo » | Entités de la devise XOF dans ISO 4217 (mêmes huit pays) | Huit pays. **Le site de l'UEMOA lui-même (uemoa.int) n'a pas pu être lu** : erreur de certificat TLS, que je n'ai pas contournée. L'UMOA (union monétaire) et l'UEMOA (union économique) ont les mêmes huit membres |
| Zone CEMAC | Page d'accueil de la CEMAC (https://www.cemac.int/), section « États Membres » : « Les six pays qui composent la Communauté Économique et Monétaire de l'Afrique Centrale » : Cameroun, Centrafrique, Congo, Gabon, Guinée équatoriale, Tchad | Entités de la devise XAF dans ISO 4217 (mêmes six pays) | Six pays |
| Langues officielles | Unicode CLDR 49, `supplementalData.xml`, `territoryInfo` (`languagePopulation`, statut officiel) | Aucun | Base de la langue par défaut (voir ci-dessous) |

**Langue par défaut (`default_locale`).** C'est un choix de produit appuyé sur des données officielles, pas une donnée officielle. Règle appliquée : la langue officielle du pays qui fait partie des cinq langues de l'interface ; si plusieurs en font partie, celle dont la part de population (CLDR) est la plus élevée. Cas à plusieurs langues : Cameroun (fr 68 %, en 38 % : **fr**), Tchad (ar 17 %, fr 13 % : **ar**), Guinée équatoriale (es 87 %, fr 29 % : **es**), Rwanda (en 15 %, fr 5,8 % : **en**). Tous les autres pays n'ont qu'une langue officielle parmi les cinq (français, anglais ou portugais pour la Guinée-Bissau).

**Ce qui n'a pas été vérifié, ou reste à décider.**

- Le navigateur de la norme ISO 3166 (iso.org/obp) n'a pas été consulté : les codes ISO s'appuient sur CLDR et sur le tableau de l'ONU.
- La liste d'indicatifs de l'UIT lisible publiquement est l'édition de 2016 ; la base E.164 à jour est réservée aux membres de l'UIT. Les indicatifs de ces pays n'ont pas changé et concordent avec libphonenumber.
- La page des États membres de l'UEMOA n'a pas été lue (voir plus haut).
- Décisions de produit à confirmer : la langue par défaut des quatre pays à plusieurs langues officielles (Tchad en arabe, en particulier) ; la politique du téléphone, fixée à « facultatif » partout (question ouverte 1) ; l'activation des pays, tous inactifs au chargement (pays pilote : question ouverte 13).
- Les moyens de paiement par pays (`country_payment_methods`) et les subdivisions administratives ne sont pas chargés : les premiers dépendent des prestataires retenus, les secondes sont importées au prompt 13.

### 4.4. Données chargées en phase 13 : les 24 pays et leurs emprises

Vérification des 21 et 22 novembre 2026. Aucune valeur n'a été saisie de mémoire : tout est lu dans une source publiée, contrôlé par script, puis écrit dans des fichiers versionnés (`scripts/geo/data/`) et dans des scripts de données de départ **générés** (`supabase/seed/004_country_bounds.sql` et `005_geography_<pays>.sql`, « ne pas modifier à la main »).

| Donnée | Source (version, date) | Licence lue | Contrôles | Résultat |
| --- | --- | --- | --- | --- |
| Régions, départements et arrondissements du Sénégal (noms, codes de lieu, parenté, centres) | COD-AB Sénégal (limites administratives communes, niveaux 0 à 3), OCHA Field Information Services Section (FISS), d'après les données du Gouvernement du Sénégal (2009), mises à jour par OCHA ROWCA ; version v02, valide depuis le 20/05/2024, revue d'exactitude et d'exhaustivité du 30/10/2025 (https://data.humdata.org/dataset/cod-ab-sen) ; fichier `sen_admin_boundaries.xlsx`, SHA-256 `6ea6a22e7428aca7277935dc97ad6ab664ff3642f0871f9ec4ebfae2b2c4d23b` | Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO), lue sur la fiche du jeu de données le 21/11/2026 | Effectifs égaux à ceux de la fiche (14, 46, 125) ; aucun orphelin, doublon de code ni cycle ; parent d'un niveau plus haut ; centres dans l'emprise du pays ; rejeu sans doublon ; tests pgTAP | 185 unités chargées, aucun problème |
| Subdivisions des 23 autres pays (noms, codes de lieu, parenté, centres quand la source en publie) | COD-AB d'OCHA de chaque pays (fiche `cod-ab-<iso3>` sur HDX), deux modèles de classeur lus : « standard » (21 pays) et « legacy » (Rwanda, Tanzanie : version et date lues sur la fiche) ; chaque fichier est vérifié par son empreinte SHA-256, consignée dans `scripts/geo/countries/<pays>.json` | CC BY-IGO annoncée par la fiche de chaque pays (le jeu d'origine de certains pays, GADM ou GAUL, peut avoir d'autres conditions : **à faire confirmer**, voir [geography-review-countries.md](geography-review-countries.md), 4.1) | Mêmes contrôles que le Sénégal ; effectifs égaux à ceux de la fiche ; second recoupement des **effectifs** avec geoBoundaries (écarts expliqués par le millésime, non analysés unité par unité) ; centre dans l'emprise du pays | 13 721 unités chargées, **pays activés** (décision du propriétaire du 22/11/2026) |
| Emprises des 24 pays (rectangle englobant) | Natural Earth, Admin 0 – Countries, **1:10m**, version v5.1.2 (dépôt `nvkelso/natural-earth-vector`), SHA-256 `239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255` (le fichier 1:50m, utilisé jusqu'au 21/11/2026, omet l'île d'Annobón de la Guinée équatoriale) | Domaine public, sans autorisation ni mention obligatoire (page « Terms of use » lue le 21/11/2026) | Codes alpha-3 **et** alpha-2 recoupés pour chaque pays ; bornes ordonnées et dans le globe (contrainte de la base) | 24 emprises, arrondies vers l'extérieur à trois décimales |

Choix et limites de la phase 13 :

- **Les 23 autres pays** suivent la même règle : les niveaux de la source sont rangés dans les emplacements du cahier (région, département, arrondissement, commune) **selon une proposition que le propriétaire a validée le 22/11/2026** ([geography-review-countries.md](geography-review-countries.md), section 3) ; les deux premiers niveaux sont obligatoires, les suivants facultatifs ; un niveau de la source qui n'est pas une unité administrative ou dont la couverture est partielle n'est pas importé (RDC : zones de santé ; Nigeria : wards ; Rwanda : cellules) ; un libellé que la source ne donne pas reste générique (« Subdivision ») ; **ces pays sont activés** (voir ci-dessous).
- **Seuls les niveaux officiels disponibles sont chargés** : région, département et arrondissement (Sénégal). Les niveaux « commune » et « ville ou village » sont **déclarés** pour le Sénégal (le pays les possède), **facultatifs** et **sans unité** : la source officielle ouverte retenue s'arrête au troisième niveau. Aucune unité n'est inventée pour combler le trou : la saisie contrôlée (section 8) le couvre, et le rapport de couverture ([geography-coverage.md](geography-coverage.md), section 2.4) liste les pistes.
- **Région et département sont obligatoires** (`country_admin_levels.is_required`) : un restaurant du Sénégal ne peut passer « en attente de paiement » ou « actif » sans eux (déclencheur `restaurants_validate_geography`). **L'arrondissement est facultatif** (décision du propriétaire du 22/11/2026, qui modifie le cahier) : les villes que la source officielle ne place dans aucun arrondissement ne se voient pas imposer une subdivision qui n'existe pas (cahier, partie 4.2).
- **Nom local des niveaux** : en français seulement (langue officielle du pays). Aucune traduction d'un terme administratif n'est inventée : l'interface retombe sur la langue officielle du pays, puis sur un libellé générique traduit.
- **Noms des unités** : la source ne fournit aucun nom dans une autre langue : `translations` reste vide, le nom officiel s'affiche dans les cinq langues.
- **Le Sénégal est actif** depuis le 22/11/2026, sur décision du propriétaire, après un recoupement de ses données avec une source indépendante ([geography-review-sn.md](geography-review-sn.md)) ; la relecture par une personne qui connaît le pays reste à faire pour les points signalés. **Les 23 autres pays sont activés** depuis le 22/11/2026, sur décision du propriétaire, qui a validé la correspondance des niveaux ([geography-review-countries.md](geography-review-countries.md)). **Risques acceptés par le propriétaire, non levés** : la licence d'origine des jeux issus de GADM (Guinée équatoriale) et de GAUL (Congo-Brazzaville, Togo) n'est pas confirmée ; aucun pays n'a été relu par une personne qui connaît le pays. Retour arrière : désactiver le pays (`is_active` faux), sans perte de données.
- **Unité sans nom dans la source : masquée.** La source officielle nomme « N/A » l'arrondissement `SN010404` (département de Rufisque). Le nom n'est pas inventé : l'unité est chargée **masquée** (`is_active` faux, raison consignée dans `hiddenUnits` du fichier `scripts/geo/countries/sn.json`), donc jamais proposée dans les listes ; le contrôle de qualité refuse tout nom d'attente (« N/A », « null »...) sur une unité visible. Décision du propriétaire du 22/11/2026, en attendant le vrai nom ([geography-review-sn.md](geography-review-sn.md), section 2).
- **Sources non utilisées pour le pilote** : GADM (exclue, section 4.1), GeoNames, OpenStreetMap, Wikidata et les tableaux de l'ANSD (candidates pour les niveaux fins, à décider).
- **Attribution** : la licence CC BY-IGO exige de citer la source ; la page des mentions légales (à créer) la reprendra.

## 5. Processus de collecte et de normalisation par pays

```mermaid
flowchart TD
  P1["1. Inventaire : hiérarchie officielle du pays"] --> P2["2. Choix des sources et lecture des licences"]
  P2 --> P3["3. Récupération brute hors du dépôt, empreinte et date enregistrées"]
  P3 --> P4["4. Normalisation en tables de préparation"]
  P4 --> P5["5. Contrôles automatiques"]
  P5 --> P6{"Contrôles réussis ?"}
  P6 -- Non --> P4
  P6 -- Oui --> P7["6. Revue humaine par une personne connaissant le pays"]
  P7 --> P8["7. Import idempotent dans supabase/seed"]
  P8 --> P9["8. Rapport d'import et mise en service du pays"]
```

1. **Inventaire.** Décrire la hiérarchie officielle du pays (niveaux, noms, ordre, existence partielle) à partir des textes et de l'organisme de statistique. Résultat : les lignes de `country_admin_levels`.
2. **Choix des sources.** Une source primaire par pays, des sources de recoupement, licence lue et consignée.
3. **Récupération.** Les fichiers bruts ne sont pas versionnés dans le dépôt (poids, licence) ; seuls leur adresse, leur version et leur empreinte le sont. Un script de `scripts/` automatise le téléchargement et la vérification de l'empreinte.
4. **Normalisation** (section 6).
5. **Contrôles automatiques :** aucun orphelin ; parent du même pays et de profondeur inférieure ; pas de doublon ; noms non vides ; effectifs par niveau comparés aux chiffres officiels avec un seuil d'écart documenté ; centroïdes situés dans l'emprise du pays ; codes de source uniques.
6. **Revue humaine :** une personne qui connaît le pays relit les niveaux, les libellés locaux et un échantillon d'unités. Le résultat de la revue est consigné.
7. **Import :** script idempotent (rejouable sans doublons grâce au code de source), exécuté en préproduction puis en production, avec rapport (créées, mises à jour, désactivées).
8. **Mise en service :** le pays n'est activé (`is_enabled`) qu'une fois les contrôles et la revue réussis.

Le volume des localités fines (villages, quartiers) peut être important. Le jeu de départ de `supabase/seed/` se limite aux niveaux officiels jusqu'à la commune ou à son équivalent ; les localités plus fines arrivent progressivement, par import après décision de licence et par suggestions validées.

### 5.1. Outils (phase 13)

| Commande | Rôle |
| --- | --- |
| `npm run geo:build -- <pays>` | Étapes 3 à 5 : téléchargement vérifié (hôte autorisé, taille et délai bornés, empreinte SHA-256 contrôlée), lecture du classeur, normalisation, contrôles de qualité, puis écriture du fichier de données et du script de données de départ. Une empreinte différente **arrête** l'import. |
| `npm run geo:check` | Contrôle de qualité de tous les fichiers de données versionnés (même contrôle que dans la suite de tests). |
| `npm run geo:bounds` | Emprises des 24 pays (Natural Earth) : fichier de données et script de données de départ. |
| `npm run geo:survey` | Sondage des fiches publiques des 24 pays (aucun téléchargement de données) pour le rapport de couverture. |

Les scripts n'ont **aucune dépendance** ajoutée (lecteurs ZIP et XLSX écrits pour le projet, CLAUDE.md, section 2) et n'emploient **aucune clé de service** : ils ne parlent pas à la base. Ils produisent des fichiers ; la base les reçoit par `supabase db reset` (local) ou par la procédure de données de départ de [runbooks/environments.md](runbooks/environments.md). Procédure complète : [runbooks/geography-import.md](runbooks/geography-import.md).

## 6. Règles de normalisation

- Texte Unicode normalisé (forme NFC), espaces superflus supprimés, apostrophes et tirets typographiques unifiés pour la clé de recherche.
- Le nom officiel est conservé tel quel dans `name` ; la clé `name_search` est en minuscules, sans accents ni ponctuation, pour la recherche et l'autocomplétion.
- Noms par langue dans `administrative_unit_names` ; à défaut de traduction, le nom officiel est affiché.
- Identifiant stable de la source (`external_ref`) conservé pour permettre les mises à jour par comparaison.
- Les homonymes sont légitimes lorsqu'ils ont des parents différents ; ils sont départagés par la chaîne complète affichée.
- Aucune unité « technique » ou « autre » n'est créée pour combler un trou : une absence est traitée par saisie contrôlée.

## 7. Mise à jour

- **Fréquence :** revue annuelle de chaque pays actif, et revue immédiate lors d'un changement officiel connu (création, fusion, scission, renommage).
- **Principe :** on compare le nouvel import à l'ancien par `external_ref`, on classe les écarts (ajout, renommage, déplacement, fusion, scission, suppression) et on les fait valider avant application.
- **Aucune suppression physique** d'une unité utilisée : elle est désactivée (`is_active`) et reliée à son remplaçante (`replaced_by_id`). Les restaurants rattachés à une unité désactivée continuent de s'afficher ; leur propriétaire reçoit une notification pour confirmer la nouvelle localité.
- **Traçabilité :** chaque import crée une ligne dans `geo_import_batches` ; chaque changement manuel est inscrit dans `audit_logs` (permission `geography:manage`).
- **Veille :** liste des organismes officiels à consulter par pays, tenue dans le guide d'exploitation (phase 13).

## 8. Saisie contrôlée complémentaire

Lorsqu'une localité manque dans les données (cahier, partie 4.2) :

```mermaid
flowchart TD
  S1["Le restaurateur ne trouve pas sa localité"] --> S2["Il saisit un nom sous l'unité la plus fine connue"]
  S2 --> S3["Contrôle serveur : longueur, caractères, limitation de débit, doublons évidents"]
  S3 --> S4["Suggestion enregistrée, restaurant rattaché à l'unité parente avec la localité en attente"]
  S4 --> S5{"Décision d'un administrateur"}
  S5 -- Approuvée --> S6["Création de l'unité, restaurant rattaché"]
  S5 -- Doublon --> S7["Rattachement à l'unité existante"]
  S5 -- Refusée --> S8["Notification au restaurateur"]
```

- Une suggestion ne crée jamais directement une unité : la validation relève de `geography:manage`.
- Le texte saisi est du texte brut ; il est échappé à l'affichage.
- Le nombre de suggestions par utilisateur et par jour est limité.

## 9. Coordonnées GPS et cohérence

- La position du restaurant est indépendante de la géographie administrative : elle est saisie ou lue par le téléphone et validée côté serveur (bornes, emprise du pays).
- Les emprises de pays proviennent d'une source de plausibilité (section 4) ; elles servent à détecter les inversions de latitude et de longitude, pas à interdire un point proche d'une frontière.
- La position n'est pas obligatoirement contenue dans les limites de l'unité administrative choisie : les centroïdes seuls sont stockés. Un écart important déclenche un avertissement, pas un refus.


**Mise en œuvre (phase 13).** L'emprise de chaque pays est dans quatre colonnes de `countries` (`bbox_west`, `bbox_south`, `bbox_east`, `bbox_north`) ; un pays sans emprise n'a aucun contrôle de plausibilité. Le serveur (`validateLocationAction`, fonction `checkPointPlausibility`) renvoie des **avertissements**, jamais un refus de frontière : `outside_country` (point à plus de 0,5 degré, soit environ 55 km, de l'emprise) et `maybe_swapped` (en plus, latitude et longitude échangées tomberaient dans le pays). Le point (0, 0) et les valeurs hors bornes sont refusés par le schéma des coordonnées. Les composants `GeoPointInput` (position du restaurant, bouton « Utiliser ma position », saisie manuelle, aucune carte) et `GeoSelect` (cascade) sont dans `src/features/geography/components/`.

## 10. Diffusion des listes dépendantes

- Les listes de niveaux et d'enfants sont des données publiques qui changent rarement : elles sont servies en lecture seule, avec mise en cache de longue durée et invalidation lors d'un import.
- Les réponses ne contiennent que l'identifiant et le nom (dans la langue courante), triés ; la taille de chaque réponse reste faible pour les réseaux lents.
- La recherche par nom d'unité s'appuie sur l'index de similarité du champ de recherche ([database.md](database.md), section 6).


**Mise en œuvre (phase 13).**

- Routes publiques en lecture : `GET /api/geography/levels?country=<uuid>&locale=<langue>` et `GET /api/geography/children?country=<uuid>&locale=<langue>[&parent=<uuid>]` (enveloppe `safeRoute` : paramètres validés par un schéma strict, limitation de **120 lectures par minute et par adresse IP**, erreurs génériques). Réponse minimale : `{ options: [{ id, name, levelId }] }`, triée par nom dans la langue de la page, mille unités au plus (au-delà, l'incident est journalisé).
- Cache : `Cache-Control: public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` ; côté serveur, cache de données de Next.js d'un jour (étiquette `geography`, à invalider avec `revalidateTag('geography')` après un import ou une correction). Une lecture en échec n'est jamais mise en cache.
- **Colonnes lues** : le visiteur ne lit dans `administrative_regions` que `id`, `country_id`, `parent_id`, `level_id`, `code`, `name`, `translations` et `is_active` (privilèges de colonnes, migration `20261121200000`) ; les requêtes ne demandent d'ailleurs jamais « toutes les colonnes ».
- **Un enfant peut être de n'importe quel niveau plus bas** : un niveau sans donnée sous le choix est sauté (la cascade se pilote par les données, pas par une liste fixe de niveaux), et le niveau de chaque unité est dans `levelId`.
- Côté navigateur : `GeoSelect` charge une seule liste à la fois, annule la lecture périmée, borne chaque lecture à 12 secondes et propose « Réessayer » sans perdre les choix déjà faits.

## 11. Plan de déploiement par lots

| Lot | Pays | Remarque |
| --- | --- | --- |
| 1 | Pays pilote (à choisir, question ouverte 13) | Sert à éprouver tout le processus et le modèle |
| 2 | Autres pays de la zone UEMOA | Réutilise les sources et les contrôles du lot 1 |
| 3 | Pays de la zone CEMAC | Hiérarchies et sources à confirmer |
| 4 | Autres marchés d'Afrique subsaharienne listés dans le cahier | Notamment les pays dont les niveaux diffèrent le plus |

La liste complète des pays est celle de la partie 2.1 du cahier. L'ordre est une proposition fondée sur celui du cahier.


**État au 21 novembre 2026.** Lot 1 : Sénégal chargé (régions, départements, arrondissements), actif depuis le 22/11/2026 (à faire relire par une personne qui connaît le pays). Lots 2 à 4 : la fiche COD-AB d'OCHA existe pour les 23 autres pays, aucun n'est chargé ; détail et lacunes dans [geography-coverage.md](geography-coverage.md), section 3.

## 12. Risques

| Risque | Parade |
| --- | --- |
| Licence incompatible avec un service commercial | Lecture avant import, exclusion de GADM, avis juridique si doute |
| Données incomplètes ou obsolètes | Saisie contrôlée, revue humaine, mise à jour annuelle |
| Hiérarchie mal comprise pour un pays | Revue par une personne connaissant le pays, inventaire d'abord |
| Volume de localités fines | Import progressif, index adaptés, listes paginées |
| Attribution oubliée | Page de mentions légales listant les sources et licences ; obligation consignée dans `geo_import_batches` |
