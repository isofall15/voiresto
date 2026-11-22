# Fiche de relecture : données géographiques des 23 autres pays

- **Statut :** données **importées et contrôlées automatiquement** le 22/11/2026 (phase 13) ; **validées et activées par le propriétaire le 22/11/2026** (les 23 pays, y compris ceux dont la licence d’origine reste à confirmer). Les points de la section 4 restent **ouverts**.
- **Documents liés :** [geography-coverage.md](geography-coverage.md), [geography-strategy.md](geography-strategy.md) (sections 4.4 et 5), [runbooks/geography-import.md](runbooks/geography-import.md), [geography-review-sn.md](geography-review-sn.md) (modèle : le Sénégal).
- **Règle :** une donnée introuvable est signalée, jamais comblée. Tout ce qui est une **hypothèse** (et non un fait lu dans une source) est écrit « à confirmer ».

## 1. Décision du propriétaire (22/11/2026) et ce qui reste ouvert

1. **Décision :** le propriétaire a **validé la correspondance des niveaux** proposée pour chaque pays (section 3) et **activé les 23 pays**, **y compris la Guinée équatoriale, le Congo-Brazzaville et le Togo**, dont la licence d’origine n’est pas confirmée (4.1) : **risque accepté par le propriétaire**. Les règles appliquées partout : les deux premiers niveaux sont obligatoires, les suivants facultatifs.
2. **Reste ouvert** (aucun n’a été tranché ; l’activation ne les lève pas) : la **licence d’origine** (4.1), la province de Djibloho (Guinée équatoriale), les noms de niveaux de la Côte d’Ivoire, les libellés génériques (4.3), la relecture par une personne qui connaît chaque pays.
3. **Activation :** faite dans les données de départ locales (premier chargement de `002_countries.sql`). Les **deux projets hébergés** sont chargés et activés depuis le 22/11/2026 (contrôle « ok » pour les 24 pays) : la **production**, par erreur de désignation (le propriétaire a décidé de la conserver), et la **préproduction** ([runbooks/geography-rollout.md](runbooks/geography-rollout.md), section 7). **La production contient donc des pays dont la licence d'origine n'est pas confirmée** (4.1) ; retour arrière d'un pays : section 6.

## 2. Résumé par pays

| Pays | Lot | Origine des données (selon la fiche) | Version | Valide depuis | Unités | Niveaux importés | Unités sans centre |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Côte d’Ivoire (CI) | UEMOA | Comité National de Télédétection et d'Information Géographique (CNTIG) | v01 | 06/07/2018 | 651 | 3 | aucune |
| Bénin (BJ) | UEMOA | Secondary Administrative Level Boundary (SALB) Project, OCHA ROWCA | v01 | 16/08/2019 | 89 | 2 | aucune |
| Togo (TG) | UEMOA | Global Administrative Unit Layers (GAUL) | v02 | 07/01/2021 | 418 | 3 | aucune |
| Burkina Faso (BF) | UEMOA | Institut Geographique Burkina (IGB) | v03 | 01/08/2025 | 415 | 3 | toutes |
| Mali (ML) | UEMOA | Mali Institut Géographique  (IGM) | v03 | 04/09/2025 | 180 | 2 | toutes |
| Niger (NE) | UEMOA | IGNN | v02 | 20/07/2023 | 341 | 3 | aucune |
| Guinée-Bissau (GW) | UEMOA | Second Administrative Level Boundaries (SALB) | v01 | 09/06/2021 | 48 | 2 | aucune |
| Cameroun (CM) | CEMAC | Institut National de Cartographie (INC) | v01 | 04/01/2019 | 428 | 3 | aucune |
| République centrafricaine (CF) | CEMAC | ICASEES | v02 | 30/05/2024 | 105 | 2 | toutes |
| Congo-Brazzaville (CG) | CEMAC | Global Administrative Unit Layers (GAUL) | v01 | 17/06/2019 | 101 | 2 | aucune |
| Gabon (GA) | CEMAC | INC Gabon (Institut National de Cartographie) | v01 | 01/06/2026 | 57 | 2 | toutes |
| Tchad (TD) | CEMAC | Institut National de la Statistique, des Etudes Economiques et Démographiques du Tchad | v01 | 12/02/2025 | 93 | 2 | aucune |
| Guinée équatoriale (GQ) | CEMAC | www.gadm.org | v01 | 15/07/2021 | 39 | 2 | aucune |
| Nigeria (NG) | autres marchés | Office for the Surveyor General of the Federation of Nigeria (OSGOF), Ehealth, United Nations Cartographic Section (UNCS) | v01 | 17/04/2019 | 811 | 2 | aucune |
| Ghana (GH) | autres marchés | Ghana Statistical Services (GSS) | v01 | 08/03/2021 | 276 | 2 | aucune |
| Guinée (GN) | autres marchés | World Food Programme | v01 | 04/03/2016 | 382 | 3 | aucune |
| Rwanda (RW) | autres marchés | National Institute of Statistics of Rwanda (NISR) | gazetteer RPHC2012 v2 | 27/09/2018 | 451 | 3 | toutes |
| Tanzanie (TZ) | autres marchés | Tanzania National Bureau of Statistics / UN OCHA ROSA | admgz 2018-10-19 | 19/10/2018 | 3 844 | 3 | toutes |
| Kenya (KE) | autres marchés | IEBC | v01 | 31/10/2019 | 337 | 2 | aucune |
| Ouganda (UG) | autres marchés | Uganda Bureau of Statistics with support from WHO | v01 | 24/08/2020 | 1 862 | 4 | 203 |
| Zambie (ZM) | autres marchés | Disaster Management and Mitigation Unit (DMMU) Zambia | v02 | 29/06/2023 | 2 135 | 4 | aucune |
| Malawi (MW) | autres marchés | National Statistics Office of Malawi | v02 | 05/04/2023 | 468 | 3 | aucune |
| Congo-Kinshasa (CD) | autres marchés | Referenciel Géographique Commun | v01 | 11/09/2019 | 190 | 2 | toutes |

