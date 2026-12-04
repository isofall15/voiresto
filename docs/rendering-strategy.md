# Stratégie de rendu

- **Statut :** proposition de la phase 1, à valider. Les mécanismes exacts de Next.js (noms des options, invalidation du cache) seront confirmés dans la documentation de la version installée en phase 2.
- **Date :** 19 novembre 2026.
- **Sources :** cahier des charges, partie 12 (rendu hybride) et partie 11 (performances) ; CLAUDE.md, section 4.
- **Documents liés :** [architecture.md](architecture.md) (ADR-001), [security.md](security.md) (section 12), [scalability.md](scalability.md).

## 1. Principes

1. **Le rendu est choisi page par page**, jamais globalement. La déclaration `export const dynamic = 'force-dynamic'` n'est placée que dans les routes privées ou réellement dynamiques (CLAUDE.md, section 4) : jamais dans le gabarit racine, ni dans le gabarit de langue, ni dans une page publique.
2. **Les pages publiques sont servies par le cache** autant que possible (SSG ou ISR) : elles sont plus rapides sur réseau lent, moins coûteuses et mieux référencées.
3. **Les espaces authentifiés sont dynamiques** et ne sont jamais mis en cache partagé.
4. **Une page publique ne lit jamais l'identité du visiteur** (cookies, en-têtes, session) : cela la rendrait dynamique et risquerait de mettre en cache des données personnelles. L'en-tête public ne montre donc qu'un lien « Espace professionnel », sans état de connexion ; l'état de connexion est résolu dans l'espace privé.
5. **Les réponses publiques ne posent aucun cookie**, car un cookie empêche la mise en cache par le réseau de diffusion.
6. **Peu de JavaScript** : les Server Components sont la norme ; les îlots interactifs (géolocalisation, sélecteurs, formulaires) sont minuscules et chargés au besoin.

Définitions utilisées :

| Mode | Principe | Quand l'employer |
| --- | --- | --- |
| SSG (statique) | Page produite au déploiement, servie par le cache | Contenu identique pour tous et qui change rarement |
| ISR | Page produite à la première demande ou au déploiement, puis régénérée en arrière-plan à intervalle ou à la demande | Contenu public qui change, en grand nombre |
| SSR (dynamique à chaque requête) | Page produite à chaque requête | Contenu dépendant de paramètres variés, d'un utilisateur ou d'une donnée toujours fraîche |
| Dynamique privée | SSR avec `force-dynamic` et `Cache-Control: private, no-store` | Espaces authentifiés |

### Arbre de décision

```mermaid
flowchart TD
  Q1{"La page dépend-elle de l'utilisateur connecté ?"} -- Oui --> D1["Dynamique privée : force-dynamic, pas de cache, noindex"]
  Q1 -- Non --> Q2{"Le contenu est-il identique pour tous les visiteurs ?"}
  Q2 -- Non, paramètres de requête variés --> D2["SSR, avec cache de la donnée sous-jacente"]
  Q2 -- Oui --> Q3{"Le contenu change-t-il après le déploiement ?"}
  Q3 -- Non --> D3["SSG"]
  Q3 -- Oui --> D4["ISR avec invalidation à la demande"]
```

## 2. Pages et modes de rendu

Les chemins sont donnés sans préfixe de langue ; tous sont précédés de `/[locale]` (`fr`, `en`, `es`, `pt`, `ar`). Les segments de chemin sont identiques dans toutes les langues (proposition, question ouverte 27 de [architecture.md](architecture.md)).

### 2.1. Pages publiques

