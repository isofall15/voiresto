# Matrice de non-régression

Cette matrice relie chaque exigence du cahier des charges (partie 16, « Exigences de qualité et critères de validation ») aux tests qui la protègent. Règles (CLAUDE.md, section 6) :

- une ligne par fonctionnalité : exigence, fichiers de test, date ;
- la colonne « Fichiers de test » est **vide tant que le test n'existe pas** ; elle est remplie au fil des prompts, dans la même livraison que la fonctionnalité ;
- aucune ligne n'est supprimée ni affaiblie pour faire passer un test, sauf justification écrite et validée ;
- chaque bug corrigé ajoute un test (et, si besoin, une ligne).

« Niveau de test visé » indique les types de tests prévus : Vitest (unitaires), Testing Library (composants), Playwright (parcours), pgTAP (base de données et RLS), tests de sécurité et de performance (dossiers `tests/security` et `tests/performance`). « Référence » renvoie au document de conception concerné.

| ID | Catégorie | Fonctionnalité | Exigence (cahier, partie 16) | Phase du cahier | Niveau de test visé | Référence | Fichiers de test | Date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| NR-F01 | Fonctionnalités | Comptes | Un utilisateur peut créer et vérifier son compte. | 4 | Vitest (schémas), Playwright (inscription, vérification), pgTAP (profil créé par déclencheur) | [database.md](database.md) §4.1 ; [security.md](security.md) §6 | | |
| NR-F02 | Fonctionnalités | Restaurants | Un restaurateur peut créer plusieurs restaurants. | 6 | Vitest, Playwright, pgTAP | [database.md](database.md) §4.5 | | |
| NR-F03 | Fonctionnalités | Abonnements | Chaque restaurant possède son abonnement indépendant. | 9 | pgTAP (unicité par restaurant, création par déclencheur), Vitest | [database.md](database.md) §4.9 | | |
| NR-F04 | Fonctionnalités | Géographie | Les formulaires géographiques respectent les dépendances. | 5 | Testing Library, Playwright, pgTAP (cohérence parent et niveau) | [geography-strategy.md](geography-strategy.md) §3 | | |
| NR-F05 | Fonctionnalités | Menus | Chaque restaurant peut créer au maximum quinze menus par catégorie. | 7 | pgTAP (déclencheur, accès concurrents), Vitest, Playwright | [database.md](database.md) §4.8 | | |
| NR-F06 | Fonctionnalités | Menus | Les horaires sont correctement affichés. | 7 | Vitest (fuseau, traversée de minuit), Playwright | [database.md](database.md) §1 et §4.7 | | |
| NR-F07 | Fonctionnalités | Abonnements | Les restaurants expirés deviennent invisibles. | 9 | pgTAP (éligibilité), test de la tâche d'expiration, Playwright | [architecture.md](architecture.md) ADR-003 et ADR-005 | | |
| NR-F08 | Fonctionnalités | Recherche | Les restaurants proches apparaissent en priorité. | 8 | pgTAP (ordre par distance), Vitest, Playwright | [architecture.md](architecture.md) ADR-003 | | |
| NR-F09 | Fonctionnalités | Contact | Le bouton WhatsApp fonctionne. | 8 | Testing Library (lien et libellé), Playwright | CLAUDE.md §7 | | |
| NR-F10 | Fonctionnalités | Pages publiques | Les pages publiques sont accessibles sans authentification. | 8 et 11 | Playwright | [rendering-strategy.md](rendering-strategy.md) §2.1 | `tests/e2e/home.spec.ts` (partiel : page d’accueil ; les autres pages publiques viendront avec leurs fonctionnalités) | 19/11/2026 |
| NR-S01 | Sécurité | Isolation des données | Un restaurateur ne peut pas consulter les données privées d'un autre. | 3 | pgTAP, `tests/security` | [security.md](security.md) M1 | | |
| NR-S02 | Sécurité | Administration | Les utilisateurs non autorisés ne peuvent pas accéder à l'administration. | 10 | pgTAP, Playwright, `tests/security` | [security.md](security.md) M2 ; [roles-permissions.md](roles-permissions.md) | | |
| NR-S03 | Sécurité | Validation serveur | Les API valident toutes les données côté serveur. | 3, puis chaque phase | Vitest (schémas stricts), `tests/security` | [security.md](security.md) §3 | | |
| NR-S04 | Sécurité | Secrets | Les clés secrètes ne sont pas exposées. | 2 | Contrôle de l'intégration continue, test du bundle, Vitest (schéma des variables) | [security.md](security.md) §7 | `tests/security/repository-hygiene.test.ts` (partiel : `.env*` ignorés et non suivis, aucune valeur dans `.env.example` ; test du bundle à venir) | 19/11/2026 |
| NR-S05 | Sécurité | Paiements | Les paiements sont vérifiés côté serveur. | 9 | Vitest, `tests/security` (webhooks forgés, rejoués, montants falsifiés), pgTAP | [security.md](security.md) M3 ; [architecture.md](architecture.md) ADR-004 | | |
| NR-S06 | Sécurité | RLS | Les politiques RLS sont testées. | 3 | pgTAP (accès autorisés et interdits par rôle), contrôle de l'intégration continue | [database.md](database.md) §8 ; [roles-permissions.md](roles-permissions.md) §7 | | |
| NR-P01 | Performance | Recherche | Dix restaurants maximum sont chargés lors de la première recherche. | 8 | pgTAP, Vitest, Playwright | [architecture.md](architecture.md) ADR-003 | | |
| NR-P02 | Performance | API publiques | Les réponses API sont optimisées. | 8 | Vitest (champs minimaux), `tests/performance` | [rendering-strategy.md](rendering-strategy.md) §2.5 | | |
| NR-P03 | Performance | Images | Les images sont compressées. | 6 | Vitest, `tests/security` (téléversement), Playwright | [security.md](security.md) M5 ; [scalability.md](scalability.md) §6 | | |
| NR-P04 | Performance | Pages publiques | Les pages publiques restent rapides sur mobile. | 12 | `tests/performance` (budgets), Playwright (réseau lent émulé) | [scalability.md](scalability.md) §9 | | |
| NR-P05 | Performance | Hors connexion | L'interface essentielle reste accessible hors connexion après une première visite. | 11 | Playwright (hors connexion) | [architecture.md](architecture.md) ADR-010 | | |
| NR-D01 | Déploiement | Compilation | Le projet compile sans erreur. | 2 | Intégration continue : lint, vérification des types, tests, build | CLAUDE.md §8 | `.github/workflows/ci.yml` (lint, vérification des types, tests, build), `npm run check` | 19/11/2026 |
| NR-D02 | Déploiement | Vercel | Le déploiement Vercel fonctionne. | 2 et 13 | Vérification du déploiement de prévisualisation et de production | [architecture.md](architecture.md) §4 | | |
| NR-D03 | Déploiement | Variables d'environnement | Les variables d'environnement sont correctement configurées. | 2 | Vitest (schéma des variables), script de vérification de l'environnement | [security.md](security.md) §7 | `tests/security/repository-hygiene.test.ts` (partiel : `.env.example` ne contient que des noms ; validation Zod des variables à venir) | 19/11/2026 |
| NR-D04 | Déploiement | Migrations | Les migrations de base de données sont reproductibles. | 3 | Intégration continue : reconstruction de la base locale depuis les migrations puis tests pgTAP | [database.md](database.md) §1 | | |
| NR-D05 | Déploiement | Dépôt | Le dépôt GitHub est synchronisé. | 2 et 13 | Vérification de l'état du dépôt distant avant chaque livraison | [architecture.md](architecture.md) §4 | | |