Total : **13 721 unités** pour les 23 pays (13 906 avec le Sénégal). Toutes les fiches annoncent la licence **CC BY-IGO** ; chaque fichier téléchargé est vérifié par son empreinte SHA-256 (consignée dans `scripts/geo/countries/<pays>.json`).

## 3. Niveaux de chaque pays

Pour chaque pays : le niveau local, son libellé affiché (langue entre parenthèses), l’emplacement du cahier proposé, l’effectif importé, celui que la fiche annonce, et le résultat du second recoupement (geoBoundaries, millésime entre parenthèses). Puis la liste complète du niveau 1, pour une relecture rapide.

### Côte d’Ivoire (CI)

Source : Comité National de Télédétection et d'Information Géographique (CNTIG) ; fiche : <https://data.humdata.org/dataset/cod-ab-civ> ; fichier `civ-civ_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Région ou district autonome (fr) | `region` | région | oui | 33 | 33 | 14 (2016) : écart -19 |
| 2 | Département (fr) | `departement` | département | oui | 108 | 108 | 33 (2016) : écart -75 |
| 3 | Sous-préfecture (fr) | `sous_prefecture` | arrondissement | non | 510 | 510 | 510 (2021) : identique |

Niveau 1 (33) : Agneby-Tiassa, Bafing, Bagoue, Belier, Bere, Bounkani, Cavally, District Autonome D'Abidjan, District Autonome De Yamoussoukro, Folon, Gbeke, Gbokle, Goh, Gontougo, Grands Ponts, Guemon, Hambol, Haut-Sassandra, Iffou, Indenie-Djuablin, Kabadougou, Loh-Djiboua, Marahoue, Me, Moronou, N'Zi, Nawa, Poro, San Pedro, Sud-Comoe, Tchologo, Tonkpi, Worodougou.

- La fiche HDX nomme les niveaux « District, ville autonome » (33), « Région » (108) et « Département » (510), alors que ces effectifs (33, 108, 510) correspondent, à ma connaissance, aux régions et districts autonomes, aux départements et aux sous-préfectures. **J’ai suivi les effectifs, pas les noms de la fiche** : le niveau 1 mélange donc régions et districts autonomes (libellé « Région ou district autonome »). **À confirmer** par une personne qui connaît le pays.
- Écarts avec geoBoundaries (14 au niveau 1, 33 au niveau 2, 510 au niveau 3) : cette seconde source n’a pas de niveau « département » et compte 14 districts au niveau 1. Son niveau 2 compte justement **33 unités**, comme notre niveau 1 : cela appuie l’interprétation retenue (hypothèse, non vérifiée unité par unité).

### Bénin (BJ)

Source : Secondary Administrative Level Boundary (SALB) Project, OCHA ROWCA ; fiche : <https://data.humdata.org/dataset/cod-ab-ben> ; fichier `ben-ben_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Département (fr) | `departement` | département | oui | 12 | 12 | 12 (2012) : identique |
| 2 | Commune (fr) | `commune` | commune | oui | 77 | 77 | 77 (2007) : identique |

Niveau 1 (12) : Alibori, Atacora, Atlantique, Borgou, Collines, Couffo, Donga, Littoral, Mono, Oueme, Plateau, Zou.

### Togo (TG)

