# Fiche de relecture : données géographiques du Sénégal

- **Statut :** à relire (phase 13). Le Sénégal reste **inactif** tant que cette fiche n'est pas remplie et que le propriétaire n'a pas décidé de l'activer.
- **Pourquoi :** les données viennent d'une source officielle (OCHA Field Information Services Section (FISS), d'après les données du Gouvernement du Sénégal (2009), mises à jour par OCHA ROWCA, version v02) et ont passé tous les contrôles automatiques ; il manque la relecture par une personne qui connaît le pays (geography-strategy.md, section 5, étape 6).
- **Durée prévue :** une dizaine de minutes.

## 1. Ce qu'il faut vérifier

1. **Les régions** : sont-elles toutes là, et seulement celles-là (14) ?
2. **Les départements** : chacun est-il dans la bonne région ? n'en manque-t-il aucun, n'y en a-t-il pas en trop (46 au total) ?
3. **Les arrondissements** : chacun est-il dans le bon département (125 au total) ?
4. **L'orthographe** des noms (accents, tirets, majuscules).
5. **Les niveaux** : région, département, arrondissement sont les trois niveaux officiels utilisés. Les communes et les villes ou villages ne sont **pas** chargés (la source officielle ouverte s'arrête aux arrondissements) : le restaurateur saisit alors sa localité à la main, et elle est vérifiée par l'équipe.

## 2. Point d'attention déjà repéré

- L'arrondissement de code **SN010404**, dans le département de **Rufisque**, s'appelle « N/A » **dans la source officielle elle-même** (aucun nom). Son vrai nom n'est pas connu ici et n'est pas inventé : l'unité est **masquée** (chargée en base mais jamais proposée aux restaurateurs) en attendant. Il faut la faire nommer par une personne qui connaît la zone, puis retirer le masquage (entrée `hiddenUnits` de `scripts/geo/countries/sn.json`).

## 3. Résultat de la relecture (à remplir)

| Question | Réponse |
| --- | --- |
| Relu par |  |
| Date |  |
| Verdict | ☐ conforme   ☐ corrections nécessaires |
| Corrections demandées (nom, unité, ce qui est faux, ce qui est attendu) |  |
| Décision d'activer le pays | ☐ oui   ☐ non, pas encore |

Si des corrections sont nécessaires : elles passent par une nouvelle version de la source ou par une correction consignée dans le fichier de données (`scripts/geo/data/sn.json`), jamais par une retouche à la main de la base. Après la relecture : activation du pays selon [runbooks/geography-import.md](runbooks/geography-import.md), section 2, étape 7.

## 4. Les données à relire

Total : 14 régions, 46 départements, 125 arrondissements (source : https://data.humdata.org/dataset/cod-ab-sen). Entre parenthèses : le code officiel (P-code) de chaque unité.

### Dakar (SN01) : 5 départements

- **Dakar** (SN0101) : 4 arrondissements — Almadies, Dakar Plateau, Grand Dakar, Parcelles Assainies
- **Guédiawaye** (SN0102) : 1 arrondissement — Guédiawaye
- **Keur Massar** (SN0105) : 3 arrondissements — Jaxaay, Malika, Yeumbeul
- **Pikine** (SN0103) : 2 arrondissements — Pikine Dagoudane, Thiaroye
- **Rufisque** (SN0104) : 4 arrondissements — Diamniadio, N/A (masqué), Rufisque-Est, Sangalkam

### Diourbel (SN02) : 3 départements

- **Bambey** (SN0201) : 3 arrondissements — Baba Garage, Lambaye, Ngoye
- **Diourbel** (SN0202) : 2 arrondissements — Ndindy, Ndoulo
- **Mbacké** (SN0203) : 3 arrondissements — Kaèl, Ndame, Taïf

### Fatick (SN03) : 3 départements

- **Fatick** (SN0301) : 4 arrondissements — Fimla, Ndiob, Niakhar, Tataguine
- **Foundiougne** (SN0302) : 3 arrondissements — Djilor, Niodior, Toubakouta
- **Gossas** (SN0303) : 2 arrondissements — Colobane, Ouadiour

### Kaffrine (SN04) : 4 départements

- **Birkelane** (SN0401) : 2 arrondissements — Keur Mboucki, Mabo
- **Kaffrine** (SN0402) : 2 arrondissements — Gnibi, Katakel
- **Koungheul** (SN0403) : 3 arrondissements — Ida Mouride, Lour Escale, Missira Wadène
- **Malem-Hodar** (SN0404) : 2 arrondissements — Darou Minam 2, Sagna

### Kaolack (SN05) : 3 départements

- **Guinguinéo** (SN0501) : 2 arrondissements — Mbadakhoune, Nguélou
- **Kaolack** (SN0502) : 3 arrondissements — Koumbal, Ndiédiéng, Ngothie
- **Nioro du Rip** (SN0503) : 3 arrondissements — Médina Sabakh, Paoscoto, Wak Ngouna

### Kédougou (SN06) : 3 départements

- **Kédougou** (SN0601) : 2 arrondissements — Bandafassi, Fongolembi
- **Salémata** (SN0602) : 2 arrondissements — Dakatéli, Dar Salam
- **Saraya** (SN0603) : 2 arrondissements — Bembou, Sabodala

### Kolda (SN07) : 3 départements

- **Kolda** (SN0701) : 3 arrondissements — Dioulacolon, Mampatim, Saré Bidji
- **Médina-Yorofoula** (SN0702) : 3 arrondissements — Fafacourou, Ndorna, Niaming
- **Vélingara** (SN0703) : 3 arrondissements — Bonconto, Pakour, Saré Coly Sallé

### Louga (SN08) : 3 départements

- **Kébémer** (SN0801) : 3 arrondissements — Darou Mousty, Ndande, Sagata Geth
- **Linguère** (SN0802) : 4 arrondissements — Barkédji, Dodji, Sagata Diolof, Yang-Yang
- **Louga** (SN0803) : 4 arrondissements — Keur Momar Sarr, Koki, Mbédiène, Sakal

### Matam (SN09) : 3 départements

- **Kanel** (SN0901) : 2 arrondissements — Orkadiéré, Ouro Sidi
- **Matam** (SN0902) : 2 arrondissements — Agnam Civol, Ogo
- **Ranérou** (SN0903) : 1 arrondissement — Vélingara

### Saint-Louis (SN10) : 3 départements

- **Dagana** (SN1001) : 2 arrondissements — Mbane, Ndiaye Ngènt
- **Podor** (SN1002) : 4 arrondissements — Cas Cas, Gamadji Sarré, Saldé, Thillé Boubakar
- **Saint Louis** (SN1003) : 1 arrondissement — Rao

### Sédhiou (SN11) : 3 départements

- **Bounkiling** (SN1101) : 3 arrondissements — Bogal, Bona, Diaroumé
- **Goudomp** (SN1102) : 3 arrondissements — Djibanar, Karantaba, Simbandi Brassou
- **Sédhiou** (SN1103) : 3 arrondissements — Diendé, Djibabouya, Djirédji

### Tambacounda (SN12) : 4 départements

- **Bakel** (SN1201) : 3 arrondissements — Bellé, Kéniéba, Moudéri
- **Goudiry** (SN1202) : 4 arrondissements — Bala, Bouinguel Bamba, Dianké Makan, Koular
- **Koumpentoum** (SN1203) : 2 arrondissements — Bamba Tialène, Koutiaba Wolof
- **Tambacounda** (SN1204) : 3 arrondissements — Koussanar, Makacoutibantang, Missira

### Thiès (SN13) : 3 départements

- **Mbour** (SN1301) : 3 arrondissements — Fissel, Séssène, Sindia
- **Thiès** (SN1302) : 3 arrondissements — Keur Moussa, Noto, Thiénaba
- **Tivaouane** (SN1303) : 4 arrondissements — Méouane, Mérina Dakhar, Niakhène, Pambal

### Ziguinchor (SN14) : 3 départements

- **Bignona** (SN1401) : 4 arrondissements — Kataba 1, Sindian, Tanghori, Tendouck
- **Oussouye** (SN1402) : 2 arrondissements — Cabrousse, Loudia Wolof
- **Ziguinchor** (SN1403) : 2 arrondissements — Niaguis, Niassia
