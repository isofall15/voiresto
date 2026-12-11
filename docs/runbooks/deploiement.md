# Déploiement : de l'ordinateur à la production

- **Statut :** rédigé en phase 30 (préparation du déploiement de production).
- **Date :** 10 décembre 2026.
- **Documents liés :** [environments.md](environments.md) (variables, garde-fou, journal des poussées de migrations), [rollback.md](rollback.md) (retour à une version stable), [dns.md](dns.md) (domaine et HTTPS), [email.md](email.md) (SMTP), [cron.md](cron.md) (tâche planifiée), [../security.md](../security.md).

Ce guide dit **quoi lancer, dans quel ordre, et qui clique où**. Tout ce qui peut s'automatiser l'est par des commandes ; ce qui demande les tableaux de bord (GitHub, Vercel, Supabase, DNS) est décrit pas à pas dans la section 6, à suivre par le propriétaire du projet. Une case à cocher (☐) marque chaque geste manuel ; la date de réalisation se note dans le journal de la section 9.

## 1. Vue d'ensemble

```text
poste de travail ──git push (branche)──> GitHub ──> intégration continue (GitHub Actions : 3 contrôles)
                                            │
            demande de fusion (PR) verte ───┴──> fusion dans main (seule voie vers main)
                                            │
                                            └──> Vercel : construit et déploie
                                                   • branche main            -> PRODUCTION  (www.voiresto.com, base Supabase de production)
                                                   • autre branche ou PR     -> PRÉPRODUCTION (adresse d'aperçu, base Supabase de préproduction)
```

| Environnement | `APP_ENV` | Base | Variables |
| --- | --- | --- | --- |
| Local | `local` | Pile Supabase locale | `.env.local`, jamais versionné |
| Préproduction | `staging` | Projet Supabase de préproduction | Vercel, portée « Preview » |
| Production | `production` | Projet Supabase de production | Vercel, portée « Production » |

Règles qui ne changent jamais : un projet Supabase par environnement ; les secrets de production ne sont **saisis que dans Vercel** (jamais dans le dépôt ; dans GitHub, **seulement les deux accès limités et révocables de la sauvegarde nocturne**, exception décidée par le propriétaire le 10/12/2026 : [restauration.md](restauration.md), section 5, et [../security.md](../security.md), section 17.2) ; la clé de service (`SUPABASE_SERVICE_ROLE_KEY`) n'existe que côté serveur ; au démarrage, l'application vérifie la présence et le format de chaque variable (`src/lib/env`) et **refuse de démarrer** sinon (HTTPS obligatoire hors poste local).

## 2. État réel au 10 décembre 2026

