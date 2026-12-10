# Dépendances

- **Statut :** vérifications de la phase 2 (initialisation technique), complétées en phase 3 (installation de `next-intl`), en phase 4 (design system : `sharp`, `axe-core`) et en phase 5 (Supabase local : CLI `supabase`).
- **Date :** 19 novembre 2026.
- **Règle appliquée :** CLAUDE.md, section 2. Toute nouvelle dépendance exige une justification écrite, la vérification de son existence réelle (`npm view`), le contrôle de sa maintenance et de son poids.
- **Documents liés :** [architecture.md](architecture.md), [security.md](security.md) (section 14), [scalability.md](scalability.md).

## 1. Règles et garde-fous mis en place

| Mesure | Effet |
| --- | --- |
| `react-scripts` n'est pas installé | Réservé à Create React App ; un test vérifie son absence de `package.json` et du fichier de verrouillage |
| Aucun `--force` ni `--legacy-peer-deps` | Aucun conflit de versions n'a nécessité de contournement ; un test vérifie leur absence dans `package.json`, `.npmrc` et les workflows |
| `save-exact=true` (`.npmrc`) | Versions exactes dans `package.json` : aucune montée de version silencieuse |
| `min-release-age=7` (`.npmrc`) | npm n'installe que des versions publiées depuis au moins sept jours, ce qui limite le risque d'une version piégée récemment publiée |
| `engine-strict=true` (`.npmrc`) et `engines.node = 26.x` | Refus d'installer avec une version de Node incompatible |
| `package-lock.json` versionné, `npm ci` dans l'intégration continue | Installation reproductible |
| Actions GitHub figées par empreinte de commit | Chaîne d'approvisionnement de l'intégration continue |
| `npm run check:dependencies` (prompt 28), dans l'intégration continue | Refus d'un paquet introuvable, créé depuis moins de 90 jours, téléchargé moins de 1 000 fois par semaine, publié depuis moins de sept jours, à l'empreinte différente ou publié par un éditeur non enregistré (`scripts/dependency-publishers.json`, mis à jour par `--record` après relecture) |
| `npm audit --audit-level=high` (prompt 28), dans l'intégration continue | Une faille élevée ou critique arrête l'intégration |

## 2. Environnement d'exécution

| Élément | Choix | Vérification |
| --- | --- | --- |
| Node.js | **26.x** (LTS « Lithium »), `.nvmrc` : `26` | L'index officiel de nodejs.org (consulté le 19/11/2026) marque la version 26.13.1 comme LTS. La documentation de Vercel liste 26.x (par défaut), 24.x et 22.x ; le champ `engines` de `package.json` fixe la version majeure. Poste de développement : 26.13.0 |
| npm | 12.2.2 (poste de développement) | Prend en charge `min-release-age` |
| Compatibilité de Next.js | Next 16.4.6 exige Node 20.9 ou plus | Respectée |

## 3. Dépendances de production

Ces paquets sont installés et verrouillés. La colonne « Navigateur » indique si le code du paquet peut être envoyé aux visiteurs (poids sur réseau lent).

