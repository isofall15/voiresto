# Audit de sécurité interne

- **Objet :** vérification, point par point et avec preuves, de la sécurité de Voiresto vue de l'intérieur (prompt 28).
- **Date :** 5 décembre 2026. **Mise à jour du 9 décembre 2026** : points 1 et 9 revérifiés (gitleaks, `npm audit`, `npm run check:dependencies`) ; `cross-spawn` corrigé.
- **Périmètre :** code du dépôt, base locale reconstruite à partir des migrations, application construite en mode production sur le poste. **Hors périmètre :** les réglages saisis dans les consoles de Supabase et de Vercel (voir « Limites de cet audit »).
- **Aucune valeur secrète ne figure dans ce document.**
- **Statuts :** *conforme* (rien à corriger), *corrigé* (écart trouvé et réparé, avec un test), *non applicable* (justifié), *en attente* (écart connu, correction datée).

## Synthèse

| N° | Point | Statut |
| --- | --- | --- |
| 1 | Secrets | Conforme |
| 2 | Base de données fermée | Conforme |
| 3 | Chaque utilisateur ne voit que ses données | Conforme, preuve complétée |
| 4 | Autorisations vérifiées côté serveur | Corrigé |
| 5 | Pages d'administration | Conforme |
| 6 | Service de connexion reconnu | Conforme |
| 7 | Tentatives, sessions, saisies, requêtes, fichiers | Conforme |
| 8 | En-têtes, CORS, prix, webhooks, erreurs, journaux | Corrigé |
| 9 | Dépendances | **Corrigé** le 9 décembre 2026 (`cross-spawn` 7.0.6 → 7.1.2) |
| 10 | Dépenses liées à l'IA | Non applicable |
| 11 | Séparation des bases | Conforme |
| 12 | OWASP Top 10 (édition 2025) | Passé en revue |
| 13 | Protections complémentaires | Conforme |

**Constats critiques ou élevés ouverts :** aucun. Le seul constat du 5 décembre, `cross-spawn` (point 9, outil de développement jamais exécuté par le site), a été corrigé le 9 décembre 2026.

## 1. Secrets — conforme

