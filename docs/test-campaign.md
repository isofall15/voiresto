# Campagne de tests (prompt 27)

Ce rapport dit ce qui est prouvé par des tests automatisés, comment les rejouer, ce qui a été corrigé et ce qui reste hors de
portée. Le détail par exigence est dans la [matrice de non-régression](non-regression-matrix.md) ; les mesures de charge sont
dans [performance.md](performance.md) §13 et les limites observées dans [scalability.md](scalability.md) §15.

## 1. Les suites et leurs commandes

| Suite | Commande | Contenu |
| --- | --- | --- |
| Unitaires, composants, API, sécurité | `npm test` | `src/**/__tests__`, `tests/security`, `tests/performance/*.test.ts`, `scripts/__tests__` |
| Paquet construit | `npm run test:build-output` | pages produites et programme envoyé au navigateur (après `npm run build`) |
| Base de données | `npm run test:db` | base reconstruite depuis les migrations, puis pgTAP (`supabase/tests/database`) |
| Intégration avec Supabase local | `npm run test:supabase` | `tests/supabase` (règles d'accès par l'API, accès concurrents, paiements, expiration) |
| Parcours | `npm run test:e2e` | `tests/e2e` et `tests/performance/*.spec.ts` (Playwright, après `npm run build`) |
| Tout sauf les parcours | `npm run check` | secrets, style, types, traductions, tests, construction, base |
| Couverture | `npm run test:coverage` | part du code de `src` exécutée par `npm test` |
| Charge (à la demande) | `npm run test:load` | recherche, page d'un restaurant, notifications de paiement, sur ce poste |
| Dépôt synchronisé | `npm run check:sync` | travail non enregistré ou non envoyé |

Toutes les suites appellent d'abord `scripts/assert-safe-env.mjs` (aucune cible de production) et n'utilisent que des données
inventées, sur la base locale. En intégration continue, les trois jobs (`verify`, `database-tests`, `e2e-tests`) sont dans
`.github/workflows/ci.yml` ; `tests/security/ci-workflow.test.ts` vérifie qu'ils restent actifs.

## 2. Matrice

Chaque exigence de la partie 16 du cahier nomme au moins un fichier de test, et chaque fichier cité existe : c'est contrôlé à
chaque exécution par `tests/security/non-regression-matrix.test.ts`.

## 3. Couverture

Mesurée le 05/12/2026 avec `npm run test:coverage` (tests unitaires et de composants seulement ; les parcours et la base ne
sont pas comptés) :

| Mesure | Part exécutée |
| --- | --- |
| Lignes | 78,72 % (6 415 sur 8 149) |
| Instructions | 76,65 % (7 203 sur 9 397) |
| Fonctions | 74,56 % (1 630 sur 2 186) |
| Branches | 72,70 % (4 990 sur 6 863) |

Parties les moins couvertes (lignes) : `src/app` (11 %, couvert par les parcours), `lib/platform` (53 %), `features/admin`
(54 %), `features/restaurants` (73 %), `lib/supabase` (75 %), `features/offline` (78 %), `features/menus` et `i18n` (84 %),
`features/dashboard` (6 lignes, non couvertes). La plupart des autres parties sont entre 88 % et 100 %. Aucun seuil bloquant
n'est fixé.

## 4. Défauts trouvés et corrigés

| Défaut | Effet pour l'utilisateur | Correction | Test de régression |
| --- | --- | --- | --- |
| « Actualiser ma position » rendait la position gardée cinq minutes | La personne qui s'est déplacée voyait les restaurants de son ancien lieu | Une actualisation demande une position neuve | `geolocation-ui.test.tsx` |
| Les commandes redevenaient actives avant l'écran à jour | Un second appui ne faisait rien | Elles restent en attente jusqu'au nouvel écran (`src/lib/utils/use-server-refresh.ts`) | `refresh-pending.test.tsx`, `slow-network.spec.ts` |
| Changer de langue perdait les paramètres de l'adresse | La page de retour d'un paiement devenait introuvable | Les paramètres sont conservés | `LanguageSwitcher.test.tsx` |
| Des boutons étaient actifs avant le chargement du programme | Sur réseau lent, un appui ne faisait rien | Boutons inactifs jusqu'au chargement | `buttons.spec.ts` (programme coupé) |