| Page | Mode | Régénération | Indexation | Justification |
| --- | --- | --- | --- | --- |
| Accueil (`/`) | SSG, un pré-rendu par langue (phase 17) | Au déploiement | Oui (phase 24) | Contenu identique pour tous : logo, présentation en trois phrases, barre de recherche (formulaire HTML GET), lien vers la recherche complète, accès professionnel. La liste des restaurants proches est un **îlot client** (`NearbyRestaurants`) : le bouton « Autour de moi » (seul déclencheur de la demande de position) puis l'API publique `/api/search`, sans empêcher la mise en cache de la page |
| Recherche (`/search`) | **SSG** (un pré-rendu par langue, réalisé en phase 16) : la page ne lit ni la base ni les cookies ; la position, la liste des pays et les résultats (position, nom, zone) sont demandés par le navigateur aux API publiques en lecture `/api/search` et `/api/geography/*` | Aucune (la donnée sous-jacente est mise en cache) | Oui (phase 24 : le prompt prévaut sur le `noindex` prévu à la conception). Les variantes avec paramètres ont la même adresse canonique `/search` | Les résultats dépendent des paramètres de l'URL. Les placer dans le HTML évite un aller-retour réseau supplémentaire sur connexion lente. Les résultats, chargés par le navigateur, ne sont pas dans le HTML indexé |
| Restaurant (`/restaurants/[slug]`) | **ISR** (phase 17) | `revalidate = 600` (dix minutes) et **invalidation à la demande** par l'étiquette `restaurant:<identifiant d'URL>` à chaque modification du restaurant, de ses photos, de ses menus ou de son statut (`expire: 0` : plus aucun contenu périmé servi). Une page ne vit jamais plus de six heures dans le cache (`expireTime`) | Oui, données structurées et hreflang (phase 24) | Des millions de pages potentielles : on ne les pré-génère pas. `generateStaticParams` renvoie une liste **vide** (aucun compteur de consultations n'existe encore pour désigner les plus consultés, prompt 21) : chaque page est produite à la première visite puis servie par le cache. Un restaurant inexistant, suspendu, expiré ou archivé renvoie **404** (la même réponse dans tous les cas). L'état « ouvert maintenant » est un îlot client |
| Menus d'un restaurant (`/restaurants/[slug]/menus`) | ISR, même régime que la page du restaurant (phase 17) | Identique (même étiquette : une modification de menu régénère les deux pages) | Oui | Les quatre services avec leurs horaires et **tous** les plats (la page du restaurant n'en montre que quatre par service). L'état « ouvert maintenant » n'est jamais calculé dans le HTML mis en cache : il l'est par un petit îlot client à partir des horaires et du fuseau du restaurant |
| Page hors connexion (`/offline`) | SSG | Au déploiement | Non | Pré-mise en cache par le service worker (ADR-010) |
| Pages légales ou de contact (si décidées) | SSG | Au déploiement | Oui | Contenu stable |
| Pages introuvable et erreur | Statique | Au déploiement | Non | Messages génériques, sans détail technique |

Une page de restaurant devenue inéligible peut rester visible jusqu'à la fin de l'intervalle de régénération (dix minutes) ; c'est un compromis assumé. Le retrait effectif des résultats de recherche, lui, est immédiat, car l'éligibilité y est contrôlée à chaque requête ([architecture.md](architecture.md), ADR-003).

### 2.1 bis. Réalisation des pages publiques (phase 17)

Constats et décisions pris en écrivant les pages (vérifiés sur le serveur de production, tests `tests/e2e/public-pages.spec.ts`) :

1. **Le gabarit de langue ne ferme plus ses paramètres.** Il déclarait `dynamicParams = false` : pour Next.js 16, un seul segment qui ferme ses paramètres ferme **toute la route** (`prerender-manifest.json` : `fallback: false`), donc tout identifiant de restaurant non généré répondait 404. La langue reste validée par `requireLocale` dans chaque gabarit et chaque page, et **chaque page statique qui ne dépend que de la langue ferme elle-même ses paramètres** (`export const dynamicParams = false` : accueil, recherche, connexion, inscription, mot de passe oublié, design system). Seules les fiches (et leurs menus) restent ouvertes. Pour que des adresses inventées (« /zz/restaurants/x ») ne remplissent pas le cache, une **réécriture de `next.config.ts`** envoie tout premier segment inconnu vers la page « introuvable » dynamique (section 4, règle 10).
2. **Un seul cache, une seule étiquette.** La lecture publique d'un restaurant (`unstable_cache`, dix minutes) et les pages ISR qui la lisent portent la même étiquette `restaurant:<identifiant d'URL>` (la lecture porte aussi l'étiquette `geography` : un import de géographie régénère les noms de zones). `revalidateRestaurantPages` (`src/lib/cache/restaurant-pages.ts`) l'invalide ; la page et la page des menus sont régénérées à la visite suivante.
3. **Images : adresses signées pour 24 heures** (les seaux sont privés). Une page ISR peut être servie après son intervalle (« périmée pendant la régénération ») : `expireTime` (six heures, `next.config.ts`) borne cette durée, et les adresses valent bien plus (24 heures) : aucune image n'est servie expirée. Les adresses sont signées **dans** la lecture mise en cache : la page n'appelle jamais le stockage pendant son rendu.
4. **Pages sans cookie, sans en-tête, sans paramètre de requête** (règles 1 à 4 de la section 1) : `/search` lit `?q=` **dans le navigateur** (`useSearchParam`) pour rester statique.
5. **Métadonnées** : posées au prompt 17 (titre et description), complétées au prompt 24 (section 2.6).
6. **Vérifications automatiques** : en-têtes de cache de chaque page publique (`s-maxage`, `x-nextjs-cache: HIT`, aucun cookie, jamais `private` ni `no-store`), sortie du build (la fiche et les menus sont des routes ISR `●` : `tests/security/build-output.test.ts`), sources (aucun `force-dynamic`, cookie, en-tête ni client de service dans les pages publiques : `tests/security/public-pages.test.ts`).
7. **Langues désactivées par l'administration (phase 22).** Le gabarit lit ce réglage (`platform_public_settings`) à travers un cache **sans durée**, étiqueté `platform-settings` : une durée aurait fait régénérer périodiquement toutes les pages, accueil et recherche compris. Ces pages restent statiques ; elles ne sont refaites que lorsque l'administration change les langues (invalidation à la demande). Vérifié par `tests/security/build-output.test.ts`.