Source : Global Administrative Unit Layers (GAUL) ; fiche : <https://data.humdata.org/dataset/cod-ab-tgo> ; fichier `tgo-tgo_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Région (fr) | `region` | région | oui | 5 | 5 | 5 (2017) : identique |
| 2 | Préfecture (fr) | `prefecture` | département | oui | 40 | 40 | 37 (2017) : écart -3 |
| 3 | Subdivision (fr) | `subdivision` | arrondissement | non | 373 | 373 | non disponible |

Niveau 1 (5) : Centrale, Kara, Maritime, Plateaux, Savanes.

- Le niveau 3 (373 unités) n’a **pas de nom sur la fiche** : libellé générique « Subdivision », rattaché à l’emplacement « arrondissement » du cahier (facultatif). Son nom local exact (commune, canton…) est **à confirmer**.

### Burkina Faso (BF)

Source : Institut Geographique Burkina (IGB) ; fiche : <https://data.humdata.org/dataset/cod-ab-bfa> ; fichier `bfa-bfa_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Région (fr) | `region` | région | oui | 17 | 17 | 13 (2017) : écart -4 |
| 2 | Province (fr) | `province` | département | oui | 47 | 47 | 45 (2017) : écart -2 |
| 3 | Commune (fr) | `commune` | commune | non | 351 | 351 | 351 (2007) : identique |

Niveau 1 (17) : Bankui, Djoro, Goulmou, Guiriko, Kadiogo, Koulse, Liptako, Nakambe, Nando, Nazinon, Oubri, Sirba, Soum, Sourou, Tannounyan, Tapoa, Yaadga.

- Source récente (valide depuis le 01/08/2025) : 17 régions et 47 provinces, contre 13 et 45 chez geoBoundaries (millésime 2017) ; **aucun centre** n’est fourni.

### Mali (ML)

Source : Mali Institut Géographique  (IGM) ; fiche : <https://data.humdata.org/dataset/cod-ab-mli> ; fichier `mli-mli_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Région (fr) | `region` | région | oui | 20 | 20 | 9 (2021) : écart -11 |
| 2 | Cercle (fr) | `cercle` | département | oui | 160 | 160 | 50 (2017) : écart -110 |

Niveau 1 (20) : Bamako, Bandiagara, Bougouni, Dioïla, Douentza, Gao, Kayes, Kidal, Kita, Koulikoro, Koutiala, Ménaka, Mopti, Nara, Nioro, San, Segou, Sikasso, Taoudenni, Timbuktu.

- Source récente (valide depuis le 04/09/2025) : 20 régions et 160 cercles, contre 9 et 50 chez geoBoundaries (autre millésime) ; **aucun centre** n’est fourni.

### Niger (NE)

Source : IGNN ; fiche : <https://data.humdata.org/dataset/cod-ab-ner> ; fichier `ner-ner_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Région (fr) | `region` | région | oui | 8 | 8 | 6 (2012) : écart -2 |
| 2 | Département (fr) | `departement` | département | oui | 67 | 67 | 67 (2018) : identique |
| 3 | Commune (fr) | `commune` | commune | non | 266 | 266 | 266 (2012) : identique |

Niveau 1 (8) : Agadez, Diffa, Dosso, Maradi, Niamey, Tahoua, Tillabéri, Zinder.

- Au niveau 2, la fiche donne 67 unités nommées « SD0 » : libellé « Département » retenu (**à confirmer**) ; 8 régions, contre 6 chez geoBoundaries.

### Guinée-Bissau (GW)

Source : Second Administrative Level Boundaries (SALB) ; fiche : <https://data.humdata.org/dataset/cod-ab-gnb> ; fichier `gnb-gnb_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Região (pt) | `regiao` | région | oui | 9 | 9 | 9 (2017) : identique |
| 2 | Setor (pt) | `setor` | département | oui | 39 | 39 | 39 (2017) : identique |

Niveau 1 (9) : Bafata, Biombo, Bissau, Bolama/Bijagos, Cacheu, Gabu, Oio, Quinara, Tombali.

- Noms en portugais ; niveau 2 libellé « Setor ».

### Cameroun (CM)

Source : Institut National de Cartographie (INC) ; fiche : <https://data.humdata.org/dataset/cod-ab-cmr> ; fichier `cmr-cmr_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Région (fr) | `region` | région | oui | 10 | 10 | 10 (2016) : identique |
| 2 | Département (fr) | `departement` | département | oui | 58 | 58 | 60 (2016) : écart +2 |
| 3 | Arrondissement (fr) | `arrondissement` | arrondissement | non | 360 | 360 | 360 (2017) : identique |

Niveau 1 (10) : Adamawa, Centre, East, Far-North, Littoral, North, North-West, South, South-West, West.

