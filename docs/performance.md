# Performance (prompt 26)

Priorité du projet : les zones à faible couverture. Ce document donne les mesures **avant et après**, les budgets contrôlés par
l'intégration continue, les décisions prises et les pistes écartées.

## 1. Méthode

- **Application** : build de production (`npm run build`), serveur `next start`, base Supabase locale.
- **Visite à froid** : navigateur neuf, écran de Pixel 7, service worker bloqué ; octets **transférés** (compressés) relevés par
  le protocole de débogage de Chromium, 1 Ko = 1 024 octets.
- **Réseaux simulés**, processeur ralenti quatre fois : « slow 4G » (150 ms, 1,6 Mbit/s, celui de Lighthouse mobile), qui porte les
  budgets ; « 3G lente » (400 ms, 400 kbit/s), relevée pour information.
- **Jeu de données** : dix restaurants publiés avec leurs photos (une page entière de résultats), dont une fiche avec six plats.
- **Reproduire** : `npm run build` puis `npx playwright test --project=perf --no-deps`. Les mesures sont écrites dans
  `test-results/perf/report.json`.

Les temps dépendent de la machine : ils se comparent entre eux, pas avec un téléphone réel. Les poids, eux, sont stables.

## 2. Résultats avant et après

Mesures du 05/12/2026.

| Page | Téléchargements | JavaScript (Ko) | Total hors images (Ko) | HTML (Ko) |
| --- | --- | --- | --- | --- |
| Accueil | 26 → **20** | 191 → **180** | 228 → **199** | 10,7 |
| Recherche | 26 → **20** | 191 → **184** | 230 → **205** | 10,7 |
| Fiche d'un restaurant | 28 → **21** | 195 → **177** | 236 → **200** | 15,6 |
| Menus | 26 → **18** | 195 → **177** | 234 → **196** | 11,4 |
| Connexion | 36 → **18** | 219 → **178** | 275 → **196** | 10,8 |
| Inscription | 33 → **18** | 214 → **179** | 268 → **198** | 12,1 |

Feuille de style : 7,6 Ko (une seule, commune). Images : 32 Ko à l'accueil (grand logo), 17 à 21 Ko ailleurs.

| Page (après) | LCP slow 4G | CLS | Réponse à un geste (INP) | LCP 3G lente | Chargement complet 3G lente |
| --- | --- | --- | --- | --- | --- |
| Accueil | 1,3 s | 0 | 72 ms | 2,4 s | 6,2 s |
| Recherche | 1,0 s | 0,016 | 64 ms | 2,4 s | 6,0 s |
| Fiche d'un restaurant | 1,3 s | 0,014 | — | 2,4 s | 6,0 s |
| Menus | 1,2 s | 0,015 | — | 2,2 s | 5,8 s |
| Connexion | 1,2 s | 0 | 80 ms | 2,3 s | 5,8 s |
| Inscription | 1,1 s | 0 | — | 2,5 s | 6,0 s |

Réponse de recherche (dix résultats avec vignettes) : **6,6 Ko** avant compression, plafond de 12 Kio.

Le gain porte surtout sur les **données consommées** (25 à 80 Ko de moins par page affichée) ; l'affichage principal ne change
pas, car il dépend du HTML et de la feuille de style, déjà légers.

## 3. Ce qui a été réduit

### 3.1. Plus aucun téléchargement à l'avance des liens

Next.js téléchargeait en arrière-plan les pages visées par chaque lien visible (accueil, recherche, connexion, inscription, mot de
passe oublié) : 19 à 38 Ko de données et jusqu'à 18 requêtes de plus par page, souvent pour rien.

- Tous les liens passent par `src/components/ui/AppLink.tsx` (exporté comme `Link` par `@/i18n/navigation`), qui ne précharge rien.
- En contrepartie, la page suivante arrive après l'appui. Une **barre or en haut de l'écran** (`LinkPending`) répond
  immédiatement, même sur un réseau très lent.