| Vérification | Résultat | Preuve |
| --- | --- | --- |
| Outil dédié, historique complet | Gitleaks 8.30.1, version officielle (dépôt `gitleaks/gitleaks`, empreinte SHA-256 de l'archive vérifiée) : 70 commits, environ 15 Mo, 32 alertes (revérifié le 9 décembre 2026 : mêmes 32 alertes, toutes dans des fichiers de test) | `gitleaks git --redact=100 --log-opts=--all` |
| Fichiers de travail (suivis ou non) | 32 alertes le 5 décembre ; **35 le 9 décembre 2026**. Toutes sont dans des fichiers de test, avec des marqueurs de valeurs inventées (« essai », « test »…), sauf une : un nom de fichier de journal (`serveur-3200.log`) de `scripts/security/attack-setup.mjs`, pris pour une clé (faux positif) | `gitleaks dir` sur une copie de ces fichiers |
| Examen des alertes | Toutes du type « clé générique », toutes dans des fichiers de test, toutes sur des valeurs inventées (préfixe `essai`, mots de passe d'essai) : **aucune fuite** | Relecture alerte par alerte |
| Valeurs réelles de `.env.local` dans l'historique | Aucune valeur secrète. Seules des adresses locales ou publiques y figurent | Recherche de chaque valeur dans `git log -p --all` |
| Fichiers sensibles suivis | Seul `.env.example` (sans valeur secrète) ; aucun fichier de clé ni de certificat, aujourd'hui ou dans le passé | `.gitignore`, `tests/security/repository-hygiene.test.ts` |
| Contrôles permanents | Analyse de l'historique en intégration continue ; aucun secret dans le code envoyé au navigateur | `npm run scan:secrets`, `tests/security/secret-scanner.test.ts`, `tests/security/client-bundle.test.ts`, `npm run test:build-output` |

**Clés à régénérer : aucune.**

## 2. Base de données fermée — conforme

| Vérification | Résultat | Preuve |
| --- | --- | --- |
| Vérificateurs Supabase | Sécurité (niveau « information ») et performance (niveau « avertissement ») : aucun problème | `supabase db advisors --type security --level info`, `--type performance --level warn` ; `supabase/tests/database/23-advisors.test.sql` |
| RLS | Les 29 tables du schéma public ont la RLS activée et forcée | `01-rls-everywhere.test.sql`, `22-rls-posture.test.sql` |
| Privilèges minimaux | Un visiteur n'a que des droits de lecture ; les écritures d'un compte connecté sont accordées colonne par colonne | `06-privileges.test.sql` |
| Politiques d'écriture ouvertes | Aucune politique d'écriture « toujours vraie », aucune écriture pour un visiteur, dans `public` comme dans le stockage | `22-rls-posture.test.sql` |
| Fonctions appelables | Liste fermée ; aucune n'est ouverte à « PUBLIC » ; chaque fonction à privilèges fixe un chemin de recherche vide et vérifie elle-même les permissions | `22-rls-posture.test.sql`, `34-admin-space.test.sql` à `36-platform-administration.test.sql` |
| Espaces de fichiers | Trois, tous privés, avec taille et types imposés (images de 5 Mo au plus ; bannières de 512 Ko au plus) | `19-rls-storage.test.sql` |
| Schéma et fonctions | Aucune erreur | `npm run db:lint` |

## 3. Isolation entre restaurateurs — conforme, preuve complétée

Les politiques étaient déjà testées domaine par domaine (`14` à `21` dans `supabase/tests/database/`). Il manquait la preuve que **rien n'avait été oublié**.

**Ajout :** `supabase/tests/database/41-owner-isolation.test.sql` (234 vérifications).

- 18 ressources qui ont un propriétaire (tables et fichiers) : un autre restaurateur et un visiteur ne lisent rien, alors que la donnée existe et que son propriétaire la lit.
- Toutes les écritures (créer, modifier, supprimer) sur les données d'un autre sont refusées ; chaque requête d'essai est d'abord prouvée valable, pour qu'un refus vienne bien des droits.
- Références croisées (ranger son plat dans la catégorie d'un autre, pointer son fichier) : refusées.
- Les 15 fonctions d'administration, appelées par un restaurateur sur les données d'un autre : aucun effet, aucune donnée.
- Exhaustivité : le test échoue si une table, une vue, un espace de fichiers ou une fonction appelable apparaît sans être classé.
- Contre-épreuve : une politique volontairement ouverte sur les paiements, dans une transaction annulée, fait échouer le test.

## 4. Autorisations côté serveur — corrigé

**Ajout :** `scripts/check-guards.mjs` (`npm run check:guards`) lit le code avec le compilateur TypeScript et dresse l'inventaire des pages privées et des actions serveur. `tests/security/guards.test.ts` échoue si l'une d'elles n'est pas protégée.

| Élément | Résultat |
| --- | --- |
| Pages et gabarits privés | 38, tous gardés après correction |
| Actions serveur | 71, toutes enveloppées par `safeAction` avec un droit d'accès déclaré |
| Actions sans compte | Liste fermée de 8 (inscription, connexion, vérification, mot de passe oublié, déconnexion) |
| Routes API | Enveloppées par `safeRoute`, secret de la tâche planifiée ou signature du webhook : `tests/security/server-validation.test.ts` |

**Écart trouvé et corrigé :** la page de contrôle de la géographie n'appelait aucune garde. Elle n'existe qu'en environnement local (« introuvable » ailleurs) et son gabarit était déjà protégé : gravité faible. Elle appelle désormais `requireUserOrRedirect` (`src/app/[locale]/(dashboard)/dashboard/geography-check/page.tsx`).

## 5. Pages d'administration — conforme

- Chaque page de la console appelle `requireAdminOrRedirect` avec sa permission précise ; seuls le gabarit et l'accueil n'en ont pas (`tests/security/guards.test.ts`).
- Le second facteur (TOTP) est exigé par `requireAdmin`, par `requireRole` pour l'administration et par `requirePermission` (`src/lib/security/guards.ts`, `src/lib/security/__tests__/admin-guards.test.ts`). La base applique sa propre règle (`34-admin-space.test.sql`).
- La dispense `ADMIN_MFA_DISABLED` n'est acceptée qu'en local ; ailleurs, le démarrage échoue (`src/lib/env/schema.ts`, `src/lib/env/safety.ts`).
- Parcours : `tests/e2e/admin.spec.ts`.

## 6. Service de connexion — conforme

- Supabase Auth seul. Aucune bibliothèque d'authentification ni de hachage de mot de passe dans le projet ; aucune colonne de mot de passe dans le schéma public.
- Le serveur authentifie avec `auth.getUser()` (`src/lib/security/guards.ts`).
- Un seul appel à `getSession()` (`src/features/auth/actions/reset-password.ts`) : il ne sert pas à authentifier, mais à transmettre au navigateur une session que le service vient de valider.

## 7. Tentatives, sessions, saisies, requêtes, fichiers — conforme

| Sujet | Mesure | Preuve |
| --- | --- | --- |
| Tentatives de connexion | 5 par 15 minutes par couple adresse e-mail et adresse IP, 30 par adresse IP ; limiteur en panne : refus | `src/lib/security/rate-limit.ts`, `rate-limit.test.ts`, `tests/e2e/auth-login.spec.ts` |
| Autres limites | Code, renvoi, inscription, mot de passe oublié, téléversement, recherche | [security.md](../security.md) §9 |
| Sessions | Inactivité de 7 jours (restaurateur) ou 30 minutes (administrateur), durée absolue de 30 jours, rotation des jetons, cookies `httpOnly` | `session-activity.test.ts`, `src/__tests__/proxy-sessions.test.ts` |
| Saisies | Schémas Zod stricts, vérifiés par le serveur à chaque action et route | `safe-action.test.ts`, `safe-route.test.ts`, `tests/security/server-validation.test.ts` |
| Requêtes SQL | Aucune requête construite par texte dans les 44 migrations (recherche de `execute` suivi d'un texte). Les trois filtres de recherche de l'administration passent par `sanitizeSearch`, qui retire les caractères de syntaxe | `src/features/admin/__tests__/search.test.ts` |
| Fichiers | Type lu dans les premiers octets (jamais l'extension), poids, dimensions ; limites répétées par le stockage | `src/lib/validation/image-file.ts`, `src/features/restaurant-photos/__tests__/photo-files.test.ts`, `register-photo.test.ts` |

## 8. En-têtes, CORS, prix, webhooks, erreurs, journaux — corrigé

| Sujet | Mesure | Preuve |
| --- | --- | --- |
| En-têtes de sécurité | CSP, HSTS, anti-encadrement, `nosniff`, référent, permissions | `tests/e2e/security-headers.spec.ts`, `tests/e2e/csp-console.spec.ts` |
| CORS | Aucune ouverture ; origine étrangère refusée | `src/lib/security/__tests__/csrf-cors.test.ts`, parcours ci-dessus |
| Prix | Le navigateur n'envoie aucun montant ; la base calcule, et refuse une version de prix fermée ou d'une autre devise | `start-payment-action.test.ts`, `32-payments-processing.test.sql` |
| Webhooks | Signature, horodatage, corps intact, événement unique | `webhook-route.test.ts`, `saaspay-webhook.test.ts` |
| Erreurs détaillées | Code générique et identifiant de suivi, jamais le message ni la trace | `safe-action.test.ts`, `src/lib/security/__tests__/errors.test.ts` |
| Journaux | Expurgation par nom de champ et par forme de la valeur ; `console` interdit hors du journaliseur | `logger.test.ts`, `redact.test.ts`, `tests/security/dev-logging.test.ts` |

**Écart trouvé et corrigé :** le journal du vrai serveur n'était relu que par les parcours de connexion. **Ajout :** à la fin de toute exécution des parcours, il est relu en entier ; une adresse e-mail, un numéro de téléphone, une adresse IP, une position précise, un jeton ou un secret fait échouer l'exécution (`tests/e2e/helpers/server-log-teardown.ts`, `personal-data.ts`, `tests/security/server-logs.test.ts`). Le message ne cite jamais la valeur trouvée.

## 9. Dépendances — corrigé

**Ajout :** `scripts/verify-dependencies.mjs` (`npm run check:dependencies`) contrôle, pour chaque dépendance directe, son existence au registre npm, son âge, ses téléchargements, son éditeur et son empreinte, puis la provenance de tous les paquets du verrou. Il est exécuté par l'intégration continue, avec `npm audit --audit-level=high` (que [security.md](../security.md) annonçait mais qui manquait).

| Vérification | Résultat au 9 décembre 2026 |
| --- | --- |
| Dépendances directes | 36 contrôlées, aucun écart ; un avertissement : `eslint` 9.39.5 est signalé comme déprécié |
| `package-lock.json` | Tous les paquets viennent du registre officiel, avec empreinte |
| `npm audit --omit=dev` (ce qui est mis en ligne) | **0 faille** |
| `npm audit` (outils compris) | **0 critique, 0 élevée**, 11 modérées (outils de développement, [dependencies.md](../dependencies.md) §7) ; le 5 décembre : 1 critique |

**Corrigé le 9 décembre 2026 — critique :** `cross-spawn` (apporté par `eslint`, outil de développement ; jamais exécuté par le site) est passé de 7.0.6 à **7.1.2**, dans `package-lock.json` seulement (3 lignes ; `package.json` inchangé ; pas de `--force`). Les versions corrigées dataient des 28 et 29 novembre : le délai de sept jours du projet (`.npmrc`) était respecté. Vérifié : même éditeur et même dépôt que la 7.0.6, mêmes dépendances, trois failles Windows documentées par des avis publics. Preuves : `npm ci` puis `npm run check` verts, `npm run check:dependencies` 0 écart, `npm audit` 0 critique et 0 élevée. Test de régression : l'étape « Audit des dépendances » de l'intégration continue (`npm audit --audit-level=high`), qui échouait avant la mise à jour et réussit maintenant.

**Modérées (acceptées) :** outils de développement seulement ([dependencies.md](../dependencies.md) §7).

## 10. Dépenses liées à l'IA — non applicable

Aucune fonctionnalité d'IA, aucune clé ni aucun appel à un service d'IA dans `src/`, `scripts/`, `package.json`, `package-lock.json` et `.env.example`. La seule mention est une ligne **commentée** du fichier de configuration local de Supabase, générée par l'outil.

Si une fonctionnalité d'IA est ajoutée un jour, elle devra imposer un quota par utilisateur, un plafond global de dépense et une coupure automatique.

**À faire par le propriétaire :** fixer une limite de dépense mensuelle dans la console du fournisseur d'IA utilisé pour Claude Code.

## 11. Séparation des bases — conforme

- Trois environnements : local (sur le poste), préproduction et production (projets Supabase distincts).
- Garde-fou avant chaque test : les tests refusent de viser la production (`scripts/assert-safe-env.mjs`, `src/lib/env/safety.ts`, `scripts/__tests__/assert-safe-env.test.ts`, `src/lib/env/__tests__/safety.test.ts`).
- Les parcours refusent toute base non locale (`tests/e2e/helpers/local-stack.ts`, `tests/security/e2e-environment.test.ts`).
- Les données de test sont inventées ; aucune donnée de production n'entre dans le dépôt.
- **Réserve :** la préproduction n'a pas les migrations des dernières phases. À remettre à niveau avant de s'en servir pour un essai (dont les attaques d'agents indépendants).

## 12. OWASP Top 10, édition 2025

Édition vérifiée le 5 décembre 2026 sur <https://top10.owasp.org/2025/>.

| Catégorie | Contrôles du projet | Tests | Reste à surveiller |
| --- | --- | --- | --- |
| A01 Contrôle d'accès défaillant | RLS, gardes sur chaque page, action et route, propriété lue en base ; appels serveur sortants vers des adresses fixées par le serveur (SSRF) | `41-owner-isolation.test.sql`, `guards.test.ts`, `15` à `21` | — |
| A02 Mauvaise configuration | En-têtes, CSP, CORS fermé, variables validées au démarrage, environnements séparés | `security-headers.spec.ts`, `startup-validation.test.ts`, `23-advisors.test.sql` | Réglages des consoles hébergées (non vus par les tests) |
| A03 Défaillances de la chaîne d'approvisionnement | Versions exactes, délai de sept jours, verrou, actions GitHub figées, contrôle des éditeurs, audit | `dependencies.test.ts`, `ci-workflow.test.ts` | Aucun (`cross-spawn` corrigé le 9 décembre 2026) |
| A04 Défaillances cryptographiques | HTTPS et HSTS, mots de passe confiés à Supabase Auth, condensés et signatures HMAC-SHA256, comparaisons en temps constant | `signed-value.test.ts`, `cron-auth.test.ts`, `webhook-route.test.ts` | — |
| A05 Injection | Requêtes paramétrées, Zod, aucun HTML brut | `design-rules.test.ts`, `json-ld.test.ts`, `search.test.ts` | `'unsafe-inline'` pour les scripts des pages publiques ([security.md](../security.md) §12.1) |
| A06 Conception non sécurisée | Modèle de menaces, refus par défaut, limitation de débit, paiements rejouables sans double effet | `rate-limit.test.ts`, `32-payments-processing.test.sql` | — |
| A07 Défaillances d'authentification | Supabase Auth, second facteur pour l'administration, limites de tentatives, réponses identiques que le compte existe ou non, sessions qui expirent | `auth-login.spec.ts`, `auth-password-reset.spec.ts`, `proxy-sessions.test.ts` | Jeton de rafraîchissement volé ([security.md](../security.md) §8.5) |
| A08 Intégrité des logiciels et des données | Webhooks signés, valeurs signées par le serveur, journal d'audit en ajout seul, service worker construit avec le site | `webhook-route.test.ts`, `12-audit-and-platform.test.sql` | — |
| A09 Journalisation et alertes | Journaux structurés et expurgés, `audit_logs` | `server-logs.test.ts`, `audit.test.ts`, `21-rls-audit-and-notifications.test.sql` | **Aucune alerte automatique** en cas d'activité suspecte |
| A10 Gestion des situations exceptionnelles | Refus par défaut quand un service manque, délais bornés sur les appels aux services tiers (limiteur, Turnstile, SasPay, e-mails, photo de partage), erreurs génériques, traitement des paiements rejouable | `safe-action.test.ts`, `errors.test.ts`, `rate-limit.test.ts`, `webhook-route.test.ts`, `smtp-transport.test.ts` | — |

## 13. Protections complémentaires — conforme

| Menace | Mesure | Preuve |
| --- | --- | --- |
| XSS | Aucun `dangerouslySetInnerHTML`, `innerHTML` ni `eval` dans le code ; données structurées neutralisées ; CSP | `src/components/ui/__tests__/design-rules.test.ts`, `src/features/seo/__tests__/json-ld.test.ts` |
| CSRF | Contrôle d'origine des actions et des routes qui modifient | `csrf-cors.test.ts` |
| Injection | Point 7 | — |
| SSRF | Appels sortants du serveur : Supabase, Upstash, SMTP (adresses de configuration), Turnstile et SasPay (adresses fixes, sans suivre les redirections pour SasPay), photo de partage (adresse signée par le serveur). Images optimisées : seul le stockage public Supabase du projet est admis | `src/lib/security/turnstile.ts`, `src/lib/payments/providers/saaspay.ts`, `src/lib/utils/image-hosts.ts` |
| Téléversements | Point 7 ; emplacement signé par le serveur, dossier du restaurant imposé | `photo-files.test.ts`, `19-rls-storage.test.sql` |
| Redirections ouvertes | Adresse de retour sur liste blanche ; adresse de paiement contrôlée (chemin du site, même origine ou HTTPS) | `return-to.test.ts`, `sign-in-actions.test.ts`, `redirect-url.test.ts` |
| Journal des opérations sensibles | `audit_logs`, refus compris, en ajout seul | `audit.test.ts`, `12-audit-and-platform.test.sql` |

## Risques résiduels (aucun critique ni élevé)

| Gravité | Risque | Suite proposée |
| --- | --- | --- |
| Moyenne | Aucune alerte automatique sur les motifs suspects (échecs de signature, pics de refus, création d'administrateur) | Surveillance à prévoir avec l'exploitation |
| Moyenne | Les limites de tentatives de l'application ne couvrent pas un appel direct à l'interface de Supabase Auth, soumis aux seules limites de Supabase | Vérifier les limites et les règles de mot de passe dans la console Supabase de production |
| Moyenne | Un jeton de rafraîchissement volé échappe à la politique d'expiration de l'application | Réglages de session de Supabase (offre payante) |
| Faible | `'unsafe-inline'` pour les scripts des pages publiques (choix imposé par le rendu statique) | Revoir quand l'intégrité des sous-ressources de Next.js sera stable |
| Faible | L'adresse de paiement renvoyée par le prestataire peut être n'importe quel site en HTTPS | Elle ne vient jamais de l'utilisateur ; restreindre au domaine du prestataire une fois SasPay activé |

## Limites de cet audit

- Les réglages faits à la main dans les consoles de Supabase et de Vercel (mot de passe minimal, limites d'Auth, sauvegardes, variables) **n'ont pas été revérifiés** : le fichier `supabase/config.toml` ne décrit que la base locale.
- Aucune attaque n'a été menée contre le site en ligne.
- Un audit interne, par l'auteur du code, ne remplace pas un regard neuf : les attaques par des agents indépendants sont prévues par [security.md](../security.md) §19.

## Résultats des contrôles au 5 décembre 2026

| Contrôle | Résultat |
| --- | --- |
| `npm run check` (secrets, style, types, traductions, tests, build, base) | Réussi : 4 698 tests unitaires et de composants, 13 contrôles de la sortie du build, 152 tests contre la base locale, 3 321 vérifications pgTAP |
| `npm run test:e2e -- --workers=1` | 688 réussis, 4 ignorés, aucun échec ; journal du serveur relu (400 lignes) : aucune donnée personnelle |
| `npm run check:guards` | 38 pages et gabarits privés, 71 actions : aucune sans protection |
| `npm run check:dependencies` | 36 dépendances, aucun écart, un avertissement |
| `npm audit` | 9 décembre 2026 : 0 critique, 0 élevée, 11 modérées (outils de développement), 0 en production ; le 5 décembre : échec dû à `cross-spawn`, corrigé |

Un parcours d'accessibilité instable a été trouvé pendant ces contrôles (titre de l'onglet absent environ 0,3 seconde après une navigation sans rechargement) : voir la table des adaptations de [non-regression-matrix.md](../non-regression-matrix.md).

## Pour refaire l'audit

```text
npm run scan:secrets
npm run check:guards
npm run check:dependencies
npm audit
npm run test:db
npm test
npm run test:e2e -- --workers=1
```