- Le nom principal est vide pour certaines lignes de la source : le nom de la colonne « autre langue » est alors utilisé (aucun nom inventé) ; 58 départements, contre 60 chez geoBoundaries.

### République centrafricaine (CF)

Source : ICASEES ; fiche : <https://data.humdata.org/dataset/cod-ab-caf> ; fichier `caf-caf_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Préfecture (fr) | `prefecture` | département | oui | 20 | 20 | 17 (2006) : écart -3 |
| 2 | Sous-préfecture (fr) | `sous_prefecture` | arrondissement | oui | 85 | 85 | 72 (2015) : écart -13 |

Niveau 1 (20) : Bamingui-Bangoran, Bangui, Basse-Kotto, Haut-Mbomou, Haute-Kotto, Kémo, Lim-pendé, Lobaye, Mambéré, Mambéré-Kadéï, Mbomou, Nana-Gribizi, Nana-Mambéré, Ombella M'Poko, Ouaka, Ouham, Ouham Pendé, Ouham-Fafa, Sangha-Mbaéré, Vakaga.

- **Aucun centre** n’est fourni ; 20 préfectures et 85 sous-préfectures, contre 17 et 72 chez geoBoundaries (autre millésime).

### Congo-Brazzaville (CG)

Source : Global Administrative Unit Layers (GAUL) ; fiche : <https://data.humdata.org/dataset/cod-ab-cog> ; fichier `cog-cog_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Département (fr) | `departement` | département | oui | 12 | 12 | 12 (2017) : identique |
| 2 | District (fr) | `district` | arrondissement | oui | 89 | 89 | 46 (2007) : écart -43 |

Niveau 1 (12) : Bouenza, Brazzaville, Cuvette, Cuvette-Ouest, Kouilou, Lekoumou, Likouala, Niari, Plateaux, Point-Noire, Pool, Sangha.

- 89 districts, contre 46 chez geoBoundaries (autre millésime) ; origine des données annoncée : GAUL (voir 4.1).

### Gabon (GA)

Source : INC Gabon (Institut National de Cartographie) ; fiche : <https://data.humdata.org/dataset/cod-ab-gab> ; fichier `gab-gab_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Province (fr) | `province` | région | oui | 9 | 9 | 9 (2005) : identique |
| 2 | Département (fr) | `departement` | département | oui | 48 | 48 | 49 (2018) : écart +1 |

Niveau 1 (9) : Estuaire, Haut-Ogooue, Moyen-Ogooue, Ngounie, Nyanga, Ogooue-Ivindo, Ogooue-Lolo, Ogooue-Maritime, Woleu-Ntem.

- Source très récente (valide depuis le 01/06/2026) ; **aucun centre** n’est fourni.

### Tchad (TD)

Source : Institut National de la Statistique, des Etudes Economiques et Démographiques du Tchad ; fiche : <https://data.humdata.org/dataset/cod-ab-tcd> ; fichier `tcd-tcd_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Province (fr) | `province` | région | oui | 23 | 23 | 23 (2017) : identique |
| 2 | Département (fr) | `departement` | département | oui | 70 | 70 | 70 (2019) : identique |

Niveau 1 (23) : BARH EL GAZEL, BATHA, BORKOU, CHARI BAGUIRMI, ENNEDI EST, ENNEDI OUEST, GUÉRA, HADJER LAMIS, KANEM, LAC, LOGONE OCCIDENTAL, LOGONE ORIENTAL, MANDOUL, MAYO KEBBI EST, MAYO KEBBI OUEST, MOYEN CHARI, N'DJAMENA, OUADDAÏ, SALAMAT, SILA, TANDJILÉ, TIBESTI, WADI FIRA.

### Guinée équatoriale (GQ)

Source : www.gadm.org ; fiche : <https://data.humdata.org/dataset/cod-ab-gnq> ; fichier `gnq-gnq_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Provincia (es) | `provincia` | région | oui | 7 | 7 | 7 (2016) : identique |
| 2 | Subdivisión (es) | `subdivision` | département | oui | 32 | 32 | 31 (2013) : écart -1 |

Niveau 1 (7) : Annobón, Bioko Norte, Bioko Sur, Centro Sur, Kié-Ntem, Litoral, Wele-Nzas.

- La source compte **7 provinces**. À ma connaissance, le pays en compte désormais 8 (la province de Djibloho, créée en 2017) : il est **possible qu’elle manque** (hypothèse non vérifiée dans une source consultée). **À confirmer.**
- Le niveau 2 (32 unités) n’a pas de nom sur la fiche : libellé générique « Subdivisión », rattaché à l’emplacement « département » (obligatoire). **À confirmer.**
- Origine des données annoncée : GADM (voir 4.1).