- Contrôles : `tests/performance/pages.spec.ts` (aucune page demandée à l'arrivée), `tests/e2e/home.spec.ts` (la barre pendant une
  page retenue), `src/components/ui/__tests__/AppLink.test.tsx`.

### 3.2. Historique des paiements du restaurateur

La requête ne filtrait que par la règle d'accès : la base examinait **tous les paiements de la plateforme**, ligne par ligne. Avec
200 000 paiements : 4,5 secondes, et au-delà du délai maximal (8 secondes) vers 400 000, donc une page en erreur. Elle est
désormais limitée aux restaurants de la personne : **1,5 milliseconde**.

### 3.3. Règles d'accès : la permission avant la propriété

Migration `20261205090000_rls_permission_first.sql`, dix politiques de lecture. La vérification de propriété est appelée à chaque
ligne ; la permission, une fois par requête. Écrite en premier, la permission dispense l'administration de l'appel par ligne.
Le résultat est identique (`a ou b` = `b ou a`) : tous les tests d'accès existants passent sans changement.

## 4. Budgets

Définis dans `tests/performance/budgets.ts`, contrôlés par `pages.spec.ts` dans la tâche « Tests de parcours » de l'intégration
continue : **tout dépassement la fait échouer**.

| Budget (visite à froid) | Plafond | Mesuré |
| --- | --- | --- |
| JavaScript | 190 Ko | 177 à 184 |
| Feuille de style | 10 Ko | 7,6 |
| Document HTML | 18 Ko | 10,7 à 15,6 |
| Total hors images | 215 Ko | 196 à 205 |
| Images | 40 Ko | 17 à 32 |
| Téléchargements | 24 | 18 à 21 |
| Pages téléchargées à l'avance | 0 | 0 |
| Réponse de recherche | 12 Kio | 6,6 Ko |
| LCP (slow 4G) | 2,5 s | 1,0 à 1,3 s |
| CLS | 0,1 | 0 à 0,016 |
| INP | 200 ms | 64 à 80 ms |

Les images de l'essai sont très petites : en réel, leur poids dépend des photos des restaurateurs (section 6).

Relever un plafond demande une justification écrite ici.

## 5. JavaScript : pourquoi pas moins de 100 Ko

L'objectif de départ (100 Ko compressés) **n'est pas atteignable avec la pile imposée**. Composition du JavaScript de l'accueil
(`npx next analyze --output`) :

| Part | Ko compressés (environ) |
| --- | --- |
| React (`react-dom`) | 64 |
| Next.js, composants côté navigateur | 61 |
| Next.js, code partagé et lecture du rendu serveur | 28 |
| Traductions (`next-intl`, `use-intl`, analyse des messages) | 18 |
| Code de l'application (pictogrammes, en-tête, langue…) | le reste |

Le socle React et Next.js pèse à lui seul plus de 150 Ko. Le budget est donc fixé près de la mesure (190 Ko) pour empêcher toute
dérive. Les polyfills des vieux navigateurs (39 Ko) ne sont pas téléchargés par les navigateurs actuels. Après la première visite,
le service worker garde ce JavaScript sur l'appareil.

**Écarté : la précompilation des messages** (`experimental.messages.precompile` de next-intl). Gain de 9 à 11 Ko, mais option
expérimentale, et les messages compilés changent de forme : le repli sur le français d'une traduction manquante
(`src/i18n/messages.ts`) cesserait de fonctionner sans erreur visible.

## 6. Images, polices et marque

- **Photos** : réduites et converties en WebP **dans le navigateur avant l'envoi** : 1 200 px au plus (visé : moins de 200 Kio,
  limite du serveur : 1 Mio), vignette de 400 px (limite : 256 Kio). Le serveur revérifie tout.
- **Chargement** : seule la photo principale d'une fiche est prioritaire (priorité haute, section 12.3) ; les autres sont différées ; chaque image a sa place
  réservée (CLS mesuré presque nul).