## Exigences transversales (CLAUDE.md et prompts)

Ces lignes ne figurent pas à la partie 16 du cahier ; elles protègent des règles permanentes de CLAUDE.md.

| ID | Catégorie | Fonctionnalité | Exigence | Phase du cahier | Niveau de test visé | Référence | Fichiers de test | Date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| NR-T01 | Dépendances | Paquets | `react-scripts` est absent de `package.json` et du fichier de verrouillage ; ni `--force` ni `--legacy-peer-deps` n’apparaissent. | 2 | Vitest | CLAUDE.md §2 ; [dependencies.md](dependencies.md) | `tests/security/repository-hygiene.test.ts` | 19/11/2026 |
| NR-T02 | Sécurité | Ressources de marque | L’image de la charte et les sources du logo sont présentes dans `docs/brand/` et ne sont jamais servies (ni dans `public/`, ni dans la sortie du build). | 2 | Vitest | CLAUDE.md §7 | `tests/security/brand-assets.test.ts`, `tests/security/build-output.test.ts` | 19/11/2026 |
| NR-T03 | Sécurité | En-têtes HTTP | Les en-têtes de sécurité de base sont envoyés et `X-Powered-By` est absent. | 2 | Playwright | [security.md](security.md) §12 | `tests/e2e/home.spec.ts` | 19/11/2026 |
| NR-T04 | Interface | Typographie française | Les messages français respectent les espaces insécables et ne contiennent jamais la signature anglaise interdite. | 2 | Vitest | CLAUDE.md §7 | `src/messages/messages.test.ts` | 19/11/2026 |
| NR-T05 | Interface | Accessibilité | La page d’accueil ne présente aucune violation détectable automatiquement. | 2 | Playwright (axe) | CLAUDE.md §7 | `tests/e2e/home.spec.ts` | 19/11/2026 |
| NR-T06 | Internationalisation | Langues | Les cinq langues sont déclarées, l’arabe s’écrit de droite à gauche, une langue inconnue renvoie 404. | 2 | Vitest, Playwright | [architecture.md](architecture.md) ADR-011 | `src/i18n/config.test.ts`, `src/i18n/routing.test.ts`, `tests/e2e/home.spec.ts`, `tests/e2e/i18n.spec.ts` | 19/11/2026 |
| NR-T07 | Interface | Page d’accueil provisoire | La page répond, redirige vers la langue par défaut et affiche le titre. | 2 | Testing Library, Playwright | [rendering-strategy.md](rendering-strategy.md) §2.1 | `src/features/home/__tests__/HomeIntro.test.tsx`, `tests/e2e/home.spec.ts` | 19/11/2026 |
| NR-T08 | Internationalisation | Routage et liste blanche | Les routes /fr, /en, /es, /pt et /ar existent avec le préfixe toujours présent ; le paramètre de langue est validé contre une liste blanche et une langue inconnue renvoie 404. | 11 | Vitest, Playwright | [architecture.md](architecture.md) ADR-011 | `src/i18n/routing.test.ts`, `src/i18n/config.test.ts`, `tests/e2e/i18n.spec.ts` | 19/11/2026 |
| NR-T09 | Internationalisation | Redirection de la racine | La racine redirige selon le choix mémorisé, puis la langue du navigateur, puis le français ; un cookie ou un paramètre piégé ne produit jamais de redirection hors du site. | 11 | Playwright, Vitest | [architecture.md](architecture.md) ADR-011 | `tests/e2e/i18n.spec.ts`, `src/i18n/locale-cookie.test.ts` | 19/11/2026 |
| NR-T10 | Internationalisation | Sélecteur de langue | Chaque langue est nommée dans sa propre langue, le changement de langue conserve la page courante et mémorise le choix. | 11 | Testing Library, Playwright | [architecture.md](architecture.md) ADR-011 | `src/components/layout/__tests__/LanguageSwitcher.test.tsx`, `tests/e2e/i18n.spec.ts` | 19/11/2026 |
| NR-T11 | Internationalisation | Script de traduction | Le script détecte les clés manquantes, les valeurs vides, les clés orphelines, les arguments différents et les fautes de typographie française ; STRICT_LOCALES rend es, pt et ar obligatoires. | 11 | Vitest | [architecture.md](architecture.md) ADR-011 | `src/i18n/check-translations.test.ts` | 19/11/2026 |
| NR-T12 | Internationalisation | Repli sur le français | Un texte absent d’une langue facultative (es, pt, ar) est servi en français. | 11 | Vitest | [architecture.md](architecture.md) ADR-011 | `src/i18n/messages.test.ts` | 19/11/2026 |
| NR-T13 | Internationalisation | Clés typées | Une clé de traduction ou un espace de noms inexistant est refusé par TypeScript. | 11 | Vérification des types (tsc) | [architecture.md](architecture.md) ADR-011 | `src/i18n/message-keys.test.ts` | 19/11/2026 |
| NR-T14 | Interface | Aucun texte en dur | Aucun texte littéral dans le JSX ni dans aria-label, alt, title ou placeholder hors fichiers de tests. | 11 | Vitest (API ESLint) | CLAUDE.md §1 | `src/i18n/eslint-rules.test.ts` | 19/11/2026 |
| NR-T15 | Interface | Propriétés logiques (droite à gauche) | Aucune classe Tailwind physique (ml-, mr-, pl-, pr-, left-, right-, text-left, etc.) : uniquement les propriétés logiques. | 11 | Vitest (API ESLint) | CLAUDE.md §7 | `src/i18n/eslint-rules.test.ts` | 19/11/2026 |
| NR-T16 | Performance | Pages publiques sans cookie | Les pages /fr et /ar ne reçoivent aucun cookie, pour rester mises en cache. | 11 | Playwright | [rendering-strategy.md](rendering-strategy.md) §1 | `tests/e2e/i18n.spec.ts` | 19/11/2026 |
| NR-T17 | Internationalisation | Page introuvable localisée | Une adresse inconnue sous une langue valide renvoie 404 avec la page « introuvable » dans cette langue. | 11 | Playwright | [architecture.md](architecture.md) ADR-011 | `tests/e2e/i18n.spec.ts` | 19/11/2026 |

D’autres lignes seront ajoutées au fil des prompts : une par fonctionnalité livrée.