### Nigeria (NG)

Source : Office for the Surveyor General of the Federation of Nigeria (OSGOF), Ehealth, United Nations Cartographic Section (UNCS) ; fiche : <https://data.humdata.org/dataset/cod-ab-nga> ; fichier `nga-nga_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | State (en) | `state` | région | oui | 37 | 37 | 37 (2022) : identique |
| 2 | Local Government Area (en) | `lga` | département | oui | 774 | 774 | 774 (2022) : identique |

Niveau 1 (37) : Abia, Adamawa, Akwa Ibom, Anambra, Bauchi, Bayelsa, Benue, Borno, Cross River, Delta, Ebonyi, Edo, Ekiti, Enugu, Federal Capital Territory, Gombe, Imo, Jigawa, Kaduna, Kano, Katsina, Kebbi, Kogi, Kwara, Lagos, Nasarawa, Niger, Ogun, Ondo, Osun, Oyo, Plateau, Rivers, Sokoto, Taraba, Yobe, Zamfara.

- Le niveau 3 (714 « wards ») n’est **pas importé** : la fiche indique elle-même une couverture partielle.

### Ghana (GH)

Source : Ghana Statistical Services (GSS) ; fiche : <https://data.humdata.org/dataset/cod-ab-gha> ; fichier `gha-gha_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Region (en) | `region` | région | oui | 16 | 16 | 16 (2021) : identique |
| 2 | District (en) | `district` | département | oui | 260 | 260 | 260 (2019) : identique |

Niveau 1 (16) : Ahafo, Ashanti, Bono, Bono East, Central, Eastern, Greater Accra, Northern, Northern East, Oti, Savannah, Upper East, Upper West, Volta, Western, Western North.

### Guinée (GN)

Source : World Food Programme ; fiche : <https://data.humdata.org/dataset/cod-ab-gin> ; fichier `gin-gin_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Région (fr) | `region` | région | oui | 8 | 8 | 8 (2017) : identique |
| 2 | Préfecture (fr) | `prefecture` | département | oui | 34 | 34 | 34 (2017) : identique |
| 3 | Sous-préfecture (fr) | `sous_prefecture` | arrondissement | non | 340 | 340 | 340 (2021) : identique |

Niveau 1 (8) : Boke, Conakry, Faranah, Kankan, Kindia, Labe, Mamou, Nzerekore.

### Rwanda (RW)

Source : National Institute of Statistics of Rwanda (NISR) ; fiche : <https://data.humdata.org/dataset/cod-ab-rwa> ; fichier `rwa-rwa_gazetteer_rphc2012_v2.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Province (en) | `province` | région | oui | 5 | non annoncé | 5 (2020) : identique |
| 2 | District (en) | `district` | département | oui | 30 | non annoncé | 30 (2012) : identique |
| 3 | Sector (en) | `sector` | commune | non | 416 | non annoncé | 416 (2012) : identique |

Niveau 1 (5) : Eastern Province, Kigali City, Northern Province, Southern Province, Western Province.

- Ancien modèle de classeur (« gazetteer » du recensement de 2012, publié en 2018) : version et date de validité prises sur la fiche, pas dans le fichier ; **aucun centre** n’est fourni.
- Le niveau 4 du classeur (cellules, 1 001 lignes) n’est **pas importé** : il ne paraît pas couvrir tout le pays (hypothèse non vérifiée unité par unité). Les secteurs (niveau 3) sont importés comme « commune », facultatif.

### Tanzanie (TZ)

Source : Tanzania National Bureau of Statistics / UN OCHA ROSA ; fiche : <https://data.humdata.org/dataset/cod-ab-tza> ; fichier `tza-tza_admgz_20181019.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Region (en) | `region` | région | oui | 31 | non annoncé | 30 (2015) : écart -1 |
| 2 | District (en) | `district` | département | oui | 170 | non annoncé | 170 (2021) : identique |
| 3 | Ward (en) | `ward` | commune | non | 3 643 | non annoncé | 3644 (2015) : écart +1 |

Niveau 1 (31) : Arusha, Dar-es-salaam, Dodoma, Geita, Iringa, Kagera, Kaskazini Pemba, Kaskazini Unguja, Katavi, Kigoma, Kilimanjaro, Kusini Pemba, Kusini Unguja, Lindi, Manyara, Mara, Mbeya, Mjini Magharibi, Morogoro, Mtwara, Mwanza, Njombe, Pwani, Rukwa, Ruvuma, Shinyanga, Simiyu, Singida, Songwe, Tabora, Tanga.