- **AVIF écarté** : les navigateurs ne savent généralement pas le produire à l'envoi ; le serveur devrait réencoder chaque photo.
- **Logo** : chaque variante pèse moins de 15 Ko (`src/components/brand/__tests__/logo-assets.test.ts`) ; proportions vérifiées à
  l'écran (`tests/e2e/home.spec.ts`).
- **Polices** : pile système uniquement, aucun fichier de police (`src/components/ui/__tests__/design-tokens.test.ts`).
- **360 px** : absence de débordement des pages publiques vérifiée (`tests/e2e/public-pages.spec.ts`).

## 7. Réseau et cache

| Réponse | `Cache-Control` |
| --- | --- |
| Fichiers de l'application (`/_next/static`) | `public, max-age=31536000, immutable` |
| Pages publiques (ISR) | `s-maxage=…` (réseau de diffusion), sans cookie |
| Recherche | `public, s-maxage=30, stale-while-revalidate=60` |
| Géographie | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` |
| Tableau de bord, administration, redirections de connexion | `private, no-store` |
| Webhooks, tâche planifiée, erreurs d'API | `no-store` |

Contrôle : `tests/performance/cache.spec.ts` (visiteur et personne connectée).

**Préconnexion** : aucune. HTML, styles et scripts viennent d'une seule origine ; la photo principale d'une fiche, hébergée par
Supabase, est déjà préchargée dès l'en-tête de la page.

## 8. Base de données

`node scripts/perf/explain-critical.mjs` (base **locale** seulement, données annulées à la fin) joue les requêtes critiques avec les
droits réels. Résultats avec 100 000 restaurants, 200 000 paiements et 200 000 lignes de journal :

| Requête | Avant | Après |
| --- | --- | --- |
| Fiche publique (restaurant, photos, menus) | < 2 ms | inchangé |
| Historique des paiements d'un restaurateur | 4 500 ms | **1,5 ms** |
| Administration : comptage des paiements | 4 500 ms | **36 ms** |
| Administration : comptage des abonnements | 1 900 ms | **17 ms** |
| Administration : premières pages des listes | 1 à 19 ms | 1 à 5 ms |
| Statistiques (gardées une minute) | 250 à 300 ms | inchangé |
| Plan de site (page mise en cache) | 420 ms | inchangé |

- **Index** : toutes les clés étrangères des schémas `public` et `private` sont indexées ; aucun index manquant sur ces requêtes.
- **Pagination** : toutes les listes de l'administration, la recherche, les notifications et les paiements sont bornés. Les
  restaurants d'un restaurateur et leurs abonnements ne sont bornés que par la limite de l'API (1 000 lignes) : à paginer si un
  compte dépassait quelques dizaines de restaurants.
- **Connexions** : [scalability.md](scalability.md), section 5 (API HTTP ; mode « transaction » si une connexion directe
  devenait nécessaire).
- La recherche de proximité sur un million de restaurants : [scalability.md](scalability.md), section 14.

## 9. Rendu

Seule la tâche planifiée force un rendu à chaque appel (`force-dynamic`). Aucune page publique n'est dynamique
(`tests/performance/rendering.test.ts`, `tests/security/build-output.test.ts`).

## 10. Connexion lente

- Retour immédiat à l'appui sur un lien (barre or) et sur un bouton d'envoi (indicateur dans le bouton, double appui bloqué).
- Recherche : espaces réservés (squelettes) et indicateur pendant le chargement.
- Coupure pendant un envoi : message clair, saisie conservée, nouvel essai possible.
- Hors connexion : page dédiée et pages déjà vues gardées ([runbooks/pwa.md](runbooks/pwa.md)).
- **Écarté : des écrans d'attente par route** (`loading.tsx`) dans les espaces privés. La réponse commencerait avant la
  vérification des droits : un refus ne serait plus une vraie redirection ni un vrai « introuvable » (statut HTTP 200).

## 11. Dépendances

Audit du 05/12/2026 : chaque paquet d'exécution est utilisé et justifié ([dependencies.md](dependencies.md)) ; aucun à
supprimer. Seuls React, Next.js et le moteur de traduction partent vers le navigateur des pages publiques : `supabase-js`, `zod`,
`nodemailer`, `sharp` et la limitation de débit restent sur le serveur.

## 12. Lighthouse

**Lighthouse CI** (`@lhci/cli` 0.16.1, `lighthouse` 13.6.0), installé avec votre accord le 05/12/2026
([dependencies.md](dependencies.md)). Cinq pages clés, trois passages chacune, valeur médiane ; téléphone, réseau et processeur
ralentis **simulés** par Lighthouse. Il rejoint le navigateur de test des parcours, sur ce poste comme en intégration continue.
**Aucun rapport n'est publié et aucune erreur n'est envoyée.**

Reproduire : `npm run build` puis `npx playwright test --project=lighthouse --no-deps` ; résumé dans
`test-results/lighthouse/summary.json`. Sur « 3G lente », sans seuil : même commande avec la variable
`LIGHTHOUSE_NETWORK=3g`.

### 12.1. Seuils

Définis dans `tests/performance/lighthouserc.js` ; un seuil manqué fait échouer l'intégration continue.

| Mesure | Seuil |
| --- | --- |
| Rapidité | 85 sur 100 au moins (mesuré : 91 à 100 ; marge pour les écarts entre machines) |
| Accessibilité, bonnes pratiques | 95 au moins |
| Référencement | 90 au moins, sauf connexion et inscription (volontairement absentes des moteurs : 66) |
| LCP | 3,5 s au plus |
| CLS | 0,1 au plus |
| Temps de blocage (TBT) | 600 ms au plus |

### 12.2. Mesures du 05/12/2026

Nouveau site, sur ce poste (données d'essai), réseau « slow 4G » :

| Page | Rapidité | Accessibilité | Bonnes pratiques | Référencement | LCP | TBT |
| --- | --- | --- | --- | --- | --- | --- |
| Accueil | 96 | 100 | 100 | 100 | 0,8 s | 243 ms |
| Recherche | 99 | 100 | 100 | 100 | 0,8 s | 97 ms |
| Fiche d'un restaurant | 93 | 100 | 100 | 100 | 2,1 s | 299 ms |
| Connexion | 99 | 100 | 100 | 66 | 0,8 s | 97 ms |
| Inscription | 98 | 100 | 100 | 66 | 0,8 s | 154 ms |

Nouveau site, sur ce poste, réseau « 3G lente » (pour information) :

| Page | Rapidité | LCP |
| --- | --- | --- |
| Accueil, recherche, connexion, inscription | 96 à 97 | 2,0 s |
| Fiche d'un restaurant | 70 | 6,3 s |

**Avant** (site en ligne, version précédant la phase 26, `https://www.voiresto.com`, « slow 4G ») : rapidité 99 à 100,
accessibilité et bonnes pratiques 100, référencement 100 (66 sur connexion et inscription), LCP 1,1 s, TBT 36 à 95 ms. La fiche
d'un restaurant n'y a pas été mesurée.

