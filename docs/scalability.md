# Montée en charge

- **Statut :** proposition de la phase 1, à valider. Aucun chiffre de capacité n'a été mesuré : les seuils ci-dessous sont des déclencheurs à mesurer et des objectifs de départ, jamais des garanties.
- **Date :** 19 novembre 2026.
- **Sources :** cahier des charges, parties 1.3, 11, 14 et recommandation 6 (préparer la montée en charge progressivement).
- **Documents liés :** [architecture.md](architecture.md), [database.md](database.md), [rendering-strategy.md](rendering-strategy.md), [security.md](security.md).

## 1. Posture

L'ambition de plusieurs millions d'utilisateurs est une trajectoire de croissance, non un point de départ. La démarche est :

1. **Concevoir proprement dès le départ** ce qui est coûteux à changer plus tard : modèle de données, index, mise en cache des pages publiques, pagination stricte, validation et limitation de débit.
2. **Mesurer avant d'optimiser** : chaque palier est déclenché par une mesure, pas par une impression.
3. **Ne rien construire en avance** : aucun service supplémentaire tant qu'un seuil mesuré ne le justifie.

Hors périmètre actuel, et volontairement : séparation en micro-services, files de messages dédiées, moteur de recherche externe, déploiement actif dans plusieurs régions, partitionnement horizontal de la base.

## 2. Paliers

```mermaid
flowchart LR
  P0["Palier 0<br/>Lancement"] --> P1["Palier 1<br/>Croissance"]
  P1 --> P2["Palier 2<br/>Passage à l'échelle"]
  P2 --> P3["Palier 3<br/>Très grande échelle"]
```

| Palier | Ordre de grandeur de restaurants | Déclencheurs mesurés pour passer au suivant | Actions |
| --- | --- | --- | --- |
| 0. Lancement | Quelques milliers | Latence élevée de la recherche, saturation de la base, taux de réussite du cache faible | Index complets dès le départ, cache des pages publiques, pagination stricte, supervision de base, tests de charge initiaux |
| 1. Croissance | Dizaines de milliers à centaines de milliers | Latence du 95e centile de la recherche au-dessus de l'objectif, processeur de la base soutenu à un niveau élevé, tâches périodiques qui dépassent leur budget de temps | Ajustement de la taille de la base, optimisation des requêtes lentes, partitionnement du journal d'audit et des événements de webhooks, réglage du cache |
| 2. Passage à l'échelle | Centaines de milliers à millions | Saturation en lecture, coût d'infrastructure disproportionné, pics de trafic | Réplicas de lecture pour les lectures publiques, découpage plus fin du cache, précalcul de la recherche par cellules géographiques si nécessaire, traitement des images en arrière-plan |
| 3. Très grande échelle | Plusieurs millions | Limites propres à la plateforme d'hébergement ou de base | Étude dédiée : séparation de services, recherche spécialisée, architecture multi-régions. Aucune décision n'est prise à l'avance |

Les ordres de grandeur sont indicatifs ; ce sont les mesures qui décident. Le cahier précise lui-même que plusieurs millions de connexions simultanées demanderont une stratégie spécifique de dimensionnement, de cache, de gestion des connexions, d'optimisation et de supervision.

## 3. Base de données : index et requêtes

Les index de départ sont listés dans [database.md](database.md), section 6. Règles complémentaires :

- **Proximité :** index GiST partiel sur la position des restaurants actifs, tri par plus proches voisins avec limite ([architecture.md](architecture.md), ADR-003). Le plan d'exécution est vérifié par un test (le parcours par l'index doit être utilisé, pas un tri complet) et contrôlé à chaque palier avec un volume réaliste. **Mesuré en phase 16 sur un million de restaurants : section 14.**
- **Statistiques à jour :** mise à jour des statistiques après chaque import massif ; réglage du nettoyage automatique pour les tables à forte écriture.
- **Colonnes explicites :** aucune requête n'utilise une sélection de toutes les colonnes ; les réponses publiques ne contiennent que le nécessaire.
- **Pagination :** stricte et plafonnée pour le public (dix résultats, profondeur limitée). Pour l'administration, pagination par curseur (sur une clé triée) plutôt que par décalage, qui devient coûteux sur de grosses tables.
- **Comptages :** pas de comptage exact des grosses tables à chaque affichage ; estimations ou valeurs précalculées pour les statistiques.
- **Durées maximales :** limite de durée des requêtes pour le rôle anonyme, pour qu'une requête mal formée n'immobilise pas la base.
- **Suivi des requêtes lentes :** statistiques d'exécution des requêtes activées et examinées à chaque palier.
- **Partitionnement :** `audit_logs` et `payment_webhook_events` sont conçues pour être partitionnées par mois ; la purge devient la suppression d'une partition ancienne.
- **Identifiants :** l'ordre aléatoire des identifiants fragmente les index des très grosses tables ; une génération ordonnée dans le temps sera évaluée pour `restaurants`, `payments` et `audit_logs` au palier 1.
- **Recherche par nom :** index de similarité sur le nom normalisé ; si les besoins de recherche textuelle dépassent ce cadre (fautes de frappe, pertinence), un moteur de recherche spécialisé sera étudié au palier 2 ou 3, pas avant.

## 4. Cache