- Ancien modèle de classeur (limites de 2018) : version et date de validité prises sur la fiche, pas dans le fichier ; **aucun centre** n’est fourni. Les regroupements administratifs ont pu changer depuis 2018 (non vérifié).
- Les 3 643 « wards » sont importés comme « commune », facultatif ; geoBoundaries en compte 3 644 (écart d’une unité, non analysé).

### Kenya (KE)

Source : IEBC ; fiche : <https://data.humdata.org/dataset/cod-ab-ken> ; fichier `ken-ken_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | County (en) | `county` | région | oui | 47 | 47 | 47 (2020) : identique |
| 2 | Constituency (en) | `constituency` | département | oui | 290 | 290 | 290 (2020) : identique |

Niveau 1 (47) : Baringo, Bomet, Bungoma, Busia, Elgeyo-Marakwet, Embu, Garissa, Homa Bay, Isiolo, Kajiado, Kakamega, Kericho, Kiambu, Kilifi, Kirinyaga, Kisii, Kisumu, Kitui, Kwale, Laikipia, Lamu, Machakos, Makueni, Mandera, Marsabit, Meru, Migori, Mombasa, Murang'a, Nairobi, Nakuru, Nandi, Narok, Nyamira, Nyandarua, Nyeri, Samburu, Siaya, Taita Taveta, Tana River, Tharaka-Nithi, Trans Nzoia, Turkana, Uasin Gishu, Vihiga, Wajir, West Pokot.

### Ouganda (UG)

Source : Uganda Bureau of Statistics with support from WHO ; fiche : <https://data.humdata.org/dataset/cod-ab-uga> ; fichier `uga-uga_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Region (en) | `region` | région | oui | 4 | 4 | 4 (2017) : identique |
| 2 | District (en) | `district` | département | oui | 135 | 135 | 151 (2006) : écart +16 |
| 3 | County (en) | `county` | arrondissement | non | 203 | 203 | 137 (2020) : écart -66 |
| 4 | Sub-county (en) | `subcounty` | commune | non | 1 520 | 1 520 | 1521 (2019) : écart +1 |

Niveau 1 (4) : Central, Eastern, Northern, Western.

- Les « counties » (niveau 3, 203 unités) n’ont **pas de centre** dans la source ; les autres niveaux en ont. Écarts avec geoBoundaries : 135 districts contre 151, 203 counties contre 137 (millésimes différents).

### Zambie (ZM)

Source : Disaster Management and Mitigation Unit (DMMU) Zambia ; fiche : <https://data.humdata.org/dataset/cod-ab-zmb> ; fichier `zmb-zmb_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Province (en) | `province` | région | oui | 10 | 10 | 10 (2020) : identique |
| 2 | District (en) | `district` | département | oui | 116 | 116 | 116 (2020) : identique |
| 3 | Constituency (en) | `constituency` | arrondissement | non | 156 | 156 | non disponible |
| 4 | Ward (en) | `ward` | commune | non | 1 853 | 1 853 | non disponible |

Niveau 1 (10) : Central, Copperbelt, Eastern, Luapula, Lusaka, Muchinga, North-Western, Northern, Southern, Western.

### Malawi (MW)

Source : National Statistics Office of Malawi ; fiche : <https://data.humdata.org/dataset/cod-ab-mwi> ; fichier `mwi-mwi_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Region (en) | `region` | région | oui | 3 | 3 | 3 (2017) : identique |
| 2 | District (en) | `district` | département | oui | 32 | 32 | 28 (2020) : écart -4 |
| 3 | Traditional Authority (en) | `traditional_authority` | arrondissement | non | 433 | 433 | 245 (2019) : écart -188 |

Niveau 1 (3) : Central, Northern, Southern.

- 32 districts, contre 28 chez geoBoundaries ; 433 autorités traditionnelles, contre 245 (autre millésime).

### Congo-Kinshasa (CD)

Source : Referenciel Géographique Commun ; fiche : <https://data.humdata.org/dataset/cod-ab-cod> ; fichier `cod-cod_admin_boundaries.xlsx` ; récupéré le 22/11/2026.

| Prof. | Libellé affiché | Code | Emplacement du cahier | Obligatoire | Importées | Fiche annonce | geoBoundaries |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Province (fr) | `province` | région | oui | 26 | 26 | 26 (2017) : identique |
| 2 | Territoire (fr) | `territoire` | département | oui | 164 | 164 | 189 (2019) : écart +25 |

Niveau 1 (26) : Bas-Uele, Equateur, Haut-Katanga, Haut-Lomami, Haut-Uele, Ituri, Kasaï, Kasaï-Central, Kasaï-Oriental, Kinshasa, Kongo-Central, Kwango, Kwilu, Lomami, Lualaba, Maï-Ndombe, Maniema, Mongala, Nord-Kivu, Nord-Ubangi, Sankuru, Sud-Kivu, Sud-Ubangi, Tanganyika, Tshopo, Tshuapa.