À lire avec prudence :

- **Les deux séries ne se comparent pas** : le site en ligne est servi par le réseau de diffusion de Vercel, le nouveau site par ce
  poste, chargé, qui allonge le temps de blocage. La comparaison honnête se fera sur le site en ligne après la mise en ligne.
- Les notes étaient **déjà très hautes avant la phase** : son gain porte sur les données consommées (section 2), que ces notes
  reflètent peu.
- **La fiche d'un restaurant reste la page la plus lente** sur « 3G lente ». La simulation de Lighthouse suppose que la photo
  partage le réseau avec les scripts (6,3 s) ; la mesure avec un réseau réellement ralenti donnait 2,4 s (section 2). Les photos
  d'essai sont minuscules : une photo réelle de 200 Kio ajouterait jusqu'à environ 4 secondes à ce débit.

### 12.3. Ce que Lighthouse a fait corriger

La photo principale d'une fiche était préchargée **sans la priorité haute** (`priority` de `next/image` ne la demande pas) :
`AppImage` ajoute désormais `fetchpriority="high"`, pour elle seule. La recommandation de Lighthouse est satisfaite. Sur « slow 4G »,
l'affichage principal simulé de la fiche est passé de 2,5 à 2,1 s (une série de trois passages de chaque côté) ; sur « 3G
lente », la valeur simulée n'a pas changé.