### 2.2. Pages d'authentification

| Page | Mode | Indexation | Justification |
| --- | --- | --- | --- |
| Connexion, inscription | Statique (aucun cookie lu ; le proxy redirige un visiteur déjà connecté) | Non | Faible trafic ; pages très légères. Réalisé en phase 11 |
| Vérification du code, réinitialisation du mot de passe (`reset-password`) | Dynamique (lecture des cookies signés de la demande en cours) | Non | Réponse jamais mise en cache. Formulaires par actions serveur, pages très légères |
| Mot de passe oublié (`forgot-password`) | Statique (aucun cookie lu : le défi éventuel est décidé par le serveur à l’envoi, jamais au chargement) | Non | Faible trafic ; CSP propre à la page (défi Turnstile, chargé de façon différée) |

### 2.3. Espaces privés

| Page | Mode | Indexation | Justification |
| --- | --- | --- | --- |
| Espace restaurateur (`/dashboard/**`) | Dynamique privée, `force-dynamic` explicite | Non | Données propres à l'utilisateur ; garde serveur sur chaque page ([security.md](security.md), section 3) |
| Espace administrateur (`/admin/**`) | Dynamique privée, `force-dynamic` explicite | Non | Idem ; second facteur recommandé |

### 2.3 bis. Page de démonstration du design system

| Page | Mode | Indexation | Justification |
| --- | --- | --- | --- |
| `/[locale]/design-system` | Générée au build comme les autres pages de langue, mais elle appelle `notFound()` dès que `NODE_ENV` vaut `production` : en production, l'adresse renvoie 404 (page « introuvable » de la langue). Elle ne répond 200 qu'avec `npm run dev`. Gardée à deux endroits (layout et page) | Non (`noindex`, absente du plan de site) | Outil de développement : palette, typographie, composants et logo. Aucun contenu n'en fuit en production (test Playwright sur le serveur de production) |

### 2.4. Fichiers spéciaux

| Fichier | Mode | Détail |
| --- | --- | --- |
| `sitemap.ts` | ISR, régénéré au plus tôt toutes les heures (phase 24) | Fichiers « /sitemap/0.xml », « /sitemap/1.xml »… (500 restaurants par fichier, très en dessous des 50 000 adresses du protocole), uniquement les restaurants éligibles, avec les versions par langue et la date de dernière modification. Pas d'index « /sitemap.xml » : `robots.txt` cite chaque fichier |
| `robots.ts` | ISR, une heure (phase 24 : la liste des fichiers du plan de site dépend du nombre de restaurants) | Interdit `/api`, les espaces privés, l'authentification et la page de démonstration dans les cinq langues ; cite les fichiers du plan de site |
| `restaurants/[slug]/share-image` | ISR à la demande, dix minutes, étiquette du restaurant (phase 24) | Image d'aperçu des partages : photo principale recadrée en JPEG 1200 × 630 px, 300 Ko au plus ; renvoi vers l'image par défaut sans photo ; 404 pour un restaurant inéligible |
| `manifest.ts` | Statique | Nom, icônes, couleurs issues des jetons du design system, `display` autonome |