- Le niveau 3 de la source (519 « zones de santé ») n’est **pas importé** : ce sont des zones sanitaires, pas des unités administratives.
- Territoires : 164 dans la source, 189 chez geoBoundaries (autre millésime et autre découpage possibles ; non analysé).

## 4. Points signalés

### 4.1. Licence d’origine des données (à faire confirmer)

Toutes les fiches HDX annoncent la licence **CC BY-IGO**, qui autorise l’usage commercial avec attribution. Mais plusieurs jeux **reprennent des données d’un autre producteur** dont les conditions ne sont pas celles de la fiche :

| Pays | Origine annoncée |
| --- | --- |
| Bénin (BJ) | Secondary Administrative Level Boundary (SALB) Project, OCHA ROWCA |
| Togo (TG) | Global Administrative Unit Layers (GAUL) |
| Guinée-Bissau (GW) | Second Administrative Level Boundaries (SALB) |
| Congo-Brazzaville (CG) | Global Administrative Unit Layers (GAUL) |
| Guinée équatoriale (GQ) | www.gadm.org |
| Guinée (GN) | World Food Programme |

À ma connaissance (**non vérifié dans les conditions d’utilisation de ces producteurs**), GADM réserve ses données à un usage non commercial, et GAUL (FAO) impose des conditions propres. Nearesto est un service payant : **ce point n’est pas tranché**. **Décision du propriétaire du 22/11/2026 : activer néanmoins ces pays** (Guinée équatoriale, Congo-Brazzaville et Togo en particulier) ; le risque est accepté et **reste à lever** (confirmation d’OCHA, du producteur ou d’un conseil juridique). Retour arrière possible à tout moment : désactiver le pays (section 6), sans perte de données. Pour les autres pays, l’origine est un organisme national ou statistique : même vérification recommandée.

### 4.2. Niveaux de la source non importés

| Pays | Niveau non importé | Raison |
| --- | --- | --- |
| Congo-Kinshasa (CD) | Niveau 3 : 519 zones de santé | Zones sanitaires, pas des unités administratives. |
| Nigeria (NG) | Niveau 3 : 714 wards | Couverture partielle annoncée par la fiche. |
| Rwanda (RW) | Niveau 4 : cellules (1 001 lignes) | Couverture incomplète du classeur (hypothèse non vérifiée unité par unité). |

Aucun niveau plus fin que ceux du tableau n’est importé pour les autres pays : le restaurateur dont la localité n’est pas dans la liste la saisit dans la zone contrôlée, vérifiée par l’équipe (colonne `restaurants.manual_locality`).

### 4.3. Libellés génériques

Quand la fiche ne nomme pas un niveau, **aucun nom n’est inventé** : libellé « Subdivision » (Togo, niveau 3) ou « Subdivisión » (Guinée équatoriale, niveau 2). Un libellé précis (commune, canton, district…) est à fournir par une personne qui connaît le pays ; il se change dans `scripts/geo/countries/<pays>.json`.

### 4.4. Centres absents

Les sources de **Burkina Faso, Mali, République centrafricaine, Gabon, Rwanda, Tanzanie, Congo-Kinshasa** ne publient aucun centre d’unité, et celle de l’Ouganda n’en donne pas pour les « counties » (203). Ces unités sont chargées **sans centre** (colonne `centroid` vide) : **rien n’est calculé ni inventé**. Aucune fonction actuelle de l’application ne lit ce centre ; il servira plus tard au classement par distance, et pourra être calculé à partir des limites si vous le décidez.

### 4.5. Anciens modèles de classeur (Rwanda, Tanzanie)

Ces deux pays ne publient que d’anciens modèles (sans version, sans date, sans centre) : la version et la date de validité sont **lues sur la fiche et consignées dans la configuration**, avec la mention de leur origine. Le lecteur de ces anciens modèles est testé (`scripts/geo/__tests__/cod-ab.test.ts`).

### 4.6. Écarts avec geoBoundaries

Le second recoupement compare seulement les **effectifs** (métadonnées publiques de geoBoundaries, aucun jeu téléchargé) ; **les noms ne sont pas comparés pays par pays** (contrairement au Sénégal). Un écart est le plus souvent un écart de millésime : geoBoundaries date parfois de 2007 à 2020. **Aucun écart n’a été analysé unité par unité.**