```mermaid
flowchart LR
  B["Navigateur<br/>et service worker"] --> C["Réseau de diffusion<br/>pages ISR, API publiques"]
  C --> N["Next.js<br/>cache de données"]
  N --> D["PostgreSQL"]
```

| Couche | Contenu | Règles |
| --- | --- | --- |
| Navigateur et service worker | Interface, derniers restaurants et menus consultés | Données identifiées comme mises en cache ; aucune mise en cache des pages privées ni des paiements ([architecture.md](architecture.md), ADR-010) |
| Réseau de diffusion | Pages ISR, API publiques de lecture, géographie, images | Aucune donnée personnelle ni cookie dans les réponses publiques ; en-têtes de cache explicites |
| Cache de données de Next.js | Résultats de requêtes publiques | Invalidation par étiquette ([rendering-strategy.md](rendering-strategy.md), section 3) |
| Base | Source de vérité | Contrôle d'éligibilité à chaque requête |

- **Clé de cache de la recherche :** paramètres validés et normalisés, coordonnées arrondies à **trois décimales de degré, environ 110 mètres** (question ouverte 17, réalisée en phase 16 ; cache public de 30 secondes). Les visiteurs proches partagent les mêmes réponses : le taux de réussite du cache est la mesure clé du palier 0, à suivre dès le lancement.
- **Ressources statiques :** nom de fichier contenant un condensé, durée de cache longue.
- **Géographie :** données quasi statiques, cache de longue durée, invalidation à chaque import.

## 5. Connexions à la base

