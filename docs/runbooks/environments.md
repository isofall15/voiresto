# Environnements : local, préproduction, production

- **Statut :** mis en place en phase 5 (Supabase et environnements).
- **Date :** 19 novembre 2026.
- **Documents liés :** [email.md](email.md), [../architecture.md](../architecture.md) (section 4 et ADR-002), [../security.md](../security.md) (sections 7 et 8), [../dependencies.md](../dependencies.md).

## 1. Principe

Nearesto fonctionne dans **trois environnements strictement séparés**. Chacun a **son propre projet Supabase** et **ses propres variables** ; aucune donnée ni aucune clé ne passe de l'un à l'autre. Les migrations (`supabase/migrations`) sont appliquées de la même façon partout.

| Environnement | `APP_ENV` | Base de données | Où vivent les variables | Quand l'utiliser |
| --- | --- | --- | --- | --- |
| Local et tests | `local` | Pile Supabase locale (Docker, ports `544xx`) | `.env.local`, jamais versionné | Développement, tests unitaires, de base de données et de parcours |
| Préproduction | `staging` | Projet Supabase de préproduction, distinct de la production | Variables Vercel, portée « Preview » | Branches, pull requests, essais avec de vrais services (SMTP, paiement en mode test) |
| Production | `production` | Projet Supabase de production | Variables Vercel, portée « Production » | Le site en ligne |

Ce que cela interdit, et que le code vérifie (voir la section 4) : qu'un test touche la production, que la préproduction pointe vers la production, qu'un déploiement utilise la base locale.

## 2. Variables d'environnement

Le modèle est `.env.example` (noms seulement, aucune valeur). Toutes les variables sont validées par Zod **au démarrage** : si l'une manque ou est invalide, `npm run dev`, `npm run build` et `npm run start` s'arrêtent avec un message qui cite la variable en cause, **jamais sa valeur**.