| Sujet | État | Conséquence |
| --- | --- | --- |
| Intégration continue | En place (`.github/workflows/ci.yml`) : secrets (script du dépôt puis gitleaks), dépendances, `npm audit`, lint, types, traductions, tests, build, base de données (pgTAP), parcours | Une erreur rend la vérification rouge |
| Dépôt GitHub | `isofall15/voiresto`, **public** depuis le 10/12/2026, historique nettoyé (sans `prompts/`, e-mail des commits anonymisé) ; l'ancien dépôt est conservé **privé** sous le nom `voiresto-archive-prive` | Ne jamais rendre l'archive publique (elle contient l'ancien historique) ; `prompts/` et `.claude/launch.json` sont dans `.gitignore` |
| Protection de la branche `main` | **Active depuis le 10/12/2026** : règle « main protégée » (section 3) | Aucun envoi direct, aucune réécriture d'historique, aucune suppression ; fusion seulement d'une demande dont les trois contrôles sont verts. Vercel ne déploie donc la production qu'après le vert |
| Déploiement continu | En place : Vercel déploie `main` en production | Voir la section 4 |
| Préproduction | Projet Supabase distinct, **à jour depuis le 10/12/2026** (45 migrations) ; aperçu `https://nearesto-git-preprod-isofall15.vercel.app` (branche `preprod`) déployé et vérifié par le test de fumée : 15 vérifications sur 15 | **Limite connue** : pas de limiteur de débit réel (adresse Upstash factice, l'offre gratuite n'autorise qu'une base) ; la connexion et l'inscription y sont donc refusées (mode « fermé »). Voir la section 10 |
| Production | En ligne ; test de fumée du 10/12/2026 : 14 vérifications sur 14 réussies | Voir le journal (section 9) |
| Domaine | `voiresto.com` redirige vers `www.voiresto.com` ; HTTP redirige vers HTTPS (308) ; HSTS d'un an avec sous-domaines | Voir [dns.md](dns.md) |

## 3. Protection de la branche `main` (en place)

Le 10/12/2026, le dépôt étant devenu public, GitHub a autorisé les règles de protection (elles sont indisponibles sur un dépôt **privé** de l'offre gratuite : constat du même jour). La règle « **main protégée** » (Settings, Rules, Rulesets) est **active**, sans contournement, y compris pour le propriétaire :

| Règle | Effet |
| --- | --- |
| Demande de fusion obligatoire (0 approbation : le dépôt n'a qu'un propriétaire) | Aucun envoi direct sur `main` |
| Trois contrôles obligatoires : `Lint, types, tests et build`, `Supabase local, types et tests de base de données (pgTAP)`, `Tests de parcours (Playwright)` | Pas de fusion tant qu'un des trois est rouge ou absent (environ 33 minutes) |
| Réécriture de l'historique interdite (`non_fast_forward`) | Pas de `git push --force` sur `main` |
| Suppression de la branche interdite | `main` ne peut pas être effacée |

Réglage complémentaire : **Settings, Actions, General, Fork pull request workflows** : les exécutions de contributeurs extérieurs exigent l'**approbation du propriétaire** (« Require approval for all external contributors »).

**Façon de livrer** : voir la section 5.2. Les voies envisagées avant le passage en public (GitHub Pro, déploiement par GitHub Actions avec un jeton Vercel dans GitHub, simple discipline) sont abandonnées : la première coûte, la deuxième s'écarte de la règle « aucun secret de production dans GitHub », la troisième n'a aucun garde-fou.

**Si la règle bloque à tort** (contrôle absent, panne de GitHub Actions) : ne pas la contourner en silence. La désactiver ou la modifier se fait dans Settings, Rules, Rulesets, par le propriétaire, avec une ligne au journal (section 9), et se remet aussitôt après. Si l'on **renomme un des trois contrôles** dans `.github/workflows/ci.yml`, mettre à jour la règle (les noms doivent rester identiques).


## 4. Avant chaque déploiement : les commandes de vérification

À lancer à la racine du projet, dans cet ordre. **Si l'une échoue, on ne déploie pas.**

```powershell
npm ci
npm run lint
npx tsc --noEmit
npm test
npm run build
```

La vérification complète, qui ajoute les traductions, la sortie du build, les types de la base, le contrôle de la base et les tests de base de données, est :

```powershell
npm run check
```

Elle dure environ sept minutes. Les parcours de navigateur (`npm run test:e2e`) durent une demi-heure : l'intégration continue les lance, et on les lance en local pour les changements qui touchent les pages ou les formulaires.

Ce que l'intégration continue refait à chaque envoi sur `main` (`.github/workflows/ci.yml`) : analyse des secrets de **tout l'historique** par le script du dépôt (`npm run scan:secrets`) puis par **gitleaks** (version et empreinte figées, configuration `.gitleaks.toml`), contrôle des dépendances, `npm audit --audit-level=high`, lint, types, traductions, tests, build et sortie du build ; puis, séparément, Supabase local avec les tests de base de données, et les parcours de navigateur. Toute étape en erreur arrête le job.

## 5. Déployer

### 5.1 La base de données d'abord (si une migration est en attente)

Les migrations sont des fichiers versionnés dans `supabase/migrations/`. **Jamais de modification à la main dans la console Supabase** : tout changement de schéma est un fichier de migration, testé en local (`npm run db:reset` puis `npm run test:db`), relu, puis appliqué par la même commande partout. La procédure est reproductible par n'importe qui qui a le dépôt et le droit d'écrire dans le projet :

1. Se placer sur le **commit exact** à déployer (`git status` propre, `git log -1`).
2. Désigner la cible **par sa référence, sa région et son organisation**, jamais par l'étiquette « production » de la CLI (elle s'affiche pour les deux projets). `npx supabase projects list` donne les références ; le projet nommé « voiresto » en `eu-west-1` est la production. Les références ne sont pas écrites dans le dépôt.
3. Simuler, et **relire la liste** : doit être exactement celle attendue.

   ```powershell
   npx supabase db push --remote=<référence> --dry-run --skip-vault
   ```

4. Obtenir l'**accord explicite** du propriétaire pour cette cible et cette liste (pour la production : une réponse « Oui, production » à une question précise).
5. Appliquer :

   ```powershell
   npx supabase db push --remote=<référence> --skip-vault --yes
   ```

6. Contrôler en lecture seule (un fichier de contrôle SQL par migration importante, par exemple `scripts/cron/hosted-check.sql`) :

   ```powershell
   npx supabase db query --remote=<référence> --read-only --file <fichier-de-contrôle.sql>
   ```

7. Supprimer le fichier de liaison local laissé par la CLI (`supabase/.temp/linked-project.json`) et **consigner** l'opération dans [environments.md](environments.md), section 9.

Ne jamais lancer `supabase config push` : le fichier `supabase/config.toml` contient des réglages locaux qui écraseraient ceux du projet hébergé.

**Pourquoi pas un job GitHub ?** Appliquer les migrations depuis GitHub demanderait de confier à GitHub le mot de passe de la base de production ou un jeton d'accès Supabase, ce qui contredit la règle « secrets de production uniquement dans Vercel ». La procédure ci-dessus est donc lancée depuis un poste de confiance. Si le propriétaire préfère un job GitHub, il faudra un environnement GitHub protégé avec approbation manuelle : décision à prendre séparément. **Exception depuis la phase 31 :** la sauvegarde nocturne ne confie à GitHub qu'un rôle de base **en lecture seule** (il ne peut rien modifier ni migrer) et un jeton limité au dépôt privé des copies, jamais le mot de passe de l'administrateur de la base ni un jeton Supabase. Les migrations restent lancées depuis le poste de confiance.

**Ordre de la base et du code.** Une migration qui ne retire rien à l'ancien code (ajout de table, de colonne, de fonction) s'applique **avant** l'envoi du code. Une migration qui **retire un droit ou une fonction que l'ancien code utilise** (cas de la correction F7 du 10/12/2026) s'applique **dans la même minute** que l'envoi du code : d'abord la simulation, puis l'application, puis immédiatement `git push`.

### 5.2 Le code

```powershell
git switch -c <nom-de-la-branche>
git push -u origin <nom-de-la-branche>
gh pr create --fill
```

Les trois contrôles se lancent sur la demande de fusion. **Quand ils sont verts** (et sur accord du propriétaire), la fusion se fait par `gh pr merge <numéro> --repo isofall15/voiresto --rebase --delete-branch` (jamais en « squash » : GitHub y écrirait l'adresse du propriétaire dans le commit, voir le journal de la section 9), puis `git log origin/main -2 --format='%h | %ae | %ce'` doit ne montrer que l'adresse anonyme. Aucun envoi direct sur `main` : GitHub le refuse.

Vercel construit puis déploie (`next build`, régions et tâche planifiée de `vercel.json`). Suivre le déploiement dans Vercel (onglet **Deployments**) jusqu'à « Ready ». Le build **échoue** si une variable d'environnement manque ou est invalide : le message cite le nom de la variable, jamais sa valeur.

### 5.3 Le test de fumée

Le script `scripts/smoke-test.mjs` (`npm run smoke`) ne fait que des requêtes de lecture. Il vérifie : accueil (français et anglais), recherche, connexion, liste des pays, plan du site et `robots.txt`, espace privé fermé sans session, **tâche planifiée fermée sans secret (401)**, page de conception interne non exposée, page inconnue en 404 sans trace d'erreur, en-têtes de sécurité (HSTS, politique de contenu, témoins `Secure`), HTTP redirigé vers HTTPS, **aucun secret dans le code envoyé au navigateur**, aucune carte de débogage publique.

Production :

```powershell
npm run smoke -- https://www.voiresto.com
```

Préproduction (adresse d'aperçu de Vercel). Les aperçus sont protégés par « Vercel Authentication » : le script a besoin du jeton « Protection Bypass for Automation » (section 6.2). **Saisir le jeton dans son propre terminal, jamais dans une conversation, jamais dans un fichier** :

```powershell
$env:VERCEL_AUTOMATION_BYPASS_SECRET = Read-Host "Jeton de contournement"
npm run smoke -- https://<adresse-de-l-aperçu> --production-host <hôte-du-projet-Supabase-de-production>
```

L'option `--production-host` ajoute une vérification : le code de la préproduction ne doit **contenir aucune adresse de la base de production** (séparation des environnements). Le jeton n'est envoyé qu'au site testé, en HTTPS, et n'est jamais affiché. Code de sortie : 0 si tout passe, 1 sinon.

### 5.4 Décision « on garde » ou « on revient »

| Constat | Décision |
| --- | --- |
| Test de fumée vert, déploiement « Ready », pas d'erreur dans les journaux Vercel | On garde |
| Une vérification du test de fumée échoue, ou une page principale est en erreur | [Retour arrière](rollback.md) immédiat, puis on cherche la cause |
| Un secret apparaît dans le code envoyé au navigateur | Retour arrière **et** changement du secret concerné (il est compromis) |

## 6. Gestes manuels : pas à pas (par le propriétaire)

Ces gestes se font dans les tableaux de bord : je ne peux pas y cliquer. Les libellés sont ceux des interfaces ; si l'un a changé de nom, chercher son voisin le plus proche et le signaler.

### 6.1 GitHub

☐ **Vérifier les secrets de GitHub.** Dépôt, **Settings**, **Secrets and variables**, **Actions** : les trois listes (secrets, variables, secrets d'environnement) ne contiennent **que** les entrées de la sauvegarde nocturne (phase 31) : secrets `BACKUP_DB_URL` et `BACKUP_REPO_TOKEN`, variables `BACKUP_REPO` et `BACKUP_AGE_RECIPIENT`, aucun secret d'environnement. **Depuis le 11/12/2026 (mise en service de la sauvegarde), elles contiennent exactement ces quatre entrées** ; avant, elles étaient vides. Toute autre entrée est anormale (la supprimer et en chercher l'origine). Le workflow d'intégration continue n'utilise aucun secret ; seul le workflow « Sauvegarde » (déclenché par planification ou à la main, branche `main` seulement) en reçoit.

☑ **Protection de `main`** : en place depuis le 10/12/2026 (section 3). À revérifier de temps en temps : Settings, Rules, Rulesets, « main protégée » **Active** ; en cas de doute, `gh api repos/isofall15/voiresto/rules/branches/main` doit lister `deletion`, `non_fast_forward`, `pull_request` et `required_status_checks` (les trois contrôles).

☑ **Dépôt** : `isofall15/voiresto` (public). Adresse de l'origine sur l'ordinateur : `git remote set-url origin https://github.com/isofall15/voiresto.git`. Vercel (6.2) doit être relié à **ce** dépôt et non à `voiresto-archive-prive` (reconnexion faite le 10/12/2026).

☑ **Adresse e-mail du compte GitHub** : « Keep my email addresses private » et « Block command line pushes that expose my email » cochés le 10/12/2026 (`github.com/settings/emails`). **À ne jamais décocher** : sinon GitHub écrit l'adresse du propriétaire dans les commits de fusion qu'il crée. Après chaque fusion, relire l'auteur et le committeur du commit : `git log origin/main -3 --format='%h | %ae | %ce'` ne doit montrer que l'adresse en `users.noreply.github.com`.

### 6.2 Vercel

☐ **Liaison à GitHub.** Projet, **Settings**, **Git** : le dépôt connecté est le bon ; **Production Branch** = `main` ; les déploiements des autres branches (aperçus) sont actifs.

☐ **Variables d'environnement.** Projet, **Settings**, **Environment Variables**. Pour **chaque** variable de la liste de [environments.md](environments.md) (section 2) : choisir les portées. Une variable de production n'a **que** la portée « Production » ; une variable de préproduction n'a **que** la portée « Preview ».

| Variable | Production | Preview (préproduction) |
| --- | --- | --- |
| `APP_ENV` | `production` | `staging` |
| `NEXT_PUBLIC_SITE_URL` | `https://www.voiresto.com` | l'adresse de l'aperçu ou du sous-domaine de préproduction, en HTTPS |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | projet de **production** | projet de **préproduction** |
| `SUPABASE_SERVICE_ROLE_KEY` | clé de service du projet de production | clé de service du projet de préproduction |
| `PRODUCTION_SUPABASE_URLS` | adresse du projet de production | **la même** (c'est la liste que le garde-fou interdit à la préproduction) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | base de limitation de débit de production | base distincte |
| `CRON_SECRET` | secret propre à la production (32 caractères au moins) | inutile (la tâche ne tourne pas sur les aperçus) |
| `SECURITY_HMAC_KEY` | clé propre à la production | clé propre à la préproduction |
| `SMTP_*` | service d'envoi de production | service d'essai |
| `PAYMENT_PROVIDERS` | vide tant que les paiements ne sont pas ouverts | vide, ou `mock` |

Pour chaque secret, activer l'option **Sensitive** si Vercel la propose (la valeur n'est alors plus lisible après coup). **Ne jamais copier un secret d'un environnement vers l'autre.** Après tout changement de variable : **redéployer**.

☐ **Protection des aperçus.** **Settings**, **Deployment Protection** : **Vercel Authentication** reste activée pour les aperçus (les adresses d'aperçu demandent une connexion Vercel) ; la production reste publique. Pour le test de fumée de préproduction : même page, section **Protection Bypass for Automation**, créer un secret (un nom parlant, par exemple « essai-deploiement »). Vercel le met dans la variable `VERCEL_AUTOMATION_BYPASS_SECRET` des déploiements ; **le copier directement dans son terminal** (section 5.3). Régénérer ou supprimer ce secret invalide les déploiements précédents.

☐ **Version de Node.** **Settings**, **General**, **Node.js Version** : la même que `.nvmrc` du dépôt.

☐ **Tâche planifiée.** **Settings**, **Cron Jobs** : une tâche `/api/cron/expire-subscriptions`, « At 03:00 AM UTC » (une fois par jour, seule fréquence permise par l'offre gratuite). `CRON_SECRET` existe en Production : Vercel l'envoie dans l'en-tête `Authorization` ; sans lui la route répond 401 (le test de fumée le contrôle). Détails dans [cron.md](cron.md).

### 6.3 Supabase, projet de production

Console du projet « voiresto » (région `eu-west-1`). **Vérifier le nom du projet et la région en haut de l'écran avant chaque réglage.** Mêmes réglages, ensuite, pour la préproduction (avec ses propres valeurs).

☐ **Adresses autorisées.** **Authentication**, **URL Configuration** :
- **Site URL** : `https://www.voiresto.com`.
- **Redirect URLs** : seulement `https://www.voiresto.com` (le site n'utilise ni lien magique ni retour d'un fournisseur externe : l'inscription et la réinitialisation se font par un **code** saisi sur le site). Aucun joker (`*`), aucune adresse `localhost`, aucun autre domaine.

☐ **Confirmations.** **Authentication**, **Sign In / Providers** (ou **Providers**), **Email** : **Confirm email** activé ; longueur minimale du mot de passe **8** avec lettres et chiffres. **Phone** : **Confirm phone** **activé** même si le téléphone n'est pas utilisé (constat F4 : sans lui, le service répond « ce compte existe déjà » à l'inscription, ce qui révèle les comptes) ; l'inscription par téléphone reste fermée.

☐ **Durée du jeton.** **Authentication**, **Sessions** (ou **JWT Keys / Settings**) : **JWT expiry** à **900** secondes (constat F5). La rotation des jetons de rafraîchissement reste active.

☐ **Limites de débit.** **Authentication**, **Rate Limits** (constat F1). Relever les valeurs affichées et les noter dans le journal. Valeurs de départ prudentes (celles d'origine de Supabase, **à ne pas relever**) : connexions et inscriptions **30 par 5 minutes et par adresse IP**, vérifications de code **30 par 5 minutes et par adresse IP**, renouvellements de session 150 par 5 minutes. La limite d'envoi d'e-mails par heure doit être **cohérente avec le trafic attendu** une fois le SMTP personnalisé actif. Attention : le site appelle lui aussi ce service ; des limites trop basses bloqueraient de vrais utilisateurs. Si une protection plus forte est voulue : défi anti-robot (décision séparée, voir le rapport de la campagne d'attaque, constat F8).

☐ **E-mails.** **Authentication**, **Emails**, **SMTP Settings** : SMTP personnalisé **actif**, expéditeur « Voiresto » sur le domaine vérifié, port 587 (STARTTLS) ou 465 selon le prestataire. Modèles d'e-mail et essai : [email.md](email.md), sections 3 et 4. Un essai d'inscription **réelle** (adresse de confiance, code reçu et saisi) valide l'ensemble.

☐ **Double authentification.** **Authentication**, **Multi-Factor** (ou **Sign In / Providers**) : **TOTP** activé pour l'enrôlement **et** la vérification (les administrateurs s'enrôlent avec une application d'authentification) ; **Phone** désactivé. Le compte superadministrateur a son propre enrôlement : [admin-bootstrap.md](admin-bootstrap.md).

☐ **Clés.** **Project Settings**, **API** (ou **API Keys**) : la clé **service_role** (ou « secret ») n'existe que dans les variables de Vercel (portée Production) ; la clé publique (« anon » ou « publishable ») est la seule à figurer dans les variables `NEXT_PUBLIC_*`. Le test de fumée et `npm run test:build-output` vérifient qu'aucune clé secrète ne se trouve dans le code envoyé au navigateur. En cas de doute sur une fuite : générer de nouvelles clés dans Supabase, les saisir dans Vercel, redéployer.

☐ **Journal.** Noter dans [environments.md](environments.md) (section 9) la date de chaque réglage et la valeur non secrète relevée (jamais une clé, un mot de passe ou un code).

### 6.4 Domaine et DNS

Voir [dns.md](dns.md) (enregistrements, sous-domaines, HTTPS, HSTS).

## 7. Fichiers de configuration (état au 10/12/2026)

| Fichier | Rôle | Remarque |
| --- | --- | --- |
| `package.json`, `package-lock.json` | Dépendances exactes (`save-exact`), scripts (`check`, `smoke`, `scan:secrets`…) | `npm ci` : installation strictement conforme au verrou |
| `.npmrc`, `.nvmrc` | Versions exactes ; paquets publiés depuis 7 jours au moins ; version de Node | Même Node que Vercel |
| `next.config.ts` | Validation de l'environnement au démarrage, en-têtes de sécurité dont HSTS, redirections de langue | HSTS d'un an avec sous-domaines, **sans préchargement** |
| `vercel.json` | Région `dub1` (celle de la base de production), tâche planifiée quotidienne à 03:00 UTC | Test : `tests/security/vercel-config.test.ts` |
| `tsconfig.json`, `postcss.config.mjs`, `eslint.config.mjs` | TypeScript strict, Tailwind, règles de qualité et frontières entre fonctionnalités | |
| `.gitignore`, `.vercelignore` | Aucun fichier `.env*` versionné ; `docs/`, `tests/`, `prompts/` jamais envoyés à Vercel | |
| `.env.example` | Noms de variables, **aucune valeur** | Test : `tests/security/deployment-config.test.ts` (parité avec la validation) |
| `.gitleaks.toml` | Règles gitleaks par défaut + deux exceptions étroites (valeurs d'essai des tests) | Test : `tests/security/ci-workflow.test.ts` |
| `supabase/config.toml` | Pile **locale** uniquement | Jamais poussé vers un projet hébergé |
| PWA (`public/`, `scripts/pwa/`) | Service worker et manifeste | [pwa.md](pwa.md) |

## 8. Ce qui reste hors de portée de ce poste

- Les gestes de la section 6 (tableaux de bord) : à faire par le propriétaire, un par un, avec sa date au journal.
- La **connexion sur l'aperçu de préproduction** : elle suppose une seconde base Upstash (un second compte gratuit) ; non faite (section 10).
- Le **préchargement HSTS** : seulement avec l'accord écrit du propriétaire ([dns.md](dns.md), section 5).
- **Vercel : offre gratuite (Hobby).** À ma connaissance, elle est réservée à un usage non commercial : à vérifier dans les conditions de Vercel avant l'ouverture des paiements (passage éventuel à l'offre Pro).

## 9. Journal des déploiements et réglages

| Date | Cible | Opération | Résultat |
| --- | --- | --- | --- |
| 10/12/2026 | Production | Migrations F3 et F7, envoi du code (commit 652de7a) | Six contrôles de la base sur six ; voir [environments.md](environments.md), section 9 |
| 10/12/2026 | Production | Test de fumée (`npm run smoke -- https://www.voiresto.com`) | 14 vérifications sur 14 |
| 10/12/2026 | Production | Console Supabase relue : F1 (limites de débit) et F4 (confirmation du téléphone) déjà conformes ; F5 : durée du jeton d'accès **3 600 → 900 secondes** (relue après rechargement) | Test de fumée de la production : 14 vérifications sur 14 |
| 10/12/2026 | Production | Console Supabase relue sans modification : adresse du site, e-mails personnalisés (Brevo, expéditeur « Voiresto »), double authentification TOTP | Conforme au guide ; seul écart : l'adresse de retour finit par `/**` (le site n'utilise aucun lien de retour : à resserrer sur décision du propriétaire) |
| 10/12/2026 | Préproduction | Projet Supabase réveillé depuis la console (il était en pause) puis 9 migrations appliquées (`20261203100000` à `20261210120000`) | « Remote database is up to date » ; contrôles F7 6/6 et administration 6/6 ; voir [environments.md](environments.md), section 9 |
| 10/12/2026 | Préproduction | 10 variables Vercel en portée « Preview » (6 publiques en type Config, 4 secrets en type Secret), aucune variable de production touchée | Liste relue : 10 « Preview », 16 « Production » |
| 10/12/2026 | Préproduction | Branche `preprod` poussée, aperçu construit par Vercel (commit a4d625d) | Prêt ; adresse conforme à `NEXT_PUBLIC_SITE_URL` ; accès sans connexion redirigé vers la connexion Vercel |
| 10/12/2026 | Préproduction | Test de fumée de l'aperçu avec le jeton « Protection Bypass for Automation » et `--production-host` | **15 vérifications sur 15** (séparation des environnements : aucune adresse de production dans le code) |
| 10/12/2026 | GitHub | Historique nettoyé (`prompts/` retiré de tous les commits, e-mail des commits remplacé par l'adresse anonyme de GitHub), ancien dépôt renommé `voiresto-archive-prive` (privé), nouveau dépôt `voiresto` créé et envoyé ; sauvegarde complète de l'ancien historique dans `C:\SaaS\sauvegardes\nearesto-avant-nettoyage-2026-12-10.bundle` (hors dépôt) | 76 commits, 0 fichier `prompts/`, gitleaks sans fuite, différence avec l'ancien dernier commit = les 28 fichiers de `prompts/` |
| 10/12/2026 | Vercel | Reconnexion au nouveau dépôt (Settings, Git : déconnexion puis connexion) ; branche `preprod` recréée (commit vide propre) | Aperçu construit et protégé ; production inchangée (200) |
| 10/12/2026 | GitHub | Contrôles automatiques du nouveau dépôt (commit `c218650`) | Trois contrôles verts (6 min, 3 min, 26 min) |
| 10/12/2026 | GitHub | Dépôt **rendu public** (accord explicite du propriétaire) | Dépôt 200, `prompts/` 404, archive 404 sans connexion |
| 10/12/2026 | GitHub | Règle « main protégée » créée (demande de fusion + trois contrôles, pas de réécriture ni de suppression, pas de contournement) et approbation des contributeurs extérieurs exigée | Règles relues par `gh api repos/isofall15/voiresto/rules/branches/main` |
| 10/12/2026 | GitHub | Première demande de fusion (n° 1, documentation) fusionnée en « squash » : le commit de fusion créé par GitHub portait l'adresse du propriétaire. Commit remplacé (même contenu, adresse anonyme) après désactivation temporaire de la règle de protection par le propriétaire, règle réactivée aussitôt | 79 commits publics, tous à l'adresse anonyme (auteur et committeur) ; ancien commit atteignable par son adresse directe jusqu'à purge par le support GitHub |
| 10/12/2026 | GitHub | Le propriétaire a coché « Keep my email addresses private » dans les réglages de son compte | Fusion suivante (n° 2, F8) en « rebase » : auteur et committeur anonymes |
| 10/12/2026 | Vercel | Déploiement de production du correctif F8 (commit `ee71598`) | Test de fumée de la production : **14 vérifications sur 14** |
| 11/12/2026 | GitHub | Demande 20 (répétition vingt fois des parcours de compte) fusionnée en « rebase » après trois contrôles verts et 3 080 parcours rejoués sans échec | Auteur et committeur à l'adresse anonyme |
| 11/12/2026 | Production | Demande 21 (relecture des traductions, commit `242acce`) fusionnée sur feu vert explicite du propriétaire ; Vercel déploie | Textes espagnols et portugais servis en une minute ; test de fumée de la production : **14 vérifications sur 14** ; les cinq langues répondent 200 |

## 10. Aperçu de préproduction : mode d'emploi et pièges rencontrés le 10/12/2026

- **Vercel ne redéploie pas un commit déjà déployé.** Une branche créée sur le commit de `main` ne produit aucun aperçu. La branche `preprod` porte donc un **commit vide qui lui est propre** (`git commit-tree <arbre> -p <parent>`, puis poussée sur `refs/heads/preprod`) : aucun fichier ne change et `main` n'est pas touchée.
- **Collage des variables par blocs.** Dans « Add Environment Variable », coller un contenu `.env` dans le champ **Key** remplit toutes les lignes. Le type (Secret ou Config) et la portée (**Preview seul**) valent pour tout le collage : deux collages (publiques, secrets). Les blocs sont préparés dans le presse-papiers par un script qui valide l'ensemble avec le vrai schéma du site et **n'affiche aucune valeur**. Ne rien copier entre la préparation et le collage.
- **La fenêtre d'ajout de Vercel ne s'affiche pas correctement dans le panneau étroit de l'application** : la faire dans un navigateur à pleine taille.
- **Upstash : une seule base gratuite.** Le site exige `UPSTASH_REDIS_REST_URL` et `UPSTASH_REDIS_REST_TOKEN`, même en préproduction. Réutiliser la base de production aurait copié un secret d'un environnement à l'autre. L'aperçu reçoit donc une adresse factice (`.invalid`) et un jeton aléatoire ; le limiteur étant « fermé » sur les routes d'authentification, la connexion et l'inscription y sont refusées, et les pages publiques fonctionnent. Pour essayer la connexion en préproduction : créer une seconde base Upstash (autre compte gratuit), puis remplacer ces deux variables (portée Preview) et redéployer.
- **Jeton de contournement.** Dans « Protection Bypass for Automation » → « Add Secret », le premier champ **est le secret** (généré, 32 caractères) : n'y rien écrire ; le nom va dans le champ de note. Le jeton est copié par le bouton de copie de Vercel, **jamais collé dans une conversation** ; le test de fumée peut le lire dans le presse-papiers (puis le vider) au lieu d'une saisie dans le terminal.
- **L'adresse de la branche** est `<projet>-git-<branche>-<équipe>.vercel.app` : ici `nearesto-git-preprod-isofall15.vercel.app`, vérifiée dans le déploiement. Elle est dans `NEXT_PUBLIC_SITE_URL` (Preview) ; l'autre adresse de chaque déploiement change à chaque construction.