## 5. Reproductibilité et stabilité

**Reconstruction depuis zéro** (05/12/2026) : `npm run db:reset` applique toutes les migrations et les données de départ sans
erreur. `npm run check` est vert en une seule exécution, la dernière du jour, après toutes les corrections : 4 663 tests
(279 fichiers), 13 sur le paquet construit, 152 d'intégration, 3 087 pgTAP (41 fichiers).

**Parcours** : quatre exécutions complètes le 05/12/2026 (692 parcours, un à la fois, base non vidée entre deux).

| Exécution | Réussis | Ignorés | Échecs | Durée |
| --- | --- | --- | --- | --- |
| 1 | 687 | 4 | 1 (Lighthouse, fiche d'un restaurant) | 37,6 min |
| 2 | 688 | 4 | 0 | 36,7 min |
| 3 | 688 | 4 | 0 | 30,8 min |
| 4 | 688 | 4 | 0 | 30,2 min |

Les exécutions 2, 3 et 4 sont les **trois vertes consécutives**. Les 4 parcours ignorés le sont volontairement sur ordinateur
(menu du téléphone au clavier, trois captures de référence en arabe).

**Instabilités constatées et traitées**

- **Lighthouse et mémoire du poste.** À la première exécution, la fiche d'un restaurant a obtenu 83 sur 100 (seuil : 85). Le
  poste manquait de mémoire : la vitesse mesurée par Lighthouse (`environment.benchmarkIndex` dans ses rapports) variait de
  504 à 2 507 au cours d'une même exécution. Après fermeture d'applications gourmandes, la même page a obtenu 97, 95 puis 97.
  **Aucun seuil n'a été modifié.** Si ce contrôle échoue sur un poste, lire d'abord cette valeur : au calme, ce poste mesure
  environ 2 400 à 2 700 ; des valeurs très inférieures signalent un poste saturé.
- **Recherche sans rayon.** Jouée en même temps sur deux appareils, elle comptait les restaurants de l'autre : elle est
  désormais jouée seule, téléphone puis ordinateur.
- **Deux tests en parallèle** (intégration continue). Après les trois exécutions, les nouveaux parcours ont été joués avec
  deux processus : le test de connexion lente créait deux restaurants du même nom. Corrigé (nom propre à chaque processus),
  puis rejoué avec deux processus : test corrigé trois fois (18 réussis), autres nouveaux parcours une fois (77 réussis,
  1 ignoré). Les trois exécutions complètes n'ont pas été rejouées après cette correction d'un nom de donnée d'essai.
- En intégration continue, un parcours réussi seulement à la reprise fait échouer l'exécution (`failOnFlakyTests`).

## 6. Écarts et limites

- **Charge** : le prompt demandait k6 contre la préproduction. Le propriétaire a choisi le 05/12/2026 de la jouer sur son
  poste, sans rien installer (préproduction en veille et en retard). Ces mesures ne disent pas la capacité du site en ligne.
- **Parcours « aucun bouton mort »** : il couvre les écrans publics, la connexion et l'espace restaurateur ; les écrans
  d'administration sont couverts par leurs propres parcours (`admin*.spec.ts`).
- **Non couvert par l'automatisation** : un vrai téléphone (installation, mode avion), le prestataire de paiement réel (le
  prestataire simulé le remplace), la réception réelle des e-mails, la relecture de l'arabe par une personne.
- **Positions simulées** : accord, refus et délai dépassé sont simulés par le navigateur, pas par un récepteur réel.