| Paquet | Version | Rôle et justification | Navigateur |
| --- | --- | --- | --- |
| `next` | 16.4.6 | Framework (App Router, rendu hybride, routage, référencement). Imposé par le cahier des charges (partie 9.1). | Oui |
| `react` | 19.3.1 | Bibliothèque d'interface imposée avec Next.js. La version 19.3.1 respecte le pair `react ^19` de Next. | Oui |
| `react-dom` | 19.3.1 | Rendu de React dans le navigateur et sur le serveur ; même version que `react`. | Oui |
| `@supabase/supabase-js` | 2.119.0 | Client de l'API Supabase (base, authentification, stockage). Imposé (partie 9.3). Utilisé côté serveur en priorité. | Possible |
| `@supabase/ssr` | 0.12.7 | Sessions Supabase par cookies dans les Server Components, les actions et le proxy. Version inférieure à 1.0 : l'API peut évoluer, à surveiller. Respecte le pair `@supabase/supabase-js ^2.114.0`. | Possible |
| `zod` | 4.6.7 | Validation centralisée, côté serveur, de toute donnée non fiable (CLAUDE.md, section 5). Version majeure 4. | Possible |
| `server-only` | 0.0.1 | Marqueur qui fait échouer le build si un module serveur (clé `service_role`) est importé côté navigateur (CLAUDE.md, section 5). Aucun code, sans dépendance. | Non |
| `nodemailer` | 10.6.0 | Envoi des e-mails de notification par SMTP (phase 19 : rappels avant l'expiration d'un abonnement, expiration). **Justification :** le cahier demande des notifications par e-mail « via le fournisseur SMTP ou un service transactionnel » ; SMTP est le protocole commun à tous les prestataires (aucune API propriétaire à inventer, prestataire interchangeable, un serveur local de test, Mailpit, l'accepte) ; écrire un client SMTP (chiffrement, authentification, échappement des en-têtes) serait une source d'erreurs de sécurité. **Vérifications (`npm view`, 25/11/2026) :** existe, licence MIT-0, dépôt `nodemailer/nodemailer`, **types fournis** (pas de `@types`), aucune dépendance de production, `engines` Node 20 ou plus, publié activement (10.6.0 du 15/11/2026 ; la version 10.6.1 du 20/11/2026 a moins de sept jours : refusée par `min-release-age`), environ 40 millions de téléchargements par semaine. **Poids :** 1,8 Mo décompressé, **serveur seulement** (importé par `services/smtp-transport.ts`, jamais par le navigateur : le bundle client n'a pas changé). | Non |
| `@upstash/ratelimit` | 2.2.0 | Limitation de débit (ADR-007), demandée en P02. Écart avec [architecture.md](architecture.md) : l'ADR-007 prévoyait d'abord un stockage PostgreSQL. Exige un compte Upstash (service externe) : voir la section 6. | Non |
| `@upstash/redis` | 1.41.0 | Client Redis par HTTP, pair obligatoire d'`@upstash/ratelimit` (`^1.38.2`). | Non |
| `next-intl` | 4.15.1 | Internationalisation par segment de route (/fr, /en, /es, /pt, /ar), traductions aux clés typées, détection de la langue à la racine. Installé au prompt 03 : pairs `next ^16` et `react ^19` respectés, rendu statique possible avec `setRequestLocale`. Embarque des outils d'extraction de messages que le projet n'utilise pas (voir la section 7). | Oui pour les composants clients ; aucun message n'est envoyé par défaut |
| `sharp` | 0.35.5 | Traitement d'images. **Phase 24 : passée en dépendance de production** pour produire l'image d'aperçu des restaurants (photo WebP recadrée en JPEG 1200 × 630 px, que toutes les messageries lisent). **Justification :** aucune alternative légère en JavaScript pur ne décode le WebP ; Next.js l'embarque déjà en dépendance facultative, la version est la même. Utilisée aussi depuis la phase 4 par les scripts `scripts/brand/` et le test de non-régression du logo. **Vérifications (`npm view`, 04/12/2026) :** version 0.35.5 publiée le 27/09/2026 (la 0.35.6, trop récente, est écartée), licence Apache-2.0, environ 970 Ko hors binaires `@img/sharp-*` optionnels, `npm audit --omit=dev` : aucune faille. **Serveur seulement** (`services/share-image.ts`, marqué `server-only`). | Non |

### Vérifications effectuées (production)

Existence confirmée par `npm view` le 19/11/2026 pour tous les paquets ci-dessous. La taille est celle du paquet décompressé selon npm, **pas** son poids dans le navigateur : celui-ci sera mesuré à l'usage, contre les budgets de [scalability.md](scalability.md), section 9.

| Paquet | Licence | Version publiée le | Dernière activité du dépôt | Téléchargements par semaine | Taille décompressée | Dépendances directes |
| --- | --- | --- | --- | --- | --- | --- |
| `next` | MIT | 09/11/2026 | 19/11/2026 | 97 670 224 | 183,4 Mo | 6 |
| `react` | MIT | 14/10/2026 | 19/11/2026 | 268 618 905 | 174 Ko | 0 |
| `react-dom` | MIT | 14/10/2026 | 19/11/2026 | 253 577 017 | 7,7 Mo | 1 |
| `@supabase/supabase-js` | MIT | 04/11/2026 | 19/11/2026 | 70 028 753 | 646 Ko | 5 |
| `@supabase/ssr` | MIT | 08/09/2026 | 19/11/2026 | 15 053 259 | 325 Ko | 1 |
| `zod` | MIT | 12/10/2026 | 18/11/2026 | 468 944 550 | 5,9 Mo | 0 |
| `server-only` | MIT | 03/09/2022 | dépôt non déclaré | 35 622 801 | 1 Ko | 0 |
| `@upstash/ratelimit` | MIT | 23/09/2026 | 19/11/2026 | 3 814 673 | 435 Ko | 1 |
| `@upstash/redis` | MIT | 02/11/2026 | 19/11/2026 | 8 776 697 | 2,1 Mo | 1 |
| `next-intl` | MIT | 12/11/2026 | 18/11/2026 | 10 186 864 | 404 Ko | 10 |
| `sharp` | Apache-2.0 | 27/09/2026 | 16/11/2026 | 173 934 361 | 962 Ko | 3 (plus les binaires `@img/sharp-*` optionnels) |

## 4. Dépendances de développement

| Paquet | Version | Rôle et justification |
| --- | --- | --- |
| `typescript` | 6.0.3 | Typage strict. Version 6.0.3 et non 7.0.2 : `typescript-eslint` (dépendance d'`eslint-config-next`) déclare `typescript >=4.8.4 <6.1.0`. |
| `@types/node` | 26.6.6 | Types de Node.js 26, alignés sur la version LTS utilisée. |
| `@types/react` | 19.3.0 | Types de React 19. |
| `@types/react-dom` | 19.3.0 | Types de React DOM 19. |
| `eslint` | 9.39.5 | Analyse statique. Version 9.39.5 et non 10.x : `eslint-plugin-jsx-a11y` déclare `eslint` jusqu'à la version 9, et le modèle de Next.js utilise aussi `eslint ^9`. npm signale cette version comme « plus prise en charge » : voir la section 7. |
| `eslint-config-next` | 16.4.6 | Règles officielles de Next.js, version identique à celle de `next`. |
| `eslint-plugin-jsx-a11y` | 6.10.2 | Règles d'accessibilité (demandé en P02) : indispensable pour une interface utilisable par des personnes qui ne savent pas lire. |
| `tailwindcss` | 4.3.5 | Styles (imposé par le cahier des charges, partie 9.2). |
| `@tailwindcss/postcss` | 4.3.5 | Module PostCSS officiel de Tailwind (`postcss.config.mjs` demandé en P02), préféré au plug-in Turbopack du modèle : indépendant du bundleur, donc compatible avec un éventuel Serwist sous webpack. |
| `vitest` | 5.1.0 | Tests unitaires et de composants (CLAUDE.md, section 6). |
| `supabase` | 3.1.0 | CLI Supabase (phase 5) : pile locale Docker (`supabase start`), tests pgTAP (`supabase test db`), génération des types (`supabase gen types`). Voir la décision 12 ci-dessous. Jamais embarquée dans le bundle. |
| `jsdom` | 31.0.0 | Environnement DOM des tests de composants. |
| `@testing-library/react` | 16.3.3 | Tests de composants React. |
| `@testing-library/dom` | 10.4.2 | Pair obligatoire d'`@testing-library/react` (`^10.0.0`), non listé dans le prompt P02 et ajouté pour cette raison. |
| `@testing-library/user-event` | 14.6.10 | Simulation réaliste des interactions de l'utilisateur dans les tests de composants. |
| `@playwright/test` | 1.65.0 | Tests de parcours. Le paquet « playwright » du prompt est la bibliothèque seule ; `@playwright/test` est le lanceur de tests qui l'embarque. |
| `@axe-core/playwright` | 4.14.0 | Vérification automatique de l'accessibilité dans les parcours. Licence MPL-2.0 : usage de développement uniquement, non distribué dans le bundle. |
| `prettier` | 3.10.1 | Mise en forme du code (`.prettierrc`). |
| `serwist` | 9.6.0 | Phase 25 : stratégies de cache du service worker. **Justification :** demandé par le cahier (partie 11.3) ; écrire à la main précache, expiration et repli hors connexion serait une source de défauts durables sur les appareils. Son code est assemblé dans `public/sw.js` : il est **livré au navigateur** (choix et poids : [runbooks/pwa.md](runbooks/pwa.md)). Dépendance de développement dans `package.json` : le serveur n’en lit rien. |
| `esbuild` | 0.28.2 | Phase 25 : assemble `src/app/sw.ts` en un seul fichier après `next build`. Déjà présent dans l’arbre par l’outillage de test, déclaré pour ne pas dépendre d’un paquet transitif. Script d’installation **refusé** (`allowScripts`) : le binaire vient du paquet facultatif `@esbuild/<plateforme>`. |
| `@next/env` | 16.4.6 | Phase 25 : le script du service worker lit les variables d’environnement comme Next.js. Même version que `next`. |
| `axe-core` | 4.14.0 | Phase 4 : moteur d'accessibilité des tests de composants (Vitest et jsdom). `@axe-core/playwright` l'embarque déjà pour les parcours, mais les tests de composants l'appellent directement : version identique, déclarée explicitement pour ne pas dépendre d'un paquet transitif. Licence MPL-2.0 : développement uniquement, non distribué. |
| `@lhci/cli` | 0.16.1 | Phase 26 : **Lighthouse CI**, demandé par le prompt 26 (« Lighthouse CI sur les pages clés avec seuils »), installé avec votre accord (05/12/2026). **Justification :** les notes de Lighthouse (rapidité, accessibilité, bonnes pratiques, référencement) ne se reproduisent pas à la main ; les budgets Playwright, déjà en place, mesurent le poids et les temps mais pas ces notes. Outil officiel de Google, apporte `lighthouse` 13.6.0 (la 13.7.0, trop récente, est écartée par `min-release-age`). Développement et intégration continue seulement : rien n’est livré aux visiteurs. **Aucun envoi :** ni publication de rapports, ni rapport d’erreur (`tests/performance/lighthouse-config.test.ts`). **Coût :** environ 280 paquets de plus à installer. |
| `@vitest/coverage-v8` | 5.1.0 | Phase 27 : mesure de la **couverture** des tests unitaires et de composants (« rapport de couverture » exigé par le prompt 27), installé avec votre accord (05/12/2026). **Justification :** Vitest ne mesure rien sans ce complément officiel (même dépôt, même version exacte) ; la mesurer à la main est impossible. Développement seulement : rien n’est livré aux visiteurs. Huit paquets ajoutés. Commande : `npm run test:coverage`. |

### Vérifications effectuées (développement)

| Paquet | Licence | Version publiée le | Dernière activité du dépôt | Téléchargements par semaine | Taille décompressée | Dépendances directes |
| --- | --- | --- | --- | --- | --- | --- |
| `typescript` | Apache-2.0 | 16/04/2026 | 19/11/2026 | 438 836 710 | 23,2 Mo | 0 |
| `@types/node` | MIT | 28/10/2026 | 17/11/2026 | 663 618 238 | 2,5 Mo | 1 |
| `@types/react` | MIT | 09/09/2026 | 17/11/2026 | 246 625 635 | 399 Ko | 1 |
| `@types/react-dom` | MIT | 09/09/2026 | 17/11/2026 | 209 441 588 | 32 Ko | 0 |
| `eslint` | MIT | 10/07/2026 | 19/11/2026 | 212 606 638 | 2,9 Mo | 34 |
| `eslint-config-next` | MIT | 09/11/2026 | 19/11/2026 | 51 209 489 | 22 Ko | 9 |
| `eslint-plugin-jsx-a11y` | MIT | 26/10/2024 | 06/01/2026 | 69 804 340 | 735 Ko | 15 |
| `tailwindcss` | MIT | 06/11/2026 | 18/11/2026 | 187 514 210 | 769 Ko | 0 |
| `@tailwindcss/postcss` | MIT | 06/11/2026 | 18/11/2026 | 61 781 294 | 99 Ko | 5 |
| `vitest` | MIT | 02/11/2026 | 19/11/2026 | 190 042 046 | 2,7 Mo | 13 |
| `jsdom` | MIT | 05/11/2026 | 13/11/2026 | 165 941 244 | 6,6 Mo | 18 |
| `@testing-library/react` | MIT | 27/08/2026 | 27/08/2026 | 101 002 504 | 332 Ko | 1 |
| `@testing-library/dom` | MIT | 13/09/2026 | 15/09/2026 | 122 184 249 | 2,4 Mo | 8 |
| `@testing-library/user-event` | MIT | 12/11/2026 | 18/11/2026 | 90 385 093 | 429 Ko | 0 |
| `@playwright/test` | Apache-2.0 | 05/11/2026 | 19/11/2026 | 136 388 054 | 28 Ko | 1 |
| `@axe-core/playwright` | MPL-2.0 | 15/10/2026 | 18/11/2026 | 25 880 193 | 47 Ko | 1 |
| `prettier` | MIT | 12/11/2026 | 19/11/2026 | 190 412 734 | 10,9 Mo | 0 |
| `axe-core` | MPL-2.0 | 05/10/2026 | 18/11/2026 | 121 682 553 | 3,4 Mo | 0 |
| `@lhci/cli` (0.16.1) | Apache-2.0 | 11/11/2026 | 11/11/2026 | 2 784 873 | 99 Ko (plus `lighthouse` 13.6.0 : 19,4 Mo) | 14 |
| `@vitest/coverage-v8` (5.1.0) | MIT | 02/11/2026 | 30/11/2026 | 68 783 253 | 30 Ko | 8 |
| `serwist` | MIT | 25/11/2026 | non relevée | 1 019 000 environ | 1,1 Mo | 2 |
| `esbuild` | MIT | 08/08/2026 | non relevée | 439 000 000 environ | 147 Ko (plus le binaire de la plateforme) | 0 |
| `@next/env` (16.4.6) | MIT | avec `next` 16.4.6 | non relevée | non relevé | 12 Ko | 0 |
| `supabase` | MIT | 09/11/2026 (3.1.0) | 19/11/2026 | 9 287 737 | 12,7 Ko (lanceur) + 143 Mo par plateforme (binaire, paquet `@supabase/cli-<plateforme>` installé automatiquement) | 2 (`jose`, `eciesjs`, tous deux MIT) |

Ces paquets ne sont jamais embarqués dans le bundle livré aux visiteurs. Versions de `sharp` (dépendance de production depuis le prompt 24) et d'`axe-core` vérifiées par `npm view` le 19/11/2026 (publiées depuis plus de sept jours, dépôts actifs, non archivés, non dépréciés).

## 5. Dépendances prévues, non installées

Aucune. `serwist`, annoncé ici en phase 2, est installé depuis la phase 25 (section 4) ; `@serwist/next`, envisagé alors, **n’est pas installé** : son greffon est lié à webpack alors que le projet construit avec Turbopack ([runbooks/pwa.md](runbooks/pwa.md), section 1). Le CLI Supabase est installé depuis la phase 5 (section 4 et décision 12 de la section 6).

## 6. Décisions de compatibilité et écarts avec le prompt P02

1. **TypeScript 6.0.3, pas 7.0.2** (dernière version publiée) : `typescript-eslint` déclare `typescript >=4.8.4 <6.1.0`. Passer à la version 7 supposerait de contourner ce pair, ce qui est interdit sans conflit précisément identifié et vérifié. À réévaluer quand `typescript-eslint` acceptera la version 7.
2. **ESLint 9.39.5, pas 10.15.0** : `eslint-plugin-jsx-a11y` (demandé) déclare `eslint` jusqu'à la version 9. Même contrainte, même décision.
3. **Tailwind par PostCSS** : le modèle de `create-next-app` utilise `@tailwindcss/turbopack`. Le prompt demande `postcss.config.mjs` ; le module PostCSS fonctionne quel que soit le bundleur.
4. **`cacheComponents` désactivé** : le modèle de `create-next-app` active `cacheComponents` et `partialPrefetching`. Je ne les ai pas repris : [architecture.md](architecture.md) (ADR-001) les garde désactivés tant que la convention `export const dynamic = 'force-dynamic'` de CLAUDE.md est en vigueur. Vérifié par un essai le 19/11/2026 sur Next.js 16.4.6 : avec `cacheComponents: true`, le build échoue (« Route segment config "dynamic" is not compatible with `nextConfig.cacheComponents` »), y compris pour `dynamicParams`. Les deux options ne peuvent donc pas coexister avec la règle de CLAUDE.md, section 4.
5. **`@testing-library/dom` ajouté** : pair obligatoire d'`@testing-library/react`.
6. **`@playwright/test`** à la place de `playwright` seul (voir la section 4).
7. **Serwist non installé** : le prompt le rattache au prompt 25. `next-intl` a été installé au prompt 03 (version 4.15.1 vérifiée, publiée depuis plus de sept jours).
8. **Upstash (`@upstash/ratelimit`, `@upstash/redis`)** : installés comme demandé. [architecture.md](architecture.md) (ADR-007) prévoyait un limiteur à stockage PostgreSQL et n'envisageait Upstash que si la charge l'exigeait. L'ADR sera mis à jour dans le sens de votre choix. Conséquences à connaître : un service externe à créer (compte, base Redis, deux variables secrètes `UPSTASH_REDIS_REST_URL` et `UPSTASH_REDIS_REST_TOKEN`), et un aller-retour réseau par vérification de limite. Les clés de limitation ne contiendront aucune donnée personnelle en clair.
9. **Versions écartées par le délai de sept jours** (`min-release-age`) : `@supabase/supabase-js` 2.119.1 et 2.119.2 (installé : 2.119.0), `@upstash/ratelimit` 2.2.1 (installé : 2.2.0), `@playwright/test` 1.65.1 (installé : 1.65.0), `vitest` 5.1.1 (installé : 5.1.0), `jsdom` 31.0.1 (installé : 31.0.0), `@testing-library/user-event` 14.6.13 (installé : 14.6.10).

10. **Phase 4 : `sharp` et `axe-core` installés ; `svgo` non installé.** Le prompt P04 prévoyait l'optimisation des SVG du logo avec `svgo`. Les fichiers sources de `docs/brand/` (`.ai`, `.pdf`) ne contiennent aucun tracé vectoriel : un seul raster de 1024 × 1024 pixels en CMJN (voir [brand/charte.md](brand/charte.md), section 1). Le logo est donc livré en WebP et `svgo` n'aurait rien à optimiser : il n'est pas ajouté. Si un fichier vectoriel est fourni plus tard, l'installer à ce moment-là, avec sa vérification (version 4.1.0, MIT, 1,5 Mo décompressé, publiée le 24/08/2026 ; relevé du 19/11/2026).
11. **Outils utilisés hors du projet, jamais installés dans `package.json` :** PyMuPDF (licence AGPL, environnement Python temporaire hors dépôt) pour inspecter le contenu des `.ai` et `.pdf` ; `lucide-static` 1.76.0 (licence ISC) comme source des tracés des pictogrammes ; `simple-icons` 16.38.0 (licence CC0-1.0) comme source du pictogramme WhatsApp. Seuls les tracés retenus sont recopiés dans `src/components/ui/icon-data.ts` (généré par `scripts/brand/generate-icons.mjs`) ; aucun de ces paquets n'est livré. Phase 10 : les pictogrammes « mail » et « lock » (Lucide 1.76.0, licence ISC) ont été ajoutés au générateur ; seuls leurs deux fichiers SVG (et ceux déjà utilisés) ont été récupérés à la version exacte, dans un dossier temporaire hors du dépôt, puis le fichier généré a été vérifié : il ne diffère de l’ancien que par ces deux entrées. Les mentions de licence figurent dans [brand/charte.md](brand/charte.md).

12. **Phase 5 : CLI `supabase` 3.1.0 (et non 3.2.0, dernière version).** Existence vérifiée par `npm view supabase` le 19/11/2026 : licence MIT, dépôt `supabase/cli` actif (dernier envoi le jour même) et non archivé, environ 9,3 millions de téléchargements par semaine, aucun script d'installation (le binaire de la plateforme est un paquet optionnel `@supabase/cli-<plateforme>`). La version 3.2.0 date du 16/11/2026 : le délai de sept jours (`min-release-age`) l'écarte, donc la 3.1.0 (09/11/2026) est installée, sans contournement. La ligne 3.x est celle qui est maintenue (`latest`) ; la ligne 2.x (`v2.stable`, 2.122.1) ne reçoit plus que des correctifs. Poids : 143 Mo décompressés par plateforme, sans conséquence puisque c'est une dépendance de développement qui n'entre jamais dans le bundle. Les 7 alertes `npm audit` (modérées) concernent `typescript-eslint` et `minimatch`, antérieures à cette installation et sans lien avec la CLI. La télémétrie de la CLI a été désactivée (`supabase telemetry disable`). Les clés de `supabase/config.toml` ont été vérifiées sur le fichier généré par `supabase init` de cette version (la section du courrier de test s'appelle `[local_smtp]`, plus `[inbucket]`).

13. **Mise à jour de `cross-spawn` (dépendance indirecte d'`eslint`) : 7.0.6 → 7.1.2, le 09/12/2026.** Justification : trois failles Windows (injection de commandes et d'arguments : GHSA-ghv9-86vm-4v8m critique, GHSA-m6qr-m48x-3xhh et GHSA-w3gc-668g-rf8f élevées) corrigées en 7.1.0 et 7.1.1 ; la 7.1.2 corrige un défaut sans lien avec la sécurité (dossier courant des fichiers de commandes), sans changement cassant. Vérifications : même éditeur (`satazor`) et même dépôt (`moxystudio/node-cross-spawn`) que la 7.0.6, mêmes dépendances (`path-key`, `shebang-command`, `which`), versions publiées les 28 et 29 novembre 2026 (plus de sept jours), failles confirmées par des avis publics. Seul `package-lock.json` change (3 lignes) ; `package.json` est inchangé ; aucun `--force`. Contrôles : `npm ci`, `npm run check` et `npm run check:dependencies` verts ; `npm audit` : 0 critique, 0 élevée.

14. **Phase 30 : gitleaks 8.30.1, outil de l'intégration continue (pas un paquet npm, aucune entrée dans `package.json`).** Justification : seconde analyse des secrets de tout l'historique, par un outil indépendant de notre script (`npm run scan:secrets`), exigée par le prompt 30. Vérifications du 10/12/2026 : dépôt officiel `gitleaks/gitleaks`, licence MIT, dernier envoi du 09/12/2026, environ 31 700 étoiles, version 8.30.1 publiée le 21/03/2026 (la plus récente) ; archive Linux téléchargée par le workflow avec **version et empreinte SHA-256 figées** (`GITLEAKS_VERSION`, `GITLEAKS_SHA256`) et vérifiée par `sha256sum --check` avant exécution. Poids : environ 8 Mo, téléchargé à chaque exécution de l'intégration continue, jamais livré au site. Configuration `.gitleaks.toml` : règles par défaut, deux exceptions étroites (valeurs d'essai des tests). Résultat sur l'historique complet (75 révisions) : aucune alerte avec cette configuration. Pour changer de version : relever la nouvelle empreinte, mettre à jour les deux variables ensemble, relancer l'intégration continue.

### Pairs vérifiés

| Paquet | Pair déclaré | Version installée |
| --- | --- | --- |
| `next` 16.4.6 | `react ^19.0.0`, Node 20.9 ou plus | React 19.3.1, Node 26 |
| `typescript-eslint` | `typescript >=4.8.4 <6.1.0`, `eslint ^8.57 \|\| ^9 \|\| ^10` | TypeScript 6.0.3, ESLint 9.39.5 |
| `eslint-plugin-jsx-a11y` 6.10.2 | `eslint` jusqu'à `^9` | ESLint 9.39.5 |
| `vitest` 5.1.0 | Node `^22.12 \|\| ^24 \|\| >=26`, `vite ^6.4 \|\| ^7 \|\| ^8` | Node 26, Vite 8.3.8 |
| `jsdom` 31.0.0 | Node `^22.22.2 \|\| ^24.15 \|\| >=26` | Node 26 |
| `@testing-library/react` 16.3.3 | `react ^18 \|\| ^19`, `@testing-library/dom ^10` | React 19.3.1, dom 10.4.2 |
| `@axe-core/playwright` 4.14.0 | `playwright-core >=1`, Node 22.12 ou plus | playwright-core 1.65.0 |
| `@supabase/ssr` 0.12.7 | `@supabase/supabase-js ^2.114.0` | 2.119.0 |
| `@upstash/ratelimit` 2.2.0 | `@upstash/redis ^1.38.2` | 1.41.0 |
| `next-intl` 4.15.1 | `next ^12 \|\| … \|\| ^16`, `react ^19` | Next 16.4.6, React 19.3.1 |
| `sharp` 0.35.5 | Node `>=20.9.0` | Node 26 |
| `axe-core` 4.14.0 | Node `>=4` | Même version que celle embarquée par `@axe-core/playwright` |

## 7. Risques et points de vigilance

| Sujet | Constat | Suite |
| --- | --- | --- |
| Vulnérabilités | `npm audit` au 09/12/2026 : **0 en production**. En développement : **0 critique, 0 élevée, 11 modérées** : 7 venues de `typescript-eslint` (via `eslint-config-next`, motifs de fichiers de `minimatch`) et 4 venues de `@lhci/cli` (`chrome-launcher` 0.13 → `rimraf` 3 → `glob` 7 : outil de mesure, entrées de confiance). Le critique du 05/12/2026, `cross-spawn` 7.0.6 (commandes Windows ; dépendance d’outils), a été mis à jour en 7.1.2 le 09/12/2026 (voir la décision 13) | Les modérées : `npm audit fix` quand les versions corrigées sont admises ; **jamais** `--force` (il ramènerait `@lhci/cli` à une très ancienne version) |
| ESLint 9 « déprécié » | npm indique que la version 9.39.5 n'est plus prise en charge | Outil de développement seulement. Migration vers ESLint 10 dès que `eslint-plugin-jsx-a11y` le permettra |
| `eslint-plugin-jsx-a11y` peu publié | Dernière version publiée le 26/10/2024 ; le dépôt reste actif (06/01/2026) | À surveiller ; l'accessibilité est aussi contrôlée par `@axe-core/playwright` |
| `@supabase/ssr` en version 0.x | L'API peut changer entre versions mineures | Versions exactes + tests de parcours d'authentification |
| `@axe-core/playwright` et `axe-core` en MPL-2.0 | Licence à copyleft faible, au niveau des fichiers | Sans effet : paquet de développement, non distribué |
| `server-only` | Dernière publication en 2022, aucun dépôt déclaré par npm | Marqueur sans code (1 Ko), publié pour l'écosystème React/Next.js ; Next.js le prend aussi en charge nativement |
| Poids dans le navigateur | Non mesuré à ce stade (une seule page provisoire) | Mesure à chaque ajout de dépendance côté client, contre les budgets de [scalability.md](scalability.md) |
| Service externe Upstash | Compte et base à créer par vous ; l'application ne dépend de lui qu'à partir de la limitation de débit | Voir la section 6, point 8 |
| Dépendances de `next-intl` | 10 dépendances directes, dont `@swc/core`, `@parcel/watcher` et des paquets `@eloqnt/*` créés en août 2026 par le même mainteneur (outils d'extraction de messages). npm 12 bloque leurs scripts d'installation | Scripts refusés explicitement (`allowScripts` dans `package.json`) : le build, les tests et les parcours passent sans eux. À revoir si l'extraction de messages est un jour utilisée |
| Dépendances de Lighthouse | `lighthouse` embarque un envoi d’erreurs à Sentry (désactivé : `enableErrorReporting: false`) et, par lui, `sentry` 0.50.0, sous licence FSL-1.1 (source disponible, usage concurrent interdit). Outil de développement, ni distribué ni appelé par le projet. Sa présence fait aussi installer `@opentelemetry/api`, facultatif pour Next.js et Supabase : sans collecteur déclaré, il ne fait rien | À revoir si Lighthouse change ses dépendances |

## 8. Procédure pour toute nouvelle dépendance

1. Écrire la justification (besoin, alternatives, pourquoi pas du code maison).
2. `npm view <paquet> version time.modified license dist.unpackedSize peerDependencies engines` : existence réelle, date de dernière publication, licence, taille, pairs.
3. Contrôler la maintenance (dépôt actif, paquet non déprécié, nombre de mainteneurs) et la popularité (téléchargements hebdomadaires), pour écarter une usurpation de nom.
4. Vérifier la compatibilité avec Next.js, React, TypeScript, ESLint et Node.
5. Installer **sans** `--force` ni `--legacy-peer-deps` ; en cas de conflit, identifier précisément le pair en cause et le documenter ici avant toute dérogation.
6. Mesurer le poids ajouté au bundle si le paquet est chargé dans le navigateur.
7. Ajouter une ligne dans ce document, relancer `npm audit` et toute la suite de tests.

## 9. Commandes de vérification reproductibles

```bash
npm ci               # installation reproductible depuis package-lock.json
npm ls --depth=0     # versions installées
npm audit            # vulnérabilités connues
npm run check:dependencies   # existence, âge, téléchargements, éditeur et empreinte
npm outdated         # versions plus récentes disponibles
npm view <paquet>    # existence, version, licence, pairs, taille
```