- L'application utilise la bibliothèque cliente de Supabase, qui appelle l'API de la base par HTTP : le nombre de connexions directes à PostgreSQL reste faible et géré côté Supabase.
- Si un composant devait se connecter directement à PostgreSQL depuis un environnement sans serveur (non prévu), il utiliserait le mode « transaction » du mutualiseur de connexions de Supabase, adapté aux fonctions éphémères, en tenant compte de l'absence de prise en charge des requêtes préparées dans ce mode. Les migrations et les outils utilisent une connexion directe ou en mode « session ».
- Les limites de connexions dépendent de la taille de la base : elles sont suivies par la supervision et déclenchent le passage au palier suivant.
- **Requêtes sous règles d'accès (prompt 26)** : toute lecture d'un restaurateur filtre sur ses restaurants (la règle d'accès seule examine la table entière) ; dans une politique, la permission est écrite avant la vérification de propriété, appelée à chaque ligne. Mesures : [performance.md](performance.md), section 8.

## 6. Images et stockage

- Préparation avant envoi dans le navigateur (1 200 px, WebP, moins de 200 Kio, miniature de 400 px), contrôle côté serveur (signature, taille, dimensions) et huit photos au plus par restaurant ([security.md](security.md), M5 et section 23).
- Plusieurs largeurs précalculées à l'envoi pour servir à chaque appareil une image adaptée, plutôt que de transformer à chaque affichage. La transformation d'images à la demande de Supabase dépend du plan ; l'optimisation d'images de Vercel a un coût lié à l'usage : l'arbitrage est mesuré à la phase 6.
- Images servies avec un cache de longue durée (noms uniques). Surveillance de la bande passante sortante, premier poste de coût probable.
- Nettoyage périodique des fichiers orphelins.

## 7. Tâches planifiées à grande échelle

- Traitement par lots bornés avec verrouillage `FOR UPDATE SKIP LOCKED` : plusieurs exécutions peuvent se chevaucher sans conflit.
- Chaque exécution respecte un budget de temps et reprend là où la précédente s'est arrêtée, grâce à l'état porté par les données ([architecture.md](architecture.md), ADR-005).
- Indicateur de retard (nombre d'abonnements échus non encore traités) suivi par la supervision.
- Notifications : clé d'idempotence, plafonds d'envoi du service d'e-mail, reprise après échec.

## 8. Écriture et paiements

- Le volume d'écriture est modeste par rapport à la lecture ; la charge à surveiller est celle des notifications de paiement groupées autour des dates d'expiration. La confirmation est une fonction SQL courte et idempotente ; le point d'entrée répond vite et laisse les traitements lourds aux tâches planifiées.
- Les pics de fin de mois sont simulés dans les tests de charge de la phase 12.

## 9. Budgets de performance (objectifs de départ)

Ces valeurs sont des propositions à ajuster après mesure sur téléphone d'entrée de gamme et connexion lente émulée. Elles servent de seuils de contrôle dans l'intégration continue et en phase 12.

| Indicateur | Objectif de départ |
| --- | --- |
| Plus grand contenu affiché (LCP), 75e centile, sur connexion mobile lente émulée | 2,5 secondes ou moins (seuil usuel de bonne expérience) |
| Réactivité aux interactions (INP), 75e centile | 200 millisecondes ou moins (seuil usuel) |
| Décalage cumulé de mise en page (CLS) | 0,1 ou moins (seuil usuel) |
| JavaScript initial d'une page publique, compressé | 100 Ko ou moins |
| Poids d'une page publique hors images, compressé | 150 Ko ou moins |
| Photo principale d'un résultat de recherche | Quelques dizaines de Ko, en WebP, à dimension adaptée |
| Première recherche | Dix résultats au plus, réponse JSON minimale |

Tout dépassement bloque la livraison de la page concernée, ou doit être justifié par écrit.

**Première mesure (phase 3, page d'accueil `/fr`, build de production).** JavaScript initial : 148 Ko compressés pour les navigateurs modernes (605 Ko bruts, polyfills des navigateurs anciens compris), soit environ 132 Ko pour React et Next.js, environ 10 Ko pour le moteur de traduction `next-intl` et environ 6 Ko pour le sélecteur de langue. Les polyfills (39 Ko compressés) ne sont chargés que par les navigateurs qui ne gèrent pas les modules. **Le socle React et Next.js dépasse à lui seul l'objectif de départ de 100 Ko** : cet objectif sera à rediscuter avec vous (le relever, ou réduire le JavaScript côté client par d'autres moyens) avant la phase 12. HTML de la page : 11 Ko.

**Mesure de la phase 17 (pages publiques, build de production, visite À FROID : navigateur neuf, écran de 360 px).** Octets transférés compressés, relevés par le protocole de débogage de Chromium (`tests/e2e/public-pages.spec.ts`, qui borne le HTML à 60 Ko et le poids hors images à 260 Ko) :

| Page | HTML | JavaScript | Feuille de style | Total hors images |
| --- | --- | --- | --- | --- |
| Accueil `/fr` | 9,7 Ko | 194,7 Ko | 7 Ko | 228 Ko |
| Recherche `/fr/search` | 9,8 Ko | 194,7 Ko | 7 Ko | 230 Ko |
| Fiche d'un restaurant | 12,7 Ko | 200 Ko | 7 Ko | 237 Ko |
| Menus d'un restaurant | 10,2 Ko | 200 Ko | 7 Ko | 236 Ko |

- **Les pages de la phase 17 sont légères par elles-mêmes** : d'après le manifeste du build, le code propre à une page (hors socle) pèse 41 à 50 Ko compressés, soit **2 à 6 Ko de plus** que la page de connexion (44 Ko) ; l'îlot « restaurants proches » de l'accueil et l'indicateur « ouvert maintenant » y sont compris. Le HTML d'une fiche pèse 13 Ko.
- **Le JavaScript initial (195 à 200 Ko) dépasse l'objectif de 100 Ko, comme depuis la phase 3** (148 Ko alors) : il est dû au socle React et Next.js, au moteur de traduction, au sélecteur de langue et au code commun du gabarit, **identique pour toutes les pages**. Depuis la phase 3, il a grossi de 50 Ko environ au fil des phases suivantes (code commun du gabarit, géolocalisation, recherche, messages) : le dépassement est **justifié par écrit ici** et sera rediscuté en phase 12 avec vous (le relever, ou chercher des économies : découpage plus fin, messages par page).
- **Aucun préchargement en arrière-plan des liens vers l'espace professionnel** (`prefetch={false}`) : il tirait trois fois la page de connexion (11 Ko) à chaque ouverture de l'accueil.
- **Images** : photo principale de 1 200 px au plus (une seule chargée tout de suite, priorité), vignettes de 400 px chargées à la demande ; plats en vignettes carrées. Les images de l'essai sont minuscules : le poids réel dépend des photos des restaurateurs (limites de la section 6).


**Budgets définitifs (prompt 26, 05/12/2026).** Ils sont définis dans `tests/performance/budgets.ts` et contrôlés par l'intégration continue ; valeurs, mesures et justification (dont l'objectif de 100 Ko, non atteignable avec Next.js) : [performance.md](performance.md). Le tableau de départ ci-dessus est conservé pour mémoire.

## 10. Supervision

| Domaine | Indicateurs |
| --- | --- |
| Base de données | Processeur, mémoire, connexions, requêtes lentes, taille des tables et des index, retard de réplication si réplicas |
| Plateforme d'hébergement | Erreurs, durées d'exécution, nombre d'invocations, bande passante, échecs de tâches planifiées |
| Application | Latence de la recherche (95e centile), taux de réussite du cache, taux d'erreur, échecs de webhooks, divergences de paiement, retard des tâches, échecs d'envoi d'e-mails |
| Sécurité | Pics de refus d'autorisation, de limitation de débit, de signatures invalides, créations d'administrateurs ([security.md](security.md), section 10) |
| Coûts | Alertes de dépense sur l'hébergement, la base, le stockage et la bande passante |
| Disponibilité | Sonde externe sur la page d'accueil, une page de restaurant et la recherche |

- Les journaux ne contiennent aucune donnée personnelle ([security.md](security.md), section 11).
- Les seuils d'alerte sont fixés après les premières mesures, puis revus à chaque palier.
- Un outil de suivi des erreurs est une dépendance : il suivra la règle de justification de CLAUDE.md, section 2, avant tout ajout.
- Les objectifs de disponibilité seront définis avec vous avant la phase 13.
- **État au 10/12/2026 (phase 31), solution légère sans nouvelle dépendance :** alertes par e-mail envoyées par l'application sur les erreurs graves, les échecs de paiement et de tâche planifiée et les pics de refus ; route de santé `GET /api/health` et deux sondes externes gratuites (UptimeRobot, en service depuis le 11/12/2026) ; quotas et seuils d'usage relevés à la main chaque mois, car les offres gratuites n'offrent ni alertes d'usage ni plafond de dépense. Détail et limites : [runbooks/supervision.md](runbooks/supervision.md) et [runbooks/quotas.md](runbooks/quotas.md). Ce qui reste à faire quand la charge l'exigera : mesures de latence en continu, tableau de bord de la base (offre payante).

## 11. Tests de charge (phase 12)

| Scénario | Objectif |
| --- | --- |
| Recherche de proximité sur un jeu de données synthétique volumineux | Plan d'exécution correct, latence du 95e et du 99e centile, effet du cache |
| Pages de restaurants et de menus | Taux de réussite du cache, comportement lors de la régénération |
| Rafale de notifications de paiement | Idempotence, absence de verrous prolongés, durée de traitement |
| Tâche d'expiration sur un grand nombre d'abonnements | Respect du budget de temps, reprise après interruption |
| Réseau lent et appareil modeste | Respect des budgets de la section 9 |
| Hors connexion | Interface essentielle disponible après une première visite |

- Les données de test sont synthétiques ; aucune donnée réelle n'est copiée en préproduction.
- L'outil de génération de charge sera choisi en phase 12 (un outil autonome, non ajouté au `package.json` sauf justification).
- Les scripts et les rapports résident dans `tests/performance`.
- **Choix fait au prompt 27** : aucun outil ajouté (`fetch` de Node piloté par Playwright, `tests/performance/load.spec.ts`), essais sur le poste ; résultats en section 15.

## 12. Choix d'hébergement et latence

Les utilisateurs sont en Afrique ; la région de la base et celle des fonctions pèsent directement sur la latence des pages dynamiques et des recherches. Les régions réellement disponibles chez Supabase et Vercel, et leur latence depuis les villes cibles, seront vérifiées par mesure avant le choix (question ouverte 21). Le cache du réseau de diffusion limite l'effet de la distance pour les pages publiques ; il ne le supprime pas pour les espaces privés. **Mesures et décisions du 23/11/2026** (section 14.9) : depuis le Sénégal, 120 ms d'aller-retour vers l'Irlande contre 588 ms vers l'Oregon ; production en Irlande, fonctions Vercel à Dublin (`vercel.json`). La question ouverte 21 reçoit une réponse pour la région, pas encore pour les plans.

## 13. Liste de contrôle par palier

**À faire dès le palier 0 :**

- tous les index de [database.md](database.md), section 6 ;
- cache des pages publiques et de l'API de lecture, en-têtes explicites ;
- pagination stricte, plafonds de taille et de profondeur ;
- durée maximale des requêtes publiques ;
- supervision de base et alertes de coûts ;
- test de plan d'exécution de la recherche ;
- budgets de performance contrôlés.

**À étudier aux paliers suivants, uniquement si les mesures le justifient :** partitionnement, réplicas de lecture, précalcul par cellules, traitement d'images en arrière-plan, moteur de recherche spécialisé, séparation de services.


## 14. Recherche géographique : mesures sur un million de restaurants (phase 16)

**Statut :** mesuré le 23/11/2026 sur le poste de développement. Les chiffres absolus dépendent de ce poste (voir « Conditions ») ; ce qui est démontré, c'est le **plan d'exécution** (l'index est utilisé) et le **comportement** (aucune dégradation avec la profondeur de pagination). Ils seront refaits à chaque palier (section 2) et sur l'environnement de préproduction avant le lancement.

### 14.1. Méthode

- **Jeu de données synthétique** : `node scripts/perf/generate-restaurants.mjs` (jamais exécuté en préproduction ni en production : aucune connexion réseau, uniquement `docker exec` dans la base locale ; `scripts/perf/README.md`). **1 000 000 de restaurants** dont **940 922 éligibles** (94 % ; 3 % suspendus, 3 % d'abonnements « actifs » mais échus dans le temps), avec abonnements et photo principale pour 70 % d'entre eux. Positions groupées en 2 000 villes (semis gaussien, quelques villes très denses) sur l'étendue du continent, dont 2 % de positions strictement identiques (départage par identifiant). Données déterministes.
- **Mesure** : `node scripts/perf/measure-search.mjs --runs 100`. Chaque scénario est rejoué avec des points différents, **avec les droits d'un visiteur** (rôle `anon`), et mesuré **dans la base** (sans réseau ni application). Deux passages : **à froid** (points tous différents, peu de pages en mémoire) puis **à chaud** (mêmes points rejoués, régime établi). Le plan réel des requêtes internes est capturé avec `auto_explain` (EXPLAIN ANALYZE des instructions imbriquées des fonctions).
- **Conditions** : Docker Desktop sur un portable Windows ; machine virtuelle de **3,7 Go** de mémoire (le jeu pèse 1,5 Go avec ses index : il ne tient pas en mémoire), PostgreSQL 17.11, PostGIS 3.3.7, `shared_buffers` à 128 Mo (défaut), disque du portable. **Un environnement hébergé correctement dimensionné (jeu de travail en mémoire) donnera des durées « à froid » proches de celles « à chaud ».**
- **Taille sur disque** : table des restaurants 242 Mo ; index GiST de proximité 71 Mo, trigrammes du nom normalisé 32 Mo, ordre alphabétique 55 Mo, trigrammes du nom brut 32 Mo (retiré par la migration 20261123180000, voir 14.5). Création : GiST 14 s, trigrammes 82 s et 33 s, ordre alphabétique et autres index de quelques secondes.

### 14.2. Résultats

Durées en millisecondes. Budget du script : proximité à chaud ≤ 100 ms (95e centile) et à froid ≤ 500 ms.

| Scénario (dix résultats) | Passages | À froid : médiane | 95e centile | Maximum | À chaud : médiane | 95e centile | Maximum |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Proximité, point en ville, page 1** | 100 | 25,3 | 56,9 | 371 | **4,5** | **9,2** | 17,5 |
| Proximité, point rural (loin de toute ville), page 1 | 100 | 17,1 | 35,9 | 55 | 3,4 | 7,8 | 15,0 |
| Proximité, **page 2** (curseur) | 100 | 10,2 | 16,5 | 30,7 | 3,0 | 5,1 | 6,9 |
| Proximité, **page 5** (curseur) | 100 | 9,5 | 14,4 | 112 | 3,2 | 5,8 | 11,6 |
| Nom courant (« baobab ») autour d'une position | 25 | 13,7 | 17,4 | 28 | 6,2 | 7,5 | 7,7 |
| Nom courant (« chez ») autour d'une position rurale | 25 | 91 | 180 | 189 | 106 | 201 | 260 |
| Nom rare autour d'une position | 25 | 88 | 400 | 508 | 39 | 49 | 57 |
| Nom rare dans un pays | 25 | 10,1 | 13,4 | 37 | 10,8 | 14,5 | 16,1 |
| Nom courant dans un pays, sans position (ordre alphabétique) | 25 | 280 | 2 213 | 2 662 | 194 | 485 | 613 |
| Pays seul, sans position | 25 | 1,9 | 2,6 | 9,6 | 2,3 | 3,7 | 3,9 |
| Région seule, sans position | 25 | 4,1 | 5,3 | 26 | 4,3 | 6,0 | 6,1 |
| Région et quartier, sans position | 25 | 156 | 244 | 248 | 176 | 281 | 298 |
| Pays avec position **hors du pays** | 25 | 683 | 999 | 1 112 | 683 | 1 202 | 1 338 |
| Région avec position **hors de la région** | 25 | 377 | 532 | 647 | 414 | 654 | 702 |

Lecture :

- **La proximité tient son rôle** : 4,5 ms à chaud (95e centile 9 ms), 25 ms à froid sur ce poste limité en mémoire, **sans dégradation avec la profondeur** : la page 5 coûte autant que la page 1 (le curseur de la section 14.4 n'a pas à être remplacé).
- Les recherches qui **commencent par la position** (nom courant, zone proche de la position) restent rapides (6 à 13 ms).
- Les **cas coûteux sont connus et bornés** : une zone **très large et éloignée** de la position (un pays entier : 40 000 restaurants à trier par distance, un peu moins d'une seconde) et un **nom courant dans un pays sans position** (4 000 correspondances à trier par nom, 200 à 500 ms). Ce sont des replis de la recherche manuelle, pas le chemin principal. Pistes si les mesures du palier 1 le justifient : cellules géographiques précalculées, index de zone ordonné par nom (colonne par colonne), réplica de lecture (section 2).

### 14.3. Plan d'exécution de la proximité (capturé sur le million de lignes, cache chaud)

```text
Nested Loop Left Join                                         0,58 ms ; 162 pages lues (toutes en mémoire)
  -> Limit (10)
       -> Incremental Sort   clé (distance, id) ; clé déjà ordonnée : distance
            -> Nested Loop
                 -> Index Scan using restaurants_location_visible_gist_idx   « Order By: location <-> point »   11 lignes lues
                 -> Index Scan using subscriptions_restaurant_id_key         abonnement actif et non échu (contrôle à chaque requête)
  -> Index Scan using restaurant_photos_restaurant_position_idx             photo principale, 10 recherches
```

- **L'index GiST partiel est utilisé**, en parcours par plus proches voisins (« Order By ») : 11 lignes lues pour 10 renvoyées, **aucun parcours séquentiel** de la table des restaurants (le script échoue sinon ; un test pgTAP le vérifie aussi sur un petit jeu en interdisant le parcours séquentiel).
- Le **tri incrémental** départage les égalités de distance par l'identifiant sans parcourir davantage l'index : c'est ce qui rend le curseur (distance, identifiant) exact.
- Le **point rural** lit davantage de pages d'index (48 au lieu de 16) pour le même résultat : 2,4 ms contre 0,6 ms à chaud.
- Les plans de la page suivante (le curseur devient un filtre sur la sortie ordonnée), du nom rare (index trigramme) et du nom courant autour d'une position sont conformes et figurent dans la sortie du script.

### 14.4. Le curseur dégrade-t-il l'usage de l'index ?

**Non.** Le curseur (distance, identifiant) est un **filtre** posé sur la sortie ordonnée de l'index : la page suivante relit les lignes déjà vues avant de reprendre (au plus cinquante lignes, profondeur maximale). Mesuré : page 2 à 3,0 ms, page 5 à 3,2 ms à chaud (page 1 : 4,5 ms). Aucune alternative n'est nécessaire à cette profondeur. Alternatives écartées : le décalage (`offset`) coûte autant et perd les égalités ; une borne `ST_DWithin` exclurait l'index pour la borne basse. Si la profondeur maximale devait dépasser une centaine de résultats, il faudrait mesurer de nouveau.

### 14.5. Décisions prises à partir des mesures

1. **Une zone ou une position sont exigées pour chercher par nom.** Un nom seul, classé par ordre alphabétique, obligeait la base à récupérer et trier tous les restaurants qui le contiennent : **3,4 secondes (médiane) pour « chez », jusqu'à 21 secondes au 95e centile** (première mesure). Avec une position, la recherche part des plus proches ; avec un pays, l'ensemble à trier est borné.
2. **Stratégie en deux temps pour le classement par distance avec filtres** : lecture des mille restaurants les plus proches puis filtres (exact si la page est pleine) ; sinon, filtres d'abord (index trigramme ou zone) puis tri par distance. Sans elle, « baobab » près d'une ville coûtait **près de deux secondes** : le planificateur prévoit quelques dizaines de correspondances pour un mot qui en a cent mille (l'estimation d'un « contient » ne tient pas compte de la fréquence réelle) et choisit un tri de toutes les correspondances. Le temps B est matérialisé : sans cela, un pays absent des environs faisait lire des centaines de milliers de lignes (plus de six secondes par appel). Choix de **mille** : un nom porté par 1 % des restaurants au moins est trouvé au temps A ; un nom plus rare passe au temps B ; mille lignes lues pour rien coûtent une trentaine de millisecondes (trois mille en coûtaient près de cent).
3. **Index d'ordre alphabétique** `restaurants_name_order_idx` (55 Mo) : la zone seule passe de **336 ms à 2 ms** (pays) pour un classement par nom, et la reprise par curseur (nom, identifiant) devient une lecture d'index.
4. **Droit d'exécution de la normalisation** (défaut trouvé pendant la mesure, corrigé et couvert par un test) : voir [security.md](security.md), section 25.
5. **L'index sur le nom brut est retiré** (migration `20261123180000_drop_raw_name_index.sql`, décision du 23/11/2026 : le propriétaire a délégué le choix, sur la rapidité et la sécurité). Plus aucune requête ne l'utilise (la recherche passe par l'index du nom normalisé) ; il coûte 32 Mo par million de lignes à garder en mémoire, et un index GIN est l'un des plus lourds à maintenir à chaque création et à chaque renommage ; sa présence ne protège de rien. Le test existant `08-restaurants` en vérifiait l'existence : il vérifie désormais l'index du nom normalisé (adaptation consignée dans la matrice de non-régression) et le test `30-proximity-search` vérifie l'absence de l'ancien. Réversible en quelques secondes (recréation de l'index).
6. **Cache** : `s-maxage=30` avec `stale-while-revalidate=60` (section 4) ; la position arrondie à 110 m partage les réponses entre les visiteurs d'un même quartier.

### 14.6. Ce qui n'est pas mesuré ici

Latence depuis les autres villes cibles (question ouverte 21), régions et plans réellement proposés au lancement, coût de la signature des miniatures (une requête de stockage par page), taux de réussite réel du cache du réseau de diffusion, charge concurrente sur une base hébergée dimensionnée : les sections 14.7 à 14.9 donnent la charge sur le portable de développement et la latence réseau depuis le Sénégal. Ces mesures relèvent de la phase 12 (section 11) et du choix d'hébergement.

### 14.7. Charge concurrente (mesurée le 23/11/2026)

**Méthode.** `node scripts/perf/measure-concurrency.mjs` : `pgbench` (dans le conteneur de la base locale, jamais en préproduction ni en production) fait tourner N clients simultanés pendant 20 à 30 secondes (échauffement de 30 à 60 secondes, non mesuré). Chaque requête reproduit celle de l'API : une transaction, le rôle `anon` (`set local role`), l'appel de la fonction de recherche, protocole préparé, sur le million de restaurants. Les latences viennent du journal de `pgbench` (une ligne par transaction) : médiane, 95e et 99e centiles, en millisecondes. Aucune transaction n'a échoué, à aucun niveau de charge.

**Conditions (limites de la mesure).** Portable à **4 cœurs physiques (8 fils)**, `pgbench` et la base sur les **mêmes** processeurs ; machine virtuelle de 3,7 Go, `shared_buffers` à 128 Mo, `max_connections` à 100. **Mémoire de Windows saturée pendant la mesure** (0,2 Go libre sur 7,7 Go : la machine virtuelle de Docker est en grande partie paginée sur le disque de Windows). Ces chiffres sont donc une **borne basse** : une base hébergée dont la mémoire contient le jeu de travail fera mieux ; ce qui est démontré, c'est la forme de la courbe et le comportement à saturation.

**Profil A : proximité seule, 50 positions distinctes** (jeu de travail de quelques dizaines de mégaoctets : régime « mémoire »).

| Clients | Transactions par seconde | Médiane | 95e centile | 99e centile |
| --- | --- | --- | --- | --- |
| 1 | 114 | 6,1 | 19,7 | 37,8 |
| 4 | **327** | 9,0 | 22,7 | 36,3 |
| 8 | 287 | 17,5 | 64,7 | 143,8 |
| 16 | 295 | 29,3 | 154,5 | 345,8 |
| 32 | 189 | 77,2 | 512,5 | 2 279,6 |
| 64 | 44 | 399,1 | 9 032,8 | 13 185,4 |

**Profil B : mélange de l'API (80 % proximité, 10 % nom courant avec position, 10 % zone sans position), 50 positions et 3 zones.**

| Clients | Transactions par seconde | Proximité : médiane | 95e centile | Nom + position : 95e centile | Zone seule : 95e centile |
| --- | --- | --- | --- | --- | --- |
| 1 | 51 | 5,4 | 14,6 | 157,6 | 185,9 |
| 4 | 72 | 10,6 | 32,8 | 609,8 | 904,4 |
| 8 | **117** | 14,8 | 55,3 | 648,2 | 789,8 |
| 16 | 92 | 34,0 | 151,3 | 1 434,6 | 1 453,9 |
| 32 | 59 | 58,8 | 490,7 | 4 808,7 | 5 767,2 |

**Profil C : même mélange, 2 000 positions et 60 zones** (le jeu de travail dépasse la mémoire de la machine virtuelle : régime « disque »).

| Clients | Transactions par seconde | Proximité : médiane | 95e centile | 99e centile |
| --- | --- | --- | --- | --- |
| 1 | 9 | 29,8 | 66,0 | 104,7 |
| 4 | 26 | 44,6 | 168,4 | 466,9 |
| 8 | 34 | 64,0 | 498,8 | 1 029,5 |
| 16 | 17 | 212,1 | 1 599,9 | 1 909,5 |
| 32 | 8 | 964,0 | 5 148,1 | 16 326,9 |

**Lecture.**

1. **Le débit plafonne au nombre de cœurs, sans erreur.** Profil A : le maximum (environ 300 recherches de proximité par seconde) est atteint dès 4 clients, soit le nombre de cœurs physiques ; au-delà, le débit ne croît plus et la latence augmente en proportion de la file d'attente (loi de Little), sans échec. La proximité reste sous **65 ms au 95e centile jusqu'à 8 clients simultanés** (près de 290 par seconde). Au-delà de 32 clients (quatre fois les fils de la machine, mémoire saturée), le service se dégrade nettement : ce régime ne doit jamais être atteint (voir les protections ci-dessous).
2. **La mémoire est la première limite, avant le processeur.** Profil C : avec 2 000 cellules différentes, chaque recherche lit environ 160 pages (1,3 Mo) absentes de la mémoire et le débit tombe à 10 à 30 par seconde, quatre à dix fois moins que le profil A. Règle de dimensionnement : **la mémoire de la base doit contenir le jeu de travail** (les index de proximité et les lignes consultées, soit les villes actives), et non tout le million de lignes (1,5 Go avec ses index).
3. **Les requêtes lourdes dominent la queue de la distribution.** Dans le mélange, 20 % de requêtes de nom ou de zone (40 à 100 ms à chaud en séquentiel, voir ci-dessous) divisent par trois le débit maximal (environ 100 par seconde) et portent le 95e centile à 600-900 ms dès 4 clients. Elles sont aussi celles que le cache du réseau de diffusion absorbe le mieux (peu de combinaisons possibles de zone et de nom).
4. **La recherche par zone seule dépend de la taille de la région** (mesure séquentielle, sans concurrence). Les 342 régions du jeu ont de 793 à 13 641 restaurants (médiane 1 754). Vingt régions rejouées trois fois, troisième passage à chaud : **38 à 50 ms (médiane) pour une région de moins de 4 000 restaurants, 7 ms pour les plus grandes** (l'ordre alphabétique est alors lu directement dans l'index). Le plan lit une page de table par restaurant de la région puis trie. Sur l'ensemble des 342 régions, la mémoire de cette machine ne suffit plus à tout garder : médianes de 127 à 243 ms et **pire cas à 3,4 secondes**, au-delà de la limite de durée du rôle `anon` (section 14.8) : sur un poste dont la mémoire contient le jeu de travail, l'ordre de grandeur est celui du régime chaud. Piste si les mesures du palier 1 le justifient : un index composite (niveau, nom, identifiant) par niveau administratif et une branche par niveau dans la fonction (environ 55 Mo par niveau et par million de lignes, et un coût d'écriture par niveau) ; non réalisé, car la recherche par zone seule est le repli de la recherche manuelle et le cache la sert.

**Capacité : ce que ces chiffres veulent dire.** Le cache public de 30 secondes (section 4) fait que **chaque combinaison de paramètres (position arrondie à 110 m, page, filtres) ne parvient à la base qu'une fois par fenêtre de 30 secondes et par région du réseau de diffusion**, quel que soit le nombre de visiteurs. La charge de la base est donc le nombre de cellules **distinctes et actives**, pas le nombre d'utilisateurs : à raison de 300 recherches distinctes par seconde, un portable de développement tiendrait de l'ordre de 9 000 cellules distinctes par fenêtre de 30 secondes. Le taux de réussite réel du cache reste à mesurer dès le lancement (section 4) ; tant qu'il n'est pas connu, le dimensionnement se fait sur le cas sans cache.

### 14.8. Protections contre la saturation et décisions

1. **Aucune requête n'est modifiée pour la charge** : le débit plafonne au processeur, sans verrou ni échec, et le coût par requête est celui des sections 14.2 et 14.3.
2. **Les bornes qui protègent la base sont déjà en place, à quatre niveaux** : quotas par adresse IP (60 recherches par minute, 30 pages par fenêtre de 10 minutes pour la lecture en continu), cache public de 30 secondes avec `stale-while-revalidate`, durée maximale de l'appel côté serveur et du client (`RPC_TIMEOUT_MS`, `REQUEST_TIMEOUT_MS`), profondeur de cinquante résultats et dix par page. S'y ajoute la **limite de durée des requêtes du rôle `anon`** (`statement_timeout` de 3 secondes pour `anon` et de 8 secondes pour `authenticated`, valeurs par défaut de Supabase, relevées le 23/11/2026 dans la base locale et dans les deux bases hébergées) : une requête qui s'emballerait est interrompue par la base au lieu d'occuper un cœur.
3. **Pas de limiteur de concurrence supplémentaire dans l'application** : les fonctions du serveur s'ajoutent à la demande ; la base est protégée par le cache, les quotas et la limite de durée. Un limiteur de plus serait un état partagé à maintenir sans gain démontré.
4. **Signaux à suivre** (section 10 ; seuils proposés, à confirmer au palier 0) : 95e centile de la recherche au-dessus de 300 ms, ou processeur de la base au-dessus de 60 % de façon soutenue, ou connexions utilisées au-delà de 70 % de la limite du plan : passage au palier suivant (taille de calcul, puis réplica de lecture, section 2).
5. **À refaire** avant le lancement sur la préproduction, avec une taille de jeu compatible avec l'offre retenue et un calcul dimensionné (phase 12), puis à chaque palier.

### 14.9. Latence réseau et région d'hébergement (mesurée le 23/11/2026)

Mesure : 30 appels successifs de `search_nearby_restaurants` par l'API publique de chaque projet hébergé, depuis le poste de développement (Sénégal), base vide (donc aucun temps de calcul : on mesure le réseau, la sécurité de transport et l'API).

| Projet | Région | Aller-retour : médiane | 95e centile | Minimum |
| --- | --- | --- | --- | --- |
| Production | eu-west-1 (**Irlande**) | **120 ms** | 154 ms | 108 ms |
| Préproduction | us-west-2 (Oregon) | 588 ms | 608 ms | 581 ms |

**Décisions.**

1. **La production reste en Irlande** (choix du propriétaire du 22/11/2026, confirmé par la mesure) : cinq fois plus rapide que l'Oregon depuis le Sénégal. L'Europe est la zone la mieux reliée à l'Afrique de l'Ouest ; les villes d'Afrique de l'Est et australe seront plus éloignées, et seules des mesures depuis ces villes (question ouverte 21) pourraient justifier un autre choix.
2. **Les fonctions du serveur sont placées à Dublin (`dub1`)**, dans la région de la base de production, par `vercel.json` (un test vérifie ce réglage). Sans ce réglage, les fonctions tournent à Washington par défaut : chaque recherche ferait deux allers-retours transatlantiques en série (la fonction SQL, puis la signature des miniatures), soit de l'ordre de 150 ms perdus pour rien (ordre de grandeur, non mesuré). Avec les deux dans la même région, l'aller-retour entre la fonction et la base se compte en millisecondes ; ce qui reste est la distance entre le visiteur et Dublin, réduite par le cache du réseau de diffusion pour les pages et les recherches publiques.
3. **La préproduction (Oregon) est cinq fois plus lente depuis l'Afrique** : acceptable pour les essais fonctionnels, **à ne pas utiliser pour valider des budgets de latence**. La recréer en Irlande est possible si une validation de latence devient nécessaire ; aucun intérêt avant la phase 12.
4. **Non mesuré** : la latence depuis les autres villes cibles (question ouverte 21), les régions de Vercel et de Supabase proposées au moment du lancement, le plan retenu. Le réglage `dub1` est à revoir si la base est un jour déplacée.

## 15. Charge de l'application complète (prompt 27, 05/12/2026)

Méthode, seuils et tableau des résultats : [performance.md](performance.md), section 13. La section 14 mesurait la base seule sur
un million de restaurants ; celle-ci mesure l'application (serveur Next.js, règles d'accès, base) sur un petit jeu de données.

**Observé.**

- **Aucune erreur** jusqu'à 100 visiteurs simultanés, sur les trois scénarios.
- **Recherche** : le débit plafonne autour de 100 à 130 requêtes par seconde sur ce poste ; au-delà de 10 visiteurs simultanés,
  le temps de réponse grandit avec la file d'attente (95e centile : 0,16 s à 10, 0,7 s à 50, 1,7 s à 100).
- **Page d'un restaurant** : préparée à l'avance, elle reste sous 0,4 s au 95e centile ; quelques réponses isolées de 2 à 6 s
  apparaissent sous forte charge (processeur partagé avec le générateur).
- **Notifications de paiement** : traitées sans perte ; les livraisons répétées et simultanées sont reconnues comme doublons.
  Le délai atteint 2 s à 100 envois simultanés, loin des conditions réelles d'un prestataire.

**Limites de la mesure.** Une seule machine pour tout ; base presque vide ; pas de réseau de diffusion, pas de fonctions Vercel,
pas de base hébergée ; durée courte (20 s par scénario). Ces chiffres ne disent donc **pas** combien de visiteurs le site en
ligne supporte. Reste à faire avant une montée en audience : rejouer ces scénarios sur une préproduction remise à jour, avec les
plans d'hébergement réellement choisis (section 14.8, point 5).