### 2.5. Routes d'API

Les mutations passent par des actions serveur ; `src/app/api` ne contient que :

| Route | Mode | Cache | Détail |
| --- | --- | --- | --- |
| `GET /api/restaurants/nearby` | Dynamique, lecture publique | `public`, courte durée partagée avec revalidation en arrière-plan (valeurs à calibrer en phase 8) | Paramètres validés, coordonnées arrondies, dix résultats au plus, champs minimaux |
| `GET /api/search` | Dynamique, lecture publique | `public, s-maxage=30, stale-while-revalidate=60` (jamais pour la localisation approximative : `private, no-store`) | Proximité, nom et zone : dix résultats au plus, curseur signé, cinquante au plus en profondeur (phase 16 ; remplace `/api/restaurants/nearby` et `/api/restaurants/search` de la conception) |
| `GET /api/geography/countries` | Dynamique, lecture publique | Une heure, puis périmée un jour pendant la relecture | Pays ouverts (page de recherche statique, phase 16) |
| `GET /api/geography/levels` et `GET /api/geography/children` (niveaux d'un pays, enfants d'une unité ; phase 13) | Dynamique, lecture publique | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` ; cache de données d'un jour, invalidé par l'étiquette `geography` lors d'un import | Réponses minimales : identifiant, nom, niveau ; 120 lectures par minute et par adresse IP |
| `POST /api/webhooks/[prestataire]` | Dynamique | Aucun | Corps brut lu pour la vérification de signature ; réponse rapide |
| `GET /api/cron/[tâche]` | Dynamique | Aucun | Secret vérifié ; tâche idempotente |

### 2.6. Référencement (phase 24)

Code : `src/features/seo`. Décisions et constats (vérifiés sur le serveur de production, `tests/e2e/seo.spec.ts`) :

1. **Métadonnées par page publique et par langue** : titre et description traduits, adresse canonique, `hreflang` pour les langues proposées au public et `x-default` (le français), aperçu de partage (Open Graph) et carte Twitter. Les chemins sont identiques dans toutes les langues, seule la langue les précède (question 27 d'[architecture.md](architecture.md)). Une langue désactivée par l'administration n'a ni lien ni entrée au plan de site.
2. **Adresses absolues** construites à partir de `NEXT_PUBLIC_SITE_URL`, jamais à partir d'un en-tête de requête. En production : « https://www.voiresto.com ».
3. **Espaces privés et authentification** : `noindex, nofollow` posé par leurs trois gabarits ; interdits aussi dans `robots.txt` (qui ne protège rien : l'accès reste contrôlé par le serveur).
4. **Données structurées** (`Restaurant`) : nom, description, adresse, position, téléphone, horaires des services (tous les jours, comme « ouvert maintenant »), image et menus ; une information absente est omise. La position est lue à part : le cliché de la page ne la contient pas. Le texte est passé en enfant du bloc `<script type="application/ld+json">`, après remplacement de `<`, `>`, `&`, U+2028 et U+2029 par leurs séquences JSON.
5. **Image d'aperçu** : adresse stable (les adresses signées des photos expirent), avec un paramètre qui change avec la photo. La lecture de la photo ne déclare pas `cache: 'no-store'` : Next.js refuse une lecture sans cache dans une route gardée en cache, et l'image n'était alors jamais produite (corrigé pendant la phase, avec ses tests).
6. **Plan de site pendant la construction** : sans base joignable (intégration continue), il ne contient que les pages fixes ; en service, un échec de lecture est une erreur et la version précédente reste servie.
7. **Limite connue** : un restaurant devenu inéligible reste au plus une heure dans le plan de site ; sa page, elle, répond « introuvable » en dix minutes au plus.

## 3. Invalidation du cache

| Événement | Contenu invalidé |
| --- | --- |
| Modification des informations, des photos ou des menus d'un restaurant | Étiquette du restaurant (page, menus) |
| Changement de statut (activation, désactivation, suspension, expiration) | Étiquette du restaurant (le plan de site, lui, suit au plus tard dans l'heure) |
| Import géographique | Étiquette de la géographie |
| Expiration traitée par la tâche planifiée | Étiquettes des restaurants concernés, par lots bornés |

La procédure repose sur l'invalidation par étiquette de Next.js 16 (`revalidateTag(étiquette, { expire: 0 })`, signature à deux arguments vérifiée dans la documentation de la version installée). **Réalisée en phase 17** pour les modifications du restaurant, de ses photos et de ses menus et pour l'archivage (actions serveur). **À appeler par les phases suivantes** (`revalidateRestaurantPages`, `revalidateRestaurantPagesById`) : webhook de paiement et activation (prompt 18), expiration traitée par la tâche planifiée (prompt 19), suspension et modération (prompts 20 et 21). Tant qu'une de ces opérations n'appelle pas l'invalidation, une page reste visible au plus dix minutes (jamais six heures : `expireTime` ne borne que les pages jamais régénérées).

## 4. Règles de mise en œuvre

1. Le gabarit racine et le gabarit de langue sont statiques : les cinq langues sont déclarées à la génération. La bibliothèque d'internationalisation retenue en phase 2 doit permettre le rendu statique (certaines lisent les en-têtes de la requête, ce qui rend la page dynamique) : c'est un critère de choix.
2. Aucune page publique ne lit cookies, en-têtes ou paramètres de requête. La page de recherche, d'abord prévue dynamique, est **statique** depuis la phase 16 : tout ce qui dépend du visiteur passe par les API publiques en lecture, appelées par le navigateur (CLAUDE.md, section 4 : SSG ou ISR quand c'est possible).
3. Les parties lentes d'une page dynamique sont diffusées progressivement (écrans de chargement et découpage), pour afficher rapidement le contenu essentiel.
4. Les requêtes de données identiques au sein d'une même requête sont dédoublonnées.
5. La politique de sécurité des contenus ne doit pas imposer de rendu dynamique aux pages publiques sans arbitrage explicite ([security.md](security.md), section 12).
6. Images : formats modernes, dimensions déclarées pour éviter les décalages de mise en page, chargement différé sous la ligne de flottaison, priorité pour l'image principale visible au chargement.
7. Polices hébergées par le site, sous-ensemble de caractères nécessaire, affichage immédiat d'une police de secours.
8. Chaque page publique définit ses métadonnées (titre, description, Open Graph, URL canonique, hreflang) ; les pages de restaurant ajoutent les données structurées de type restaurant (nom, adresse, position, téléphone, horaires, menu).
9. Langue arabe : attribut de direction de droite à gauche posé au niveau du document, styles en propriétés logiques ; aucun effet sur le mode de rendu.
10. Le proxy de langue (`src/proxy.ts`) ne traite que la racine « / » (cookie de préférence, puis langue du navigateur, puis français). Les pages `/fr`, `/en`, etc. n'y passent pas : elles ne reçoivent aucun cookie et restent statiques (test dans `tests/e2e/i18n.spec.ts`). Chaque page et chaque layout de `src/app/[locale]` appelle `requireLocale` pour valider la langue et activer le rendu statique. Depuis la phase 17, une **réécriture de `next.config.ts`** (`UNKNOWN_FIRST_SEGMENT_SOURCE`, `src/lib/security/headers.ts`) refuse, avant toute génération, tout **premier segment inconnu** (ni langue, ni `api`, ni `_next`, ni fichier) en le réécrivant vers la page « introuvable » : le gabarit de langue ne ferme plus ses paramètres, et sans cette garde « /zz/restaurants/x » serait produit puis gardé dans le cache. Ce n'est pas le proxy : une entrée de plus dans son matcher changeait le traitement des requêtes d'action serveur redirigées.

## 5. Vérifications

- Un test de parcours vérifie que chaque page publique est accessible sans authentification (cahier, partie 16).
- Un script d'intégration continue lit le résultat du build et compare le mode de rendu de chaque route à ce document : toute page publique devenue dynamique par accident fait échouer le build.
- Un test vérifie que `force-dynamic` n'apparaît que dans les fichiers des espaces privés, de l'authentification et des routes d'API dynamiques.
- Les budgets de poids et de performance sont contrôlés en phase 12 ([scalability.md](scalability.md), section 9).
