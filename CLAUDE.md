# CLAUDE.md — Règles permanentes du projet Voiresto

## 1. Rôle et langue

- Le produit s'appelle « Voiresto » (anciennement « Nearesto », depuis le 3 décembre 2026). Les prompts et documents qui disent encore « Nearesto » désignent le même produit. Les identifiants techniques internes gardent « nearesto » (dossier, paquet, projet Supabase, cookies, préfixes) : ne pas les renommer sans décision explicite.
- Les identifiants du code (variables, fonctions, tables, colonnes) sont en anglais.
- Les commentaires et la documentation sont en français.
- Aucun texte d'interface n'est écrit en dur dans les composants : tout passe par les fichiers de traduction.

## 2. Stack imposée

- Next.js (App Router), React, TypeScript strict, Tailwind CSS.
- Supabase (PostgreSQL, PostGIS, Auth, Storage, Realtime, Edge Functions uniquement si c'est justifié), Zod, Serwist pour la PWA.
- GitHub et Vercel.
- Interdit : react-scripts (réservé à Create React App).
- Interdit : --force et --legacy-peer-deps, sauf après identification documentée d'un conflit précis.
- Interdit : toute nouvelle dépendance sans justification écrite, vérification de son existence réelle (npm view), contrôle de sa maintenance et de son poids.

## 3. Architecture des dossiers (obligatoire, à ne jamais contourner)

```text
nearesto/
  .claude/agents/               agents d'audit de sécurité
  .github/workflows/            intégration continue
  docs/                         architecture, sécurité, base de données, runbooks, matrice de non-régression
  docs/brand/                   charte (charte.md), images de référence, source/ (image et PDF du logo)
  public/                       icônes et ressources statiques
  scripts/                      scripts d'outillage (vérification des dépendances, des traductions, de l'environnement, brand/)
  supabase/
    migrations/                 migrations SQL versionnées et horodatées
    seed/                       données de départ (pays, géographie, tarifs)
    tests/                      tests pgTAP (RLS, contraintes, fonctions)
    config.toml
  src/
    app/
      [locale]/
        (public)/               accueil, recherche, restaurants/[slug], menus
        (auth)/                 connexion, inscription, vérification, mot de passe oublié
        (dashboard)/            espace restaurateur
        (admin)/                espace administrateur
      api/                      uniquement webhooks, tâches planifiées et API publiques en lecture
      sitemap.ts, robots.ts, manifest.ts
    features/<fonctionnalité>/
      components/  actions/  queries/  schemas/  services/  types/  __tests__/
    components/ui/              composants du design system
    components/brand/           composant Logo et ressources de marque
    components/layout/          en-tête, pied de page, navigation
    lib/
      supabase/ (client, server, admin)
      security/ (guards, safe-action, rate-limit, audit, logger)
      validation/  env/  payments/providers/  utils/
    i18n/  messages/ (fr, en, es, pt, ar)
    proxy ou middleware (selon la version de Next.js installée)
  tests/e2e/  tests/security/  tests/performance/
```

Règles : aucune logique métier dans src/app (les pages ne font qu'assembler des fonctionnalités) ; chaque fonctionnalité est autonome dans src/features ; aucune dépendance circulaire entre fonctionnalités.

## 4. Règles de code

- TypeScript strict, aucun "any" non justifié.
- Server Components par défaut. "use client" uniquement pour l'interactivité réelle, au niveau de la plus petite feuille possible.
- Composants réutilisables, validation Zod centralisée dans les schémas, gestion d'erreurs sécurisée.
- export const dynamic = 'force-dynamic' uniquement dans les routes privées ou réellement dynamiques, jamais globalement. Les pages publiques utilisent SSG ou ISR lorsque c'est possible.

## 5. Sécurité permanente (non négociable)

- Aucun secret dans le code. Tout est dans des variables d'environnement validées au démarrage. .env* est dans .gitignore, seul .env.example est versionné.
- La clé service_role n'est utilisée que dans src/lib/supabase/admin.ts (import "server-only"), uniquement dans les webhooks, les tâches planifiées et les opérations d'administration après contrôle des permissions. Deux exceptions documentées (docs/security.md, section 21.1, règle 6), toutes deux exécutées APRÈS la garde de propriété : les transitions de statut d'un restaurant (src/features/restaurants/services/restaurant-status.ts, phase 14) et l'enregistrement des photos par le serveur (src/features/restaurant-photos/services/photo-registry.ts, phase 29, constat F7). Toute nouvelle exception exige une décision écrite du propriétaire et une ligne dans docs/security.md.
- Toute table exposée a la RLS activée dès sa création. Sans politique, l'accès est refusé.
- Toute donnée venant du navigateur est non fiable : validation Zod côté serveur, vérification de l'identité et des autorisations sur CHAQUE action serveur, route API et page privée. Le middleware ne sert que de complément et n'est jamais l'unique protection.
- Côté serveur, utiliser auth.getUser() (jamais getSession() seul) pour authentifier.
- Requêtes paramétrées uniquement, jamais de SQL construit par concaténation.
- Les prix et montants sont calculés côté serveur, jamais lus depuis le navigateur.
- Les erreurs détaillées ne sont jamais renvoyées au client. Aucune donnée personnelle (e-mail, téléphone, position précise, mot de passe, jeton) dans les logs.
- Les opérations sensibles sont écrites dans audit_logs.

## 6. Tests de non-régression (non négociable)

- Chaque fonctionnalité livrée est accompagnée de ses tests : unitaires et composants (Vitest + Testing Library), parcours (Playwright), base de données et RLS (pgTAP via supabase test db).
- Avant de coder, exécute la suite complète pour établir l'état de référence. Après chaque modification, relance la suite complète.
- Interdit de supprimer ou d'affaiblir un test existant pour le faire passer, sauf justification écrite et validée par moi.
- Chaque bug corrigé reçoit un test qui échoue avant la correction et réussit après.
- Maintiens docs/non-regression-matrix.md : une ligne par fonctionnalité (exigence, fichiers de test, date).

## 7. Interface et design

- Mobile d'abord, puis tablette et ordinateur. Légèreté maximale (réseaux faibles). Interface compréhensible par une personne qui ne sait ni lire ni écrire : pictogrammes universels, grands boutons, peu de texte, couleurs porteuses de sens toujours doublées d'une icône.
- Charte officielle : le vert (couleur primaire) et l'or (couleur secondaire) du logo Voiresto, sur fond blanc. Les valeurs exactes sont dans docs/brand/charte.md, qui fait foi. La source du logo est l'image docs/brand/source/logo-voiresto.webp (il n'existe pas de fichier vectoriel) ; scripts/brand/build-logo.mjs en produit les variantes et les icônes.
- Toutes les couleurs, tailles de texte et rayons de bordure viennent exclusivement des jetons du design system. Aucune valeur arbitraire (pas de valeur entre crochets, pas de code hexadécimal dans les composants).
- Lisibilité renforcée (écrans en plein soleil) : contraste d'au moins 7:1 pour le texte courant, d'au moins 4,5:1 pour le grand texte et les éléments d'interface. Boutons principaux en vert 700 avec texte blanc.
- L'or n'est jamais une couleur de texte courant. Il sert aux filets, pastilles, fonds d'accent et pictogrammes. Le seul texte doré autorisé est en nuance or 900. Le texte sur fond vert est blanc ; le texte sur fond or est vert très foncé.
- Bouton WhatsApp : fond vert 700, texte blanc en gras, pictogramme WhatsApp blanc.
- Pas de thème sombre dans cette version.
- Le logo est toujours rendu par le composant Logo (src/components/brand/Logo.tsx). Il n'est jamais déformé, recoloré ni étiré. Les variantes en couleurs se posent sur fond blanc uniquement, la variante blanche sur fond vert 900. Les slogans « Découvrez • Savourez • Partagez » et « Votre guide culinaire en Afrique » ne figurent dans aucune image du logo : ils sont écrits en texte traduit à l'accueil.
- Typographie française : espace insécable avant « : », « ; », « ? », « ! » et « » », guillemets « », points de suspension « … », aucune faute d'orthographe, de grammaire ou de syntaxe dans les textes d'interface.

## 8. Méthode de travail

- Ne jamais générer toute l'application d'un coup. Suivre strictement l'ordre des prompts.
- Avant chaque étape : examiner les fichiers existants et les dépendances. Ne jamais supprimer ou écraser un fichier fonctionnel sans comprendre son rôle.
- Après chaque étape, exécuter : npm run lint, npx tsc --noEmit, la suite de tests, npm run build. Corriger tout problème avant de conclure.
- Ne jamais déclarer une fonctionnalité terminée sans l'avoir réellement testée. Si tu es bloqué ou si une information manque, arrête-toi et pose-moi la question au lieu de deviner. Ne jamais inventer l'API d'un prestataire externe ou des données officielles.
- Toute amélioration qui modifie un comportement du cahier des charges est d'abord proposée et expliquée.

## 9. Rapport de fin de phase (format obligatoire)

Fichiers créés ou modifiés ; fonctionnalités développées ; commandes exécutées ; tests écrits et résultats ; problèmes rencontrés ; tâches restantes.