| Variable | Visibilité | Rôle | Règle de validation |
| --- | --- | --- | --- |
| `APP_ENV` | Serveur | Environnement déclaré (`local`, `staging`, `production`). `NODE_ENV` vaut `production` en préproduction comme en production : seule cette variable les distingue | L'une des trois valeurs |
| `NEXT_PUBLIC_SITE_URL` | **Publique** | Adresse du site | URL http ou https en local ; **https obligatoire** en préproduction et en production (refusée au démarrage sinon, phase 30) |
| `NEXT_PUBLIC_SUPABASE_URL` | **Publique** | Adresse de l'API du projet Supabase de l'environnement | URL http ou https |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Publique** | Clé publique (rôle `anon`). Sa sécurité repose sur la RLS | 20 caractères au moins ; refusée si c'est une clé secrète |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** | Clé secrète qui contourne la RLS (`src/lib/supabase/admin.ts` uniquement) | 20 caractères au moins ; refusée si c'est la clé publique |
| `PRODUCTION_SUPABASE_URLS` | Serveur | Adresses des projets Supabase de **production**, séparées par des virgules, déclarées dans **tous** les environnements : c'est la base du garde-fou | Liste d'URL (peut être vide tant que la production n'existe pas) |
| `UPSTASH_REDIS_REST_URL` | **Secret** | Service de limitation de débit | URL https |
| `UPSTASH_REDIS_REST_TOKEN` | **Secret** | Jeton du service de limitation de débit | 20 caractères au moins |
| `CRON_SECRET` | **Secret** | Authentifie les appels de la tâche planifiée `/api/cron/expire-subscriptions` : Vercel l'envoie dans `Authorization: Bearer …` ([cron.md](cron.md)) | 32 caractères au moins |
| `SECURITY_HMAC_KEY` | **Secret** | Clé de condensation des adresses IP et des clés de limitation | 32 caractères au moins |
| `SESSION_MAX_AGE_DAYS` | Serveur | Durée absolue maximale d’une session, en jours : comptée depuis la connexion, jamais prolongée par l’activité (politique de [../security.md](../security.md), section 8) | Facultative : entier de 1 à 365 ; 30 par défaut |
| `ADMIN_MFA_DISABLED` | Serveur | Dispense les administrateurs du second facteur sur un poste de développement ([admin-bootstrap.md](admin-bootstrap.md)) | `true` ou `false`, facultative ; `true` **refusée** hors `APP_ENV=local` |
| `PASSWORD_RESET_MIN_INTERVAL_SECONDS` | Serveur | Délai minimal entre deux envois du code « mot de passe oublié » pour une même adresse e-mail, en secondes (politique de [../security.md](../security.md), section 6.3). Les tests de parcours le réduisent à 2 secondes (`playwright.config.ts`) | Facultative : entier de 1 à 3600 ; 60 par défaut |
| `TURNSTILE_SITE_KEY` | Serveur | Clé du widget Cloudflare Turnstile. Publique par nature, mais transmise par le serveur au moment du défi (jamais écrite dans le code envoyé à tous) | Facultative, **avec** la suivante : 10 caractères au moins, sans espace |
| `TURNSTILE_SECRET_KEY` | **Secret** | Clé secrète de validation des jetons du défi (appel de l’application à Cloudflare, jamais le navigateur) | Facultative, **avec** la précédente : 10 caractères au moins, sans espace ; refusée si une variable `NEXT_PUBLIC_` la reprend |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | Serveur | E-mails de notification de l'application (rappels, expiration), par SMTP. Facultatifs, **ensemble** : sans eux, aucun e-mail ne part ([email.md](email.md), section 4) | Nom d'hôte sans schéma ni chemin ; port 1 à 65535 ; adresse d'expéditeur seule |
| `SMTP_SECURE` | Serveur | `true` (TLS dès la connexion) ou `false` (STARTTLS) ; absente : `true` si le port est 465 | `true` ou `false` |
| `SMTP_USER`, `SMTP_PASSWORD` | `SMTP_PASSWORD` : **Secret** | Compte du serveur SMTP, **ensemble** (un serveur de test local n'en demande pas) | Aucun caractère de contrôle ; 256 caractères au plus |
| `ALERT_EMAIL_TO` | Serveur (adresse personnelle : jamais journalisée) | Destinataires des alertes d'exploitation par e-mail (phase 31, [supervision.md](supervision.md)). Facultative : sans elle, aucune alerte n'est envoyée et les erreurs restent dans les journaux. **Exige** `SMTP_HOST`, `SMTP_PORT` et `SMTP_FROM` | Une à trois adresses e-mail séparées par des virgules ; 400 caractères au plus |

Règles de sécurité appliquées par le code :

- **Les secrets n'ont jamais le préfixe `NEXT_PUBLIC_`** (il publierait la valeur dans le navigateur). La validation refuse toute variable `NEXT_PUBLIC_` dont le nom évoque un secret (`SECRET`, `SERVICE_ROLE`, `TOKEN`, `PASSWORD`, `HMAC`, `CRON`, `PRIVATE`, `API_KEY`, `ACCESS_KEY`) et toute variable publique qui recopie la valeur d'un secret serveur.
- `src/lib/env/server.ts` (secrets, `import 'server-only'`) et `src/lib/supabase/admin.ts` ne peuvent être importés ni depuis `src/components/`, ni depuis un fichier `"use client"` : une règle ESLint le refuse. `server-only` fait en plus échouer le build si l'un d'eux atteint le navigateur.
- `src/lib/env/client.ts` ne lit que les trois variables `NEXT_PUBLIC_` strictement nécessaires.
- Un test scanne le bundle client après le build : il échoue si le mot `service_role`, le nom d'un secret, une clé secrète Supabase ou la valeur d'un secret y apparaît.
- Aucun secret dans le dépôt : `.env*` est ignoré par Git (seul `.env.example` est versionné), et l'historique Git a été analysé (voir la section 8).

### Poids dans le navigateur (mesuré le 19 novembre 2026)

Nearesto vise des réseaux faibles : ce que le navigateur télécharge compte. Mesures faites sur un build de production, en octets compressés (gzip), pour une page qui importerait chaque élément :

| Élément livré au navigateur | Poids (gzip) | Décision |
| --- | --- | --- |
| Validation de l'environnement avec Zod complet | 31 Ko | Écarté |
| Validation avec `zod/mini` | 16,5 Ko | Écarté |
| **Validation côté serveur seulement** (retenu) | **0 Ko** | `client.ts` valide à l'import côté serveur (rendu, actions) ; dans le navigateur, les valeurs ont déjà été validées au démarrage et au build, puis insérées dans le code. Next.js remplace `typeof window` à la compilation : la validation et Zod disparaissent du code navigateur |
| **Client Supabase du navigateur** (`@supabase/supabase-js`, authentification, Realtime, Storage) | **environ 100 Ko** | À n'utiliser que là où l'interactivité l'exige (Realtime, par exemple). Les lectures et écritures courantes passent par des composants serveur et des actions serveur, qui n'envoient rien de cette bibliothèque au navigateur |

Un test (`tests/security/client-bundle.test.ts`) échoue si la validation Zod revient dans le code du navigateur.

## 3. Environnement local et tests

### Prérequis

- **Docker Desktop démarré.** La pile Supabase locale tourne dans des conteneurs. Sur un poste modeste, Docker n'alloue souvent que 4 Go de mémoire : c'est pourquoi Studio et pg_meta sont désactivés par défaut dans `supabase/config.toml`.
- Node 26 (`.nvmrc`) et `npm ci`.

### Premier démarrage

```bash
npm run db:start    # démarre la pile locale (Auth, base, API, Storage, Realtime, courrier de test)
npm run db:env      # écrit .env.local à partir de la pile (refuse d'écraser un fichier existant)
npm run db:types    # génère src/lib/supabase/database.types.ts
npm run dev
```

Le **premier** `db:start` télécharge les images (plusieurs Go) et initialise la base : compter plusieurs minutes (le délai d'attente de la base est réglé à cinq minutes dans `config.toml`). Les démarrages suivants prennent environ une minute.

### Commandes utiles

| Commande | Effet |
| --- | --- |
| `npm run db:start` / `db:stop` | Démarre / arrête la pile locale |
| `npm run db:status` | Affiche les adresses et l'état |
| `npm run db:reset` | Recrée la base locale (migrations puis données de `supabase/seed/`) ; protégé par le garde-fou |
| `npm run db:env` | Écrit `.env.local` (`--force` le remplace en gardant une copie `.env.local.bak`) |
| `npm run db:types` | Régénère les types de la base (à faire après chaque migration) |
| `npm run db:lint` | Vérificateur de la base (`supabase db lint`, schémas `public` et `private`) : échoue au moindre avertissement |
| `npm run test:supabase` | Tests contre la pile Supabase locale : connexion, parcours du code à six chiffres et insertions simultanées dans une même catégorie de menus (limite de quinze) |
| `npm run test:db` | **Recrée la base de zéro** (`supabase db reset` : migrations puis données de départ), puis lance les tests pgTAP (`supabase/tests/database/`). Une erreur de **connexion** passagère (poste chargé) est rejouée au plus deux fois ; un vrai échec de test ne l'est jamais |
| `npm run test:db:fast` | Tests pgTAP sans recréation de la base (itération rapide) |

### Ports : plage `544xx`

Nearesto n'utilise **pas** les ports par défaut de Supabase (`543xx`). Un autre projet Supabase local sur le même poste les occupe souvent, et deux piles ne peuvent pas les partager.

| Service | Adresse locale |
| --- | --- |
| API (Kong) | `http://127.0.0.1:54421` |
| Base PostgreSQL | `127.0.0.1:54422` |
| Base fantôme (`db diff`) | `127.0.0.1:54420` |
| Courrier de test (Mailpit) | `http://127.0.0.1:54424` |
| Studio (désactivé par défaut) | `http://127.0.0.1:54423` |

Les clés fournies par la pile locale (`supabase status`) sont des **clés de démonstration valables uniquement en local**. Elles ne sont écrites que dans `.env.local` (ignoré par Git) et ne doivent jamais être versionnées.

### Garde-fou des tests

Tous les scripts de test lancent d'abord `scripts/assert-safe-env.mjs` (voir la section 4). Les tests de connexion refusent en plus toute adresse qui n'est pas locale, parce qu'ils créent et suppriment des utilisateurs.

### Dépannage

| Symptôme | Cause et remède |
| --- | --- |
| `failed to connect to the docker API` | Docker Desktop n'est pas démarré : le lancer et attendre que le moteur soit prêt |
| `port is already allocated` | Un autre programme occupe un port `544xx` : l'arrêter, ou changer les ports dans `supabase/config.toml` |
| `ProjectLifecycleLockBusyError` | Une commande `supabase` précédente est restée en cours : fermer le processus `supabase.exe` resté ouvert, puis relancer |
| `HealthCheckTimeoutError` au premier démarrage | Poste lent ou mémoire insuffisante : relancer `npm run db:start` (les images et la base sont alors en cache) ; fermer les autres piles Supabase |
| Le démarrage de Next.js s'arrête sur « Configuration d'environnement invalide » | Corriger les variables citées, ou relancer `npm run db:env` |
| `Garde-fou d'environnement : ARRÊT` | Les tests visaient une base de production : vérifier `NEXT_PUBLIC_SUPABASE_URL`, `APP_ENV` et `.env.local` |
| Les tests de parcours (Playwright) échouent au hasard : réponses 504 du service d’authentification (« context deadline exceeded » dans `docker logs supabase_auth_<projet>`), attentes de plus de 30 secondes, première inscription très lente | Poste portable ralenti, pas un défaut de l’application : le service d’authentification local met fin à toute requête de plus de 10 secondes, et la machine virtuelle de Docker manque de temps de calcul. Trois causes constatées le 20/11/2026. **(1)** La *veille moderne* de Windows (écran éteint ; événement 506 du journal Kernel-Power) ralentit ou gèle toute la pile locale : de 10 à 47 secondes par inscription, et une pause de 14 minutes entre deux exécutions ; garder le poste éveillé pendant les tests. **(2)** Enregistrer une trace Playwright pendant tous les tests (captures d’écran en continu, un fichier par image) fait dépasser un cœur au navigateur, au processus de test et à l’observateur de fichiers de l’éditeur : la configuration ne trace donc qu’à la nouvelle tentative ; pour diagnostiquer un échec, lancer `npx playwright test --trace=retain-on-failure`. **(3)** D’autres programmes gourmands (navigateur, antivirus, mise à jour d’Office) : les fermer pendant les tests. Les tests rejouent un envoi refusé par ce délai (`tests/e2e/helpers/signup-flow.ts` : trois essais, 90 secondes d’attente au plus) et le disent dans leur sortie (« inscription rejouée ») |
| Les formulaires de pays affichent « Choisissez un pays » alors que le pays est sélectionné (page de contrôle de la géographie, assistant de création, recherche manuelle), et les parcours Playwright correspondants échouent par dizaines | Le cache de données de Next.js (`.next/cache/fetch-cache`) a gardé d’anciennes listes de pays après une remise à zéro de la base (`db reset`, `npm run test:db`) : leurs identifiants n’existent plus. Ce n’est pas un défaut de l’application (constaté le 23/11/2026, 18 échecs). Remède avant les parcours : `Remove-Item -Recurse -Force .next` puis `npm run build`. |
| Le build Vercel échoue en 20 à 45 secondes à l'étape « Running TypeScript » avec `Cannot find module './tests/…'`, alors que `npm run build` réussit en local | `.vercelignore` retire `docs/`, `prompts/`, `tests/` et `.github/` du build Vercel (constaté sur des déploiements lancés par Git) : un fichier gardé ne peut rien importer de ces dossiers. Cas du 01/12/2026 : `playwright.config.ts`, lu par `tsc` parce que `tsconfig.json` inclut `**/*.ts`, importait `tests/e2e/helpers/cron-secret.ts` et `payment-secret.ts` (phases 18 et 19). Remède : ajouter le fichier fautif à `.vercelignore` (fait pour `playwright.config.ts`) ou ne plus importer depuis un dossier retiré. Le test `tests/security/vercel-ignore.test.ts` le détecte avant la poussée. Pour reproduire le build : copier les fichiers suivis moins ceux que `git ls-files -c -i --exclude-from=.vercelignore` liste, puis `npm ci` et `npm run build` |

## 4. Le garde-fou : règles et exemples

Les règles sont écrites une seule fois dans `src/lib/env/safety.ts`, utilisées par le démarrage de l'application (`next.config.ts`), par `scripts/assert-safe-env.mjs` et par les tests.

| Règle | Exemple refusé |
| --- | --- |
| Les tests ne ciblent jamais une URL de la liste `PRODUCTION_SUPABASE_URLS`, ni `APP_ENV=production` | `NEXT_PUBLIC_SUPABASE_URL` identique à une URL de production, lors de `npm test` |
| Les tests ne ciblent une base distante que si la liste de production est déclarée (sinon, impossible de prouver qu'il ne s'agit pas de la production) | URL distante et `PRODUCTION_SUPABASE_URLS` vide |
| `NODE_ENV=production` n'utilise jamais une URL locale (seule exception : une construction locale, `APP_ENV=local`, hors de Vercel) | Déploiement Vercel avec `http://127.0.0.1:54421` |
| `APP_ENV=local` exige une URL locale ; `staging` et `production` exigent une URL distante | `APP_ENV=local` avec une base distante |
| La préproduction ne pointe jamais vers la production ; la production figure dans la liste | `APP_ENV=staging` avec l'URL de production |
| Hors production, aucune autre variable ne référence un projet de production (une chaîne de connexion à la base, par exemple) | `DATABASE_URL` qui contient l'hôte de production |

Les adresses locales sont : `localhost`, `*.localhost`, `127.0.0.0/8`, `::1`, `0.0.0.0`, `host.docker.internal` et les réseaux privés (`10.x`, `172.16` à `172.31`, `192.168.x`). L'adresse de la production est comparée par **nom d'hôte** (insensible à la casse, au port et au chemin). Les messages ne citent que des noms de variables.

## 5. Créer la préproduction et la production

À faire **une fois par environnement**, avec un projet Supabase dédié (jamais le même pour deux environnements).

1. **Créer le projet** dans le tableau de bord Supabase. Version majeure de PostgreSQL : **17**, identique au réglage `[db] major_version` de `supabase/config.toml` (à contrôler par `SHOW server_version;`). Noter l'adresse de l'API (`https://<référence>.supabase.co`) et les deux clés (publique et secrète).
2. **Réglages d'authentification** (tableau de bord, Authentication). `supabase/config.toml` ne configure que le local, et ne doit **pas** être poussé tel quel vers un projet distant (il contient des adresses locales). Reproduire les réglages suivants :

   | Réglage | Valeur | Raison |
   | --- | --- | --- |
   | Confirmation de l'adresse e-mail | Obligatoire | Le compte n'est actif qu'après saisie du code |
   | Confirmation du téléphone (« Confirm phone ») | **Activée**, l'inscription par téléphone restant **fermée** | Sans les deux confirmations, le service dit à qui l'appelle directement qu'une adresse a déjà un compte |
   | Longueur du code à usage unique (`otp_length`) | 6 | Code à six chiffres (cahier des charges) |
   | Longueur minimale du mot de passe | 8 | Même valeur que la validation de l’application (`src/lib/validation/password-rules.ts`, prompt 10) ; la valeur locale est dans `supabase/config.toml` |
   | Exigences du mot de passe | Lettres et chiffres (`letters_digits`) | Au moins une lettre et un chiffre, comme la validation de l’application |
   | Validité du code (`otp_expiry`) | 600 secondes | Validité courte contre la force brute (menace M7 de [../security.md](../security.md)) |
   | Durée du jeton d'accès (`jwt_expiry`) | 900 secondes | La déconnexion n'annule pas un jeton déjà remis : il doit rester court |
   | Rotation des jetons de rafraîchissement | Activée | Chaque jeton ne sert qu'une fois ; un jeton rejoué est détecté |
   | Tolérance de réutilisation | 10 secondes | Évite les déconnexions aléatoires (onglets multiples, réseaux faibles) |
   | Durée maximale d’une session (« Time-box ») et inactivité maximale (« Inactivity timeout ») | Non réglées (plan Pro seulement, valables pour tout le projet) | L’inactivité (7 jours pour un restaurateur, 30 minutes pour un administrateur) et la durée absolue sont appliquées par l’application ([../security.md](../security.md), section 8). Si le plan Pro est pris, ces deux réglages peuvent s’ajouter comme renfort, **au moins aussi longs** que la politique des restaurateurs (7 jours d’inactivité, 30 jours de durée absolue) : plus courts, ils déconnecteraient les restaurateurs avant l’heure |
   | Adresse du site et redirections autorisées | Adresses de l'environnement | Liste d'autorisation des redirections |
   | Modèles d'e-mail | Voir [email.md](email.md) | Le code doit figurer dans l'e-mail |
   | Notifications de sécurité (« Security notifications ») : mot de passe modifié | **Activée**, avec le modèle de `supabase/templates/password_changed_notification.html` (voir [email.md](email.md)) | Le service prévient le titulaire à chaque changement de mot de passe (réinitialisation comme « Mon profil ») ; l’application n’envoie rien elle-même et l’écran de confirmation le promet |
   | Protection CAPTCHA de Supabase | **Désactivée** | Le défi est décidé et validé par l’application (Cloudflare Turnstile, après des demandes répétées) ; l’activer imposerait un jeton à d’autres appels du projet |
   | SMTP personnalisé | Voir [email.md](email.md) | **Obligatoire avant toute ouverture** |

3. **Appliquer les migrations.** Se placer dans le projet (`supabase link --project-ref <référence>` ; une fois lié, la cible se désigne par `--remote`), vérifier avec `supabase db push --remote --dry-run`, puis appliquer avec `supabase db push --remote`. Dans la CLI 3.x, une commande qui modifie un projet hébergé demande une confirmation explicite ; ne jamais la contourner dans une automatisation sans l'avoir revue.
   Les migrations créent aussi les **seaux de stockage** `restaurant-photos` et `menu-photos` (privés, 5 Mio, JPEG, PNG et WebP) avec leurs politiques : rien à créer à la main. Contrôler dans le tableau de bord (Storage) que les deux seaux sont bien **privés**, puis lancer une fois les **analyseurs** du projet (Database, Advisors) et corriger toute alerte de niveau erreur ; leurs règles sont reproduites en local par `supabase/tests/database/23-advisors.test.sql`.
4. **Charger les données de départ.** `supabase db push --remote` n'exécute **pas** les fichiers de `supabase/seed/` (seul `db reset` les rejoue, en local). Pour l'environnement neuf, ajouter l'option `--include-seed` au premier `db push` (vérifier d'abord avec `--dry-run`). Les fichiers sont **idempotents** (`on conflict do nothing`) : les rejouer ne crée aucun doublon, mais ne corrige pas non plus une valeur déjà présente (une correction passe par une migration). Contenu : devises, pays (actifs au premier chargement), géographie des 24 pays et les **tarifs de base de l'abonnement** (`003_pricing_plans.sql`) : **3 000 en XOF et en XAF, et l'équivalent de 3 000 FCFA arrondi au-dessus dans les dix autres devises** (décision du propriétaire du 22/11/2026 ; taux, date et arrondi consignés en tête du fichier et dans [../pricing-currency-policy.md](../pricing-currency-policy.md), section 3.1). Sans tarif actif dans la devise du pays, un restaurateur ne peut pas payer son abonnement.
5. **Saisir les variables dans Vercel** (jamais dans GitHub) :
   - préproduction : portée « Preview », `APP_ENV=staging` ;
   - production : portée « Production », `APP_ENV=production`.
   - Les deux clés (publique et secrète) de **ce** projet, une `CRON_SECRET` et une `SECURITY_HMAC_KEY` **propres à l'environnement** (valeurs aléatoires de 32 caractères au moins, différentes d'un environnement à l'autre) et les accès Upstash de l'environnement.
   - `PRODUCTION_SUPABASE_URLS` : l'adresse du projet de production, **dans les trois environnements**. Tant que la production n'existe pas, la préproduction exige une valeur : y mettre une adresse réservée qui ne correspond à rien, comme `https://production-pas-encore-creee.invalid`, puis la remplacer à la création du projet.
6. **Créer le widget Cloudflare Turnstile** de l’environnement (tableau de bord Cloudflare, « Turnstile », gratuit) : domaines autorisés = ceux de l’environnement, mode « géré » ; saisir **la clé du widget** dans `TURNSTILE_SITE_KEY` et **la clé secrète** dans `TURNSTILE_SECRET_KEY` (Vercel, même portée). Sans ces deux variables l’application démarre, mais **aucun défi n’est exigé** après des demandes répétées (les limites de débit s’appliquent toujours) et un avertissement `turnstile_not_configured` est journalisé. Ne jamais saisir les clés de test publiées par Cloudflare dans un environnement en ligne (elles acceptent n’importe quel visiteur). À essayer avec une vraie clé avant l’ouverture : trois demandes rapprochées pour une même adresse, la troisième doit afficher le défi.
7. **Vérifier** : déployer, puis contrôler que le démarrage passe (la validation s'exécute au build) et qu'un compte d'essai reçoit bien le code à six chiffres ([email.md](email.md)).

Les secrets de production ne sont **jamais** copiés vers un autre environnement ni stockés dans le dépôt. En cas de soupçon de fuite : les remplacer immédiatement (nouvelles clés dans Supabase, mise à jour dans Vercel, redéploiement).

## 6. Intégration continue

Le workflow `.github/workflows/ci.yml` utilise l'environnement `local` :

- la tâche de vérification (lint, types, tests, build) reçoit des **valeurs fictives** (clairement identifiables, sans aucune valeur réelle) pour que la validation du build passe ;
- les tâches « Tests de base de données » et « Tests de parcours » démarrent Supabase local (`supabase start`), génèrent les variables avec `node scripts/write-local-env.mjs --github-env` (les secrets sont masqués dans les journaux) et lancent leurs tests.

Aucun secret réel n'est nécessaire ni présent dans GitHub pour l'intégration continue (un test, `tests/security/ci-workflow.test.ts`, échoue si le workflow référence un secret GitHub).

À partir de la phase 30, la tâche de vérification analyse les secrets **deux fois** : par le script du dépôt (`npm run scan:secrets`), puis par **gitleaks** (version 8.30.1 et empreinte SHA-256 de l'archive officielle figées dans le workflow ; configuration `.gitleaks.toml` : règles par défaut, deux exceptions étroites pour les valeurs d'essai des tests). Elle lance aussi `npm audit --audit-level=high`. Le déploiement de bout en bout, la protection de la branche `main`, les gestes dans les tableaux de bord et le test de fumée post-déploiement sont décrits dans [deploiement.md](deploiement.md) ; le retour à une version stable dans [rollback.md](rollback.md) ; le domaine dans [dns.md](dns.md).

## 7. Tests qui protègent la séparation

| Test | Fichier |
| --- | --- |
| Validation des variables (manquante, mauvais format, secret exposé par `NEXT_PUBLIC_`) | `src/lib/env/__tests__/schema.test.ts`, `modules.test.ts` |
| Règles de séparation des environnements | `src/lib/env/__tests__/safety.test.ts` |
| Garde-fou des scripts de test | `scripts/__tests__/assert-safe-env.test.ts` |
| Génération de `.env.local` | `scripts/__tests__/write-local-env.test.ts` |
| Les trois clients Supabase (clé utilisée, cookies) | `src/lib/supabase/__tests__/clients.test.ts` |
| Frontière client / serveur (ESLint) | `tests/security/eslint-boundaries.test.ts` |
| Scanner de secrets, et scan du bundle client après le build | `tests/security/secret-scanner.test.ts`, `tests/security/client-bundle.test.ts` |
| Connexion à Supabase local, code à six chiffres, jeton, rotation | `tests/supabase/connection.test.ts` |
| pgTAP : schémas, rôles, RLS sur toute table | `supabase/tests/database/*.test.sql` |

## 8. Absence de clé réelle dans le dépôt

La commande `npm run scan:secrets` (script `scripts/scan-secrets.mjs`) analyse **l'historique Git complet** (toutes les branches, toutes les révisions, y compris les lignes supprimées depuis) **et l'arbre de travail** (fichiers suivis et non suivis, hors fichiers ignorés). Elle cherche : les jetons JWT (clés Supabase héritées), les clés `sb_secret_`, les clés privées PEM, les clés AWS, les jetons GitHub, Stripe et Slack, et la valeur affectée à `SUPABASE_SERVICE_ROLE_KEY`, `UPSTASH_REDIS_REST_TOKEN`, `CRON_SECRET` ou `SECURITY_HMAC_KEY`. Elle n'affiche jamais une valeur, seulement le type, le fichier, la ligne et la révision. Les valeurs d'essai des tests commencent par `essai` ou `placeholder` (convention du dépôt) et ne sont pas signalées.

- **Résultat au 19 novembre 2026 : aucune trouvaille** sur les 7 révisions de l'historique et sur l'arbre de travail.
- La commande fait partie de `npm run check` et de l'intégration continue (historique complet récupéré).
- Les fichiers `.env*` sont ignorés par Git ; un test vérifie qu'aucun n'est suivi et que `.env.example` ne contient que des noms.
- Cette analyse est à refaire, avec un outil complémentaire, avant la mise en ligne ([../security.md](../security.md), section 7.2).

## 9. Journal des poussées de migrations sur les bases hébergées (hors géographie)

Les chargements de géographie ont leur journal ([geography-rollout.md](geography-rollout.md), section 7). Les poussées de migrations de schéma sont consignées ici. Les références des projets ne sont pas écrites dans le dépôt : la cible est désignée par `--remote=<référence>` (`npx supabase projects list`). L'étiquette d'environnement affichée par la CLI ne distingue pas les deux projets (« production » ou « unverified » selon le projet) : **toujours vérifier la référence** avant d'appliquer.

### 23/11/2026 : migrations des phases 14 à 16, puis retrait de l'index sur le nom brut

Sur accord du propriétaire (« les migrations des phases 14, 15 et 16 (fais-le) », puis délégation de la décision sur l'index du nom brut), **préproduction d'abord (Oregon), puis production (Irlande)**.

| Étape | Résultat |
| --- | --- |
| Départ | 29 migrations appliquées dans chaque projet (état du 23/11/2026 après les tarifs), 0 restaurant, 0 compte |
| Simulation | `db push --remote=<référence> --dry-run --skip-vault` : la liste est celle attendue (relue avant chaque application) |
| Phases 14 à 16 | `db push --remote=<référence> --skip-vault --yes` : `20261123120000_restaurant_management`, `20261123140000_menu_management`, `20261123160000_proximity_search`, sans erreur (32 migrations) |
| Retrait de l'index du nom brut | Même commande : `20261123180000_drop_raw_name_index` (33 migrations). Voir [scalability.md](../scalability.md), section 14.5 |
| Contrôles (lecture seule) | 33 migrations, dernière `20261123180000` ; dans le schéma `public`, **seules `search_nearby_restaurants` et `search_restaurants`** sont exécutables par `anon` et `authenticated` ; index de nom : `restaurants_name_order_idx` et `restaurants_name_search_trgm_idx` (l'ancien index brut a disparu) ; **0 table sans protection de niveau ligne** ; 0 restaurant, 0 compte |
| Essai de fumée (clé publique `anon`) | Proximité : réponse 200 (liste vide, base vide) ; nom seul : refusé (400, code 22023) ; latitude invalide : refusée (400) ; lecture directe de la table des restaurants : 401 |
| Limites de durée des rôles | `anon` : 3 s ; `authenticated` et `authenticator` : 8 s (et 8 s de verrou pour `authenticator`) ; `service_role` : aucune. Identiques dans les deux projets et dans la base locale |
| Latence depuis le Sénégal (30 appels) | Production (Irlande) : médiane 120 ms, 95e centile 154 ms ; préproduction (Oregon) : médiane 588 ms, 95e centile 608 ms |
| Nettoyage | Fichier de liaison local de la CLI (`supabase/.temp/linked-project.json`, ignoré par Git) supprimé après chaque série de commandes |

**Constats :**

1. **Rien ne contient encore de restaurant** : les contrôles portent sur le schéma, les droits et l'accessibilité, pas sur les performances en conditions réelles. Les budgets de latence ne se valident pas sur la préproduction actuelle (section 14.9 de [scalability.md](../scalability.md)).
2. **Région des fonctions Vercel** : le fichier `vercel.json` (à la racine) place les fonctions à **Dublin (`dub1`)**, la région de la base de production. Le réglage s'applique au **prochain déploiement** ; il n'a pas été déployé à ce jour. Après le déploiement, vérifier dans le tableau de bord Vercel (onglet des fonctions) que la région affichée est Dublin.
3. **Non fait, ni vérifié** : variables Vercel, essai à la main (étape 5 de la section 5), plans Vercel et Supabase (question ouverte 21).

### 24/11/2026 : migrations des phases 17 (miniatures) et 18 (paiements)

Sur accord du propriétaire (« Appliquée la migration 20261124120000 sur les bases hébergées », puis réponse « Les deux bases » à la question posée : la CLI applique d'un coup les deux migrations en attente, dont celle de la phase 17 qui précède), **préproduction d'abord (Oregon), puis production (Irlande)**.

| Étape | Résultat |
| --- | --- |
| Départ | 33 migrations appliquées dans chaque projet (état du 23/11/2026) ; la migration de la phase 17 n'avait pas été appliquée (accord attendu) |
| Simulation | `db push --remote=<référence> --dry-run --skip-vault` : la liste est celle attendue, dans les deux projets : `20261124100000_public_pages_thumbnails` puis `20261124120000_payments_processing` |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur, dans la préproduction puis dans la production (35 migrations chacune) |
| Contrôles (lecture seule) | [scripts/payments/hosted-check.sql](../../scripts/payments/hosted-check.sql) (`db query --remote=<référence> --read-only --file ...`) : **8 contrôles sur 8 « ok »** dans chaque projet : les deux migrations enregistrées ; `begin_subscription_payment` et `process_payment_webhook` **exécutables par `service_role` seulement** ; seules `search_nearby_restaurants` et `search_restaurants` restent exécutables par `anon` et `authenticated` ; aucune fonction `SECURITY DEFINER` sans `search_path` vide ; RLS activée et forcée sur les cinq tables de paiement ; machines d'états présentes |
| Nettoyage | Fichier de liaison local de la CLI (`supabase/.temp/linked-project.json`, ignoré par Git) supprimé après chaque série de commandes |

**Constats :**

1. **Aucun paiement n'est possible en production** : aucun prestataire n'est activé (`PAYMENT_PROVIDERS` vide) et aucune ligne de `country_payment_methods` n'est active. Les fonctions de paiement existent, inutilisées, et fermées à tout rôle d'API.
2. **Le code des phases 17 et 18 est désormais compatible avec les deux bases** (les vues publiques exposent `thumbnail_path`). Variables Vercel et déploiement : non vérifiés ici (voir la section 5).
3. La lecture « base vide » n'a pas pu être contrôlée par `db query` (les tables à RLS forcée ne se lisent pas avec le rôle de la CLI) ; la base ne contenait aucun restaurant ni compte au dernier contrôle (23/11/2026).

### 25/11/2026 : migration de la phase 19 (expiration automatique), préproduction et production

Sur accord du propriétaire (« go » à la proposition d'appliquer la migration sur la préproduction puis sur la production, puis « Oui, production » à la question de confirmation posée avant d'écrire sur la production). **Préproduction (Oregon), puis production (Irlande) : faites le 25/11/2026.**

| Étape | Résultat |
| --- | --- |
| Départ | 35 migrations appliquées (état du 24/11/2026) |
| Identification des projets | `npx supabase projects list` : `nearesto` en `us-west-2` = **préproduction**, `nearesto` en `eu-west-1` = **production** (l'étiquette « production » de la CLI ne distingue pas les deux) ; le projet `somavox` n'est jamais touché |
| Simulation (préproduction) | `db push --remote=<référence> --dry-run --skip-vault` : une seule migration en attente, `20261125100000_subscription_expiration` |
| Application (préproduction) | `db push --remote=<référence> --skip-vault --yes` : sans erreur (36 migrations) |
| Contrôles (lecture seule) | [scripts/cron/hosted-check.sql](../../scripts/cron/hosted-check.sql) (`db query --remote=<référence> --read-only --file ...`) : **12 contrôles sur 12 « ok »** (essayé d'abord sur la base locale : 12 sur 12) : migration enregistrée, six fonctions de la tâche exécutables par `service_role` seulement, `begin_subscription_payment` acceptant un restaurant désactivé par l'expiration, `scheduled_job_runs` avec RLS forcée et une seule politique de lecture, quatre colonnes d'envoi, déclencheur de réactivation, liste fermée des fonctions exposées, aucune fonction `SECURITY DEFINER` sans `search_path` vide, aucune table sans RLS |
| Simulation (production) | Même résultat : une seule migration en attente, `20261125100000_subscription_expiration` (aucune écriture) |
| Application (production) | `db push --remote=<référence> --skip-vault --yes` : sans erreur (36 migrations). Une première tentative a été refusée par le classificateur du mode automatique (écriture sur la production sans confirmation explicite du propriétaire) : **rien n'avait été exécuté** ; la commande a été relancée après le « Oui, production » du propriétaire |
| Contrôles (production, lecture seule) | `scripts/cron/hosted-check.sql` : **12 contrôles sur 12 « ok »**, 0 échec |
| Nettoyage | Fichier de liaison local de la CLI (`supabase/.temp/linked-project.json`, ignoré par Git) supprimé |

**Constats :**

1. **Aucun effet visible tant que la tâche ne tourne pas** : la tâche planifiée ne s'exécute que sur le déploiement de production (Vercel) et exige `CRON_SECRET` ([cron.md](cron.md), section 6). La base est compatible avec l'ancien code (colonnes et fonctions ajoutées, rien de retiré).
2. **Ordre à respecter** : migration de la base **avant** le déploiement du nouveau code (le bandeau des notifications et la tâche s'appuient sur elle).

### 03/12/2026 : migration de la phase 20 (espace d'administration), production

Sur accord du propriétaire (« Oui, production » à la question précise posée avant d'écrire). **Production (Irlande) seulement** : la préproduction est en pause et **n'a pas reçu cette migration** (à appliquer avant tout essai d'administration sur elle).

| Étape | Résultat |
| --- | --- |
| Départ | 36 migrations appliquées |
| Identification | `npx supabase projects list` : projet en `eu-west-1` (désormais nommé « voiresto »), actif ; la politique de sécurité (CSP) de `www.voiresto.com` désigne ce même projet |
| Avant écriture (lecture seule) | Une seule migration en attente (`db push --dry-run`), `20261203100000_admin_space` ; le rôle propriétaire des fonctions lit `auth.mfa_factors` ; aucun des deux index n'existe |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur (37 migrations) |
| Contrôles (lecture seule) | [scripts/admin/hosted-check.sql](../../scripts/admin/hosted-check.sql) : **6 contrôles sur 6 « ok »** (essayé d'abord sur la base locale : 6 sur 6) |
| Nettoyage | Fichier de liaison local de la CLI supprimé |

La base reste compatible avec le code précédent. Aucun superadministrateur n'est créé par la migration : voir [admin-bootstrap.md](admin-bootstrap.md).

### 03/12/2026 : migration de la phase 21 (gestion par l'administration), production

Sur accord du propriétaire (« Oui, en ligne » à la question précise posée avant d'écrire : base de production, commit, puis envoi). **Production (Irlande) seulement** : la préproduction est en pause et **n'a reçu ni la migration de la phase 20 ni celle de la phase 21**.

| Étape | Résultat |
| --- | --- |
| Départ | 37 migrations appliquées |
| Identification | La politique de sécurité (CSP) de `www.voiresto.com` désigne le projet visé |
| Avant écriture (lecture seule) | Une seule migration en attente (`db push --dry-run`), `20261204100000_admin_management` ; 1 restaurant, 0 visible, 0 compte suspendu : la règle « un compte suspendu masque ses restaurants » ne masque rien à l'application |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur (38 migrations) |
| Contrôles (lecture seule) | [scripts/admin/hosted-check-management.sql](../../scripts/admin/hosted-check-management.sql) : **9 contrôles sur 9 « ok »** (essayé d'abord sur la base locale : 9 sur 9) ; 26 permissions |
| Nettoyage | Fichier de liaison local de la CLI supprimé |

La migration a été appliquée **avant** l'envoi du code : elle n'efface aucune donnée, et le code précédent continuait de fonctionner avec elle.

### 04/12/2026 : migrations de la phase 22 (administration de la plateforme et mises en avant), production

Sur accord du propriétaire (« Oui, en ligne » à la question précise posée avant d'écrire : base de production, commit, puis envoi). **Production (Irlande) seulement** : la préproduction est en pause et **n'a reçu les migrations ni des phases 20 et 21 ni de la phase 22**.

| Étape | Résultat |
| --- | --- |
| Départ | 38 migrations appliquées |
| Identification | La politique de sécurité (CSP) de `www.voiresto.com` désigne le projet visé |
| Avant écriture (lecture seule) | Deux migrations en attente (`db push --dry-run`), `20261204120000_platform_administration` et `20261204130000_sponsored_restaurants` ; aucune mise en avant ni aucun paiement enregistré, 12 prix actifs |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur (40 migrations) |
| Contrôles (lecture seule) | [scripts/admin/hosted-check-platform.sql](../../scripts/admin/hosted-check-platform.sql) : **11 contrôles sur 11 « ok »** (essayé d'abord sur la base locale : 11 sur 11) ; données inchangées (12 prix, 1 restaurant) |
| Nettoyage | Fichier de liaison local de la CLI supprimé |

Les migrations ont été appliquées **avant** l'envoi du code : elles n'effacent aucune donnée. Aucun prix de mise en avant n'est enregistré : le propriétaire le saisit dans l'administration, « Tarifs et paiements ».

### 04/12/2026 : migration de la phase 23 (multilinguisme), production

Sur accord du propriétaire (« Oui, production » à la question précise posée avant d'écrire). **Production (Irlande) seulement** : la préproduction est en pause et **n’a reçu aucune des migrations des phases 20 à 23**.

| Étape | Résultat |
| --- | --- |
| Départ | 40 migrations appliquées ; 1 restaurant, 0 visible, 2 comptes, 0 plat |
| Identification | La politique de sécurité (CSP) de `www.voiresto.com` désigne le projet visé |
| Avant écriture (lecture seule) | Une seule migration en attente (`db push --dry-run`), `20261204150000_multilingual` |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur (41 migrations) |
| Contrôles (lecture seule) | [scripts/admin/hosted-check-multilingual.sql](../../scripts/admin/hosted-check-multilingual.sql) : **9 contrôles sur 9 « ok »** (essayé d'abord sur la base locale : 9 sur 9) ; données inchangées (1 restaurant, 2 comptes) |
| Site après application | Accueil, recherche, inscription et connexion en réponse 200 ; recherche et liste des pays en réponse 200 |
| Nettoyage | Fichier de liaison local de la CLI supprimé |

La migration a été appliquée **avant** l'envoi du code : elle n'efface aucune donnée, et le code précédent continue de fonctionner avec elle. Les modèles et les objets d'e-mail restent à coller dans le tableau de bord après l'envoi du code ([email.md](email.md)).

**E-mails d'authentification (même jour, après l'envoi du code).** Le propriétaire a collé les trois modèles et les trois objets dans le tableau de bord de production. Le premier essai a été refusé (objet de plus de 255 caractères) : les objets ont été raccourcis, puis enregistrés. Vérification par le propriétaire avec son compte, langue préférée réglée sur l'anglais : l'e-mail de réinitialisation du mot de passe est arrivé **en anglais**.

### 04/12/2026 : migration de la phase 24 (référencement), production

Sur accord du propriétaire (« Oui, production » à la question précise posée avant d’écrire). **Production (Irlande) seulement** : la préproduction **n’a reçu aucune des migrations des phases 20 à 24**.

| Étape | Résultat |
| --- | --- |
| Départ | 41 migrations appliquées ; 1 restaurant, 0 visible, 2 comptes, 0 plat |
| Identification | La politique de sécurité (CSP) de `www.voiresto.com` désigne le projet visé |
| Avant écriture (lecture seule) | Une seule migration en attente (`db push --dry-run`), `20261204170000_seo_sitemap` |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur (42 migrations) |
| Contrôles (lecture seule) | [scripts/admin/hosted-check-seo.sql](../../scripts/admin/hosted-check-seo.sql) : **6 contrôles sur 6 « ok »**. Le premier essai a échoué parce que le contrôle appelait la fonction, que le compte de lecture n’a pas le droit d’exécuter (voulu) : le contrôle compare désormais la vue ; données inchangées (1 restaurant, 2 comptes) |
| Site après application | Accueil, recherche, inscription, connexion et liste des pays en réponse 200 |
| Nettoyage | Fichier de liaison local de la CLI supprimé |

La migration a été appliquée **avant** l’envoi du code : elle n’ajoute qu’une vue et une fonction. Après l’envoi, vérifier que l’adresse canonique et `/robots.txt` donnent « https://www.voiresto.com » (variable `NEXT_PUBLIC_SITE_URL` de Vercel), puis `/sitemap/0.xml`.

**Vérifié en ligne le 04/12/2026** (commit `231bb54`) : adresse canonique et plan de site en « https://www.voiresto.com », `/robots.txt` qui cite `/sitemap/0.xml` (10 adresses : aucun restaurant visible), connexion en « noindex », image d’aperçu par défaut. La page et l’image d’aperçu d’un restaurant **n’ont pas été vues en ligne** (aucun restaurant visible).

**Google Search Console (04/12/2026) :** propriété « domaine » `voiresto.com` validée par un enregistrement TXT `google-site-verification` ajouté chez Vercel par le propriétaire (**ne jamais le supprimer**) ; plan de site `/sitemap/0.xml` envoyé. Google affichait aussitôt « Impossible de récupérer le sitemap » alors que le fichier répond correctement : à revérifier quelques jours plus tard (si le message reste : « Inspection de l’URL », test en ligne).

### 05/12/2026 : migration de la phase 26 (performance), production

Sur accord du propriétaire (« Oui, production » à la question précise posée avant d’écrire). **Production (Irlande) seulement** : la préproduction **n’a reçu aucune des migrations des phases 20 à 26**.

| Étape | Résultat |
| --- | --- |
| Départ | 42 migrations appliquées ; 79 politiques d’accès, dont 10 politiques de lecture « propriété puis permission » |
| Identification | La politique de sécurité (CSP) de `www.voiresto.com` désigne le projet visé (nommé « voiresto » dans Supabase) |
| Avant écriture (lecture seule) | Une seule migration en attente (`db push --dry-run`), `20261205090000_rls_permission_first` ; les 10 politiques avaient exactement les mêmes conditions que la version testée en local, à l’ordre près ; retour arrière préparé |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur (43 migrations) |
| Contrôles (lecture seule) | Les 10 politiques examinent la permission d’abord, texte identique à la base locale testée ; toujours 79 politiques, mêmes noms, tables, commandes et rôles |
| Site après application | Accueil, recherche, connexion, plan de site, liste des pays et recherche de proximité en réponse 200 |
| Nettoyage | Fichier de liaison local de la CLI supprimé |

Non vérifié en ligne : l’affichage des listes par un compte connecté (restaurateur ou administrateur).

### 10/12/2026 : migrations F3 et F7 (campagne d’attaque de la phase 29), production

Sur accord du propriétaire (« Oui, production » à la question précise posée avant d’écrire : appliquer les migrations F3 puis F7 à la base de production, puis envoyer le commit). **Production (Irlande) seulement** : la préproduction n’a reçu ni ces migrations ni celles des phases 20 à 26. L’ordre est obligatoire : la migration F7 appelle `private.is_registered_file`, créée par la migration F3.

| Étape | Résultat |
| --- | --- |
| Départ | 43 migrations appliquées |
| Identification | `supabase projects list` : le projet nommé « voiresto », région `eu-west-1`, est la production ; la cible est désignée par `--remote=<référence>` (jamais `link`) |
| Avant écriture (lecture seule) | `db push --remote=<référence> --dry-run --skip-vault` : deux migrations en attente, exactement `20261205170000_storage_registered_files` puis `20261210120000_photos_registered_by_server` |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur (45 migrations) |
| Contrôles (lecture seule) | Six contrôles sur six « ok » : les deux fonctions `register_restaurant_photo` et `set_menu_photo` ne sont exécutables que par la clé de service ; plus aucun droit d’insertion du propriétaire sur `restaurant_photos` (politique supprimée) ; plus aucun droit d’écriture du propriétaire sur `photo_path` et `thumbnail_path` de `restaurant_menus` ; déclencheur `refuse_registered_file_name` présent ; fonction de F3 présente ; les deux migrations enregistrées |
| Envoi du code | Commit 652de7a envoyé sur la branche principale juste après l’application, pour que le site appelle les nouvelles fonctions (le code précédent n’envoie plus de photo une fois la migration appliquée) ; contrôles GitHub lancés à ce moment |
| Nettoyage | Fichier de liaison local de la CLI supprimé |

Non vérifié en ligne : l’envoi réel d’une photo par un restaurateur connecté (aucun restaurant publié en production à ce jour) et l’état du déploiement Vercel du commit (non lisible depuis ce poste).

### 10/12/2026 : mise à niveau de la préproduction (migrations des phases 20 à F7)

Sur demande du propriétaire (« la préproduction, mets-la à jour »). Le projet de préproduction (« nearesto », région `us-west-2`) était **en pause** (offre gratuite) : il a été réveillé depuis la console (« Resume project »), sans coût (plafond de dépenses activé).

| Étape | Résultat |
| --- | --- |
| Départ | 36 migrations appliquées ; la CLI refusait la cible (« project is paused », puis « IPv6 is not supported » tant que le projet dormait) |
| Identification | `supabase projects list` : le projet nommé « nearesto », région `us-west-2`, est la préproduction ; la cible est désignée par `--remote=<référence>` |
| Avant écriture | `db push --remote=<référence> --dry-run --skip-vault` : neuf migrations en attente, de `20261203100000_admin_space` à `20261210120000_photos_registered_by_server` |
| Application | `db push --remote=<référence> --skip-vault --yes` : sans erreur (45 migrations) ; second `--dry-run` : « Remote database is up to date » |
| Contrôles (lecture seule) | `db query --remote=<référence> --read-only --file ...` : F7 6/6 « ok » ; `scripts/admin/hosted-check.sql` 6/6 « ok » ; `scripts/cron/hosted-check.sql` 11 « ok » et **un « ECHEC » attendu** : « liste fermée des fonctions exposées (recherche seulement) » est un contrôle de la phase 19 qui attend deux fonctions ; les phases 20 à 22 ont ajouté les fonctions `admin_*`, qui vérifient la session d’administrateur à l’intérieur. Le test de base de données du dépôt (`22-rls-posture`, `06-privileges`), à jour, fait foi ; le script est à actualiser |
| Nettoyage | Fichier de liaison local de la CLI supprimé |

L’aperçu qui s’appuie sur cette base est décrit dans [deploiement.md](deploiement.md), section 10 : déployé et vérifié (test de fumée 15 sur 15).

## Tâche planifiée et e-mails (phase 19)

| Variable | Local | Préproduction | Production |
| --- | --- | --- | --- |
| `CRON_SECRET` | aléatoire (`npm run db:env`) | propre à la préproduction ; **la tâche ne tourne pas** sur les aperçus (Vercel : production seulement) | **propre à la production**, 32 caractères au moins, redéployer après tout changement |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | facultatifs ; `127.0.0.1`, `54425` (courrier de test Mailpit, `smtp_port` de `supabase/config.toml`), n'importe quelle adresse | facultatifs, service d'envoi de test | **obligatoires avant l'ouverture** (service SMTP dédié, domaine d'expéditeur vérifié : SPF, DKIM) |
| `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE` | absents | selon le service | selon le service ; le chiffrement est exigé hors serveur local |

Les parcours de test posent eux-mêmes `CRON_SECRET` (valeur d'essai) et le SMTP local dans `playwright.config.ts`. Ces variables sont **à configurer dans Vercel** (Production) par le propriétaire du projet : ne jamais les coller dans une conversation ni dans un fichier suivi.

## Paiements (phase 18)

| Variable | Local | Préproduction | Production |
| --- | --- | --- | --- |
| `PAYMENT_PROVIDERS` | `mock` (facultatif : sans elle, aucun paiement) | vide, ou `mock` pour essayer l'interface | **vide** (`mock` est refusé au démarrage) tant que SasPay n'est pas ouvert (payments.md §1.3) ; puis `saaspay` |
| `PAYMENT_MOCK_WEBHOOK_SECRET` | 32 caractères au moins, aléatoire | idem si `mock` | **jamais** |
| `SAASPAY_API_KEY` | clé `sk_test_…` du compte **Sandbox** de SasPay | idem (sandbox) | clé `sk_live_…`, **seulement à l'ouverture** des paiements |
| `SAASPAY_WEBHOOK_SECRET` | secret du webhook sandbox (affiché une seule fois) | idem, du webhook pointant vers l'aperçu | secret du webhook **de production** |
| `SAASPAY_ENVIRONMENT` | `sandbox` (défaut) | `sandbox` | `production` (refusé ailleurs ; le bac à sable est refusé ici) |

Pour essayer le paiement en local : ajouter les deux variables à `.env.local` (secret aléatoire de 32 caractères au moins), relancer l'application, payer un restaurant sur « Abonnements », puis jouer le prestataire : `npm run payments:mock-event -- PAY-… succeeded` (ou `failed`, `canceled`, `refund-succeeded`). Le script lit le montant dans la base locale et signe l'événement ; il refuse toute base non locale. Voir [payments.md](../payments.md), sections 11 et 12.