| Pays | Niveau | Importées | geoBoundaries (millésime) |
| --- | --- | --- | --- |
| Côte d’Ivoire (CI) | 1 (region) | 33 | 14 (2016) |
| Côte d’Ivoire (CI) | 2 (departement) | 108 | 33 (2016) |
| Togo (TG) | 2 (prefecture) | 40 | 37 (2017) |
| Burkina Faso (BF) | 1 (region) | 17 | 13 (2017) |
| Burkina Faso (BF) | 2 (province) | 47 | 45 (2017) |
| Mali (ML) | 1 (region) | 20 | 9 (2021) |
| Mali (ML) | 2 (cercle) | 160 | 50 (2017) |
| Niger (NE) | 1 (region) | 8 | 6 (2012) |
| Cameroun (CM) | 2 (departement) | 58 | 60 (2016) |
| République centrafricaine (CF) | 1 (prefecture) | 20 | 17 (2006) |
| République centrafricaine (CF) | 2 (sous_prefecture) | 85 | 72 (2015) |
| Congo-Brazzaville (CG) | 2 (district) | 89 | 46 (2007) |
| Gabon (GA) | 2 (departement) | 48 | 49 (2018) |
| Guinée équatoriale (GQ) | 2 (subdivision) | 32 | 31 (2013) |
| Tanzanie (TZ) | 1 (region) | 31 | 30 (2015) |
| Tanzanie (TZ) | 3 (ward) | 3 643 | 3 644 (2015) |
| Ouganda (UG) | 2 (district) | 135 | 151 (2006) |
| Ouganda (UG) | 3 (county) | 203 | 137 (2020) |
| Ouganda (UG) | 4 (subcounty) | 1 520 | 1 521 (2019) |
| Malawi (MW) | 2 (district) | 32 | 28 (2020) |
| Malawi (MW) | 3 (traditional_authority) | 433 | 245 (2019) |
| Congo-Kinshasa (CD) | 2 (territoire) | 164 | 189 (2019) |

### 4.7. Remarques par pays

Voir la fin de chaque pays à la section 3.

## 5. Vérifications automatiques effectuées

- **Qualité** (`npm run geo:check`, 24 pays) : aucun orphelin, aucun doublon de code, aucun cycle, niveaux dans l’ordre, aucun homonyme sous un même parent, effectifs conformes à ceux que la fiche annonce, centre dans l’emprise du pays (marge de 0,5 degré), aucun nom d’attente visible.
- **Base de données** : `27-geography-imported-countries.test.sql` (généré) compare, pour chacun des 24 pays, les niveaux, les effectifs et les unités masquées à ceux des fichiers de données ; `26-geography-read-and-import.test.sql` éprouve les lectures publiques et la validation sur le Sénégal.
- **Fichiers** : les fichiers de données et les graines SQL de chaque pays sont reproduits à l’identique par les scripts (test `scripts/geo/__tests__/countries.test.ts`) ; aucune retouche à la main.
- **Emprises** : 24 pays sur 24 (Natural Earth 1:10m, domaine public).
- **Non fait** : relecture par une personne qui connaît chaque pays ; comparaison des noms avec une source indépendante (hors Sénégal) ; vérification de la licence d’origine (4.1) ; chargement des bases hébergées.

## 6. Activation et retour arrière

Les données de départ **locales** activent les 24 pays au premier chargement de `002_countries.sql` (`countries.is_active` n’est jamais réécrit au rejeu). Pour chaque environnement **déjà créé** (préproduction, production), et seulement sur l’accord du propriétaire :

1. Charger ses données dans chaque environnement déjà créé : `004_country_bounds.sql` puis `005_geography_<pays>.sql` ([runbooks/environments.md](runbooks/environments.md), étape « Charger les données de départ »).
2. Vérifier les effectifs de la section 3.
3. Activer : `update public.countries set is_active = true where iso2 = '<PAYS>';` (ou `where iso2 <> 'SN'` pour les 23 autres). **Retour arrière** : la même instruction avec `false`, aucune donnée perdue.

## 7. Décisions consignées (22/11/2026)

| Pays | Correspondance des niveaux validée | Points de la section 4 tranchés | Activer |
| --- | --- | --- | --- |
| Côte d’Ivoire (CI) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Bénin (BJ) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Togo (TG) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Burkina Faso (BF) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Mali (ML) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Niger (NE) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Guinée-Bissau (GW) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Cameroun (CM) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| République centrafricaine (CF) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Congo-Brazzaville (CG) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Gabon (GA) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Tchad (TD) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Guinée équatoriale (GQ) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Nigeria (NG) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Ghana (GH) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Guinée (GN) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Rwanda (RW) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Tanzanie (TZ) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Kenya (KE) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Ouganda (UG) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Zambie (ZM) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Malawi (MW) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
| Congo-Kinshasa (CD) | ☒ oui | ☐ non tranchés | ☒ oui (données locales) |