**Non retenu :** des logos plus petits (environ 5 Ko « en trop » chacun sur un écran moyen) : leur taille sert les écrans à haute
densité.

## 13. Essais de charge (prompt 27)

**Écart au prompt, décidé par le propriétaire le 05/12/2026.** Le prompt demandait k6 contre la préproduction. La préproduction
est en veille et en retard de plusieurs migrations ; les essais sont donc joués **sur le poste**, sans rien installer
(`fetch` de Node, pilotés par Playwright). Ils ne mesurent ni Vercel ni la base hébergée : ils détectent les erreurs sous
charge, les dégradations et les défauts de traitement simultané.

**Reproduire** : `npm run build` puis `npm run test:load` (garde-fou d'environnement compris). Réglages facultatifs :
`LOAD_USERS` (10) et `LOAD_SECONDS` (20). Résultats dans `test-results/load/report.json`. La cible est toujours ce poste
(adresse contrôlée). Les essais ne font pas partie de la suite ordinaire : des seuils de temps sur une machine partagée
échoueraient au hasard.

**Scénarios** : recherche « autour de moi » (positions tirées au hasard parmi 20 restaurants publiés), page publique d'un
restaurant, et 40 paiements dont chaque notification signée est livrée trois fois, en désordre et en même temps. Chaque
requête porte une adresse de visiteur différente.

**Seuils** (`tests/performance/load-thresholds.ts`, 10 visiteurs simultanés) :

| Scénario | Temps de réponse (95e centile) | Erreurs tolérées |
| --- | --- | --- |
| Recherche | 2 000 ms | 1 % |
| Page d'un restaurant | 1 000 ms | 1 % |
| Notifications de paiement | 3 000 ms | aucune |

**Résultats du 05/12/2026** (portable à 4 cœurs, 8 Go ; serveur, base et générateur de charge sur la même machine, environ 1 Go
de mémoire libre) :

| Scénario | Visiteurs | Requêtes par seconde | Médiane | 95e centile | 99e centile | Erreurs |
| --- | --- | --- | --- | --- | --- | --- |
| Recherche | 10 | 112 | 73 ms | 158 ms | 346 ms | 0 |
| Recherche | 50 | 131 | 331 ms | 708 ms | 1 023 ms | 0 |
| Recherche | 100 | 98 | 887 ms | 1 655 ms | 3 160 ms | 0 |
| Page d'un restaurant | 10 | 340 | 24 ms | 44 ms | 65 ms | 0 |
| Page d'un restaurant | 50 | 222 | 167 ms | 285 ms | 2 928 ms | 0 |
| Page d'un restaurant | 100 | 383 | 227 ms | 370 ms | 1 638 ms | 0 |
| Notifications (120) | 10 | 115 | 73 ms | 247 ms | 268 ms | 0 |
| Notifications (120) | 50 | 66 | 584 ms | 1 445 ms | 1 450 ms | 0 |
| Notifications (120) | 100 | 58 | 1 730 ms | 2 054 ms | 2 055 ms | 0 |

Dans chaque essai de paiement : **40 confirmations, 80 doublons reconnus**, un seul mois accordé à chaque restaurant.
Lecture et limites : [scalability.md](scalability.md), section 15.
