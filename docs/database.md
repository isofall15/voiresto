# Base de données

- **Statut :** le schéma du périmètre « comptes, droits et géographie » est **réalisé** (phase 6, migrations de `supabase/migrations/`) ; la section 0 en donne l'état réel et les écarts avec la conception initiale. Le reste du schéma (restaurants, menus, abonnements, paiements, publicité, notifications, audit) reste à concevoir en détail au prompt 07 et suivants.
- **Date :** 19 novembre 2026.
- **Sources :** cahier des charges, parties 9.3 et 14 ; CLAUDE.md, sections 3 et 5.
- **Documents liés :** [architecture.md](architecture.md), [roles-permissions.md](roles-permissions.md), [security.md](security.md), [geography-strategy.md](geography-strategy.md), [pricing-currency-policy.md](pricing-currency-policy.md).

Les noms de tables et de colonnes sont en anglais, les commentaires en français (CLAUDE.md, section 1). Les noms de fonctions SQL cités sont provisoires.

## 0. Schéma réel (phase 6) et écarts avec la conception initiale

Les migrations ci-dessous sont **la source de vérité** du schéma ; ce document la décrit. En cas de différence entre une section de conception (sections 3 à 10) et cette section, c'est cette section qui prévaut.

### 0.1. Migrations

Une migration par sujet cohérent, avec un commentaire d'en-tête qui explique son but. Elles sont rejouées depuis zéro à chaque `npm run test:db` (`supabase db reset`).

| Migration | Contenu |
| --- | --- |
| `20261119211000_extensions_and_utilities.sql` | Extensions `postgis`, `pgcrypto`, `citext`, `pg_trgm` (schéma `extensions`) ; schéma `private` ; `private.set_updated_at()` et `private.assert_valid_timezone()` |
| `20261119211100_revoke_default_privileges.sql` | Retire à `anon` et `authenticated` les privilèges par défaut du schéma `public` (tables, séquences, fonctions) ; retire `EXECUTE` à `PUBLIC` sur les fonctions futures |
| `20261119211200_enums.sql` | Types `app_role`, `economic_zone`, `phone_policy`, `payment_method`, `hierarchy_level` |
| `20261119211300_profiles.sql` | `profiles` |
| `20261119211400_roles_and_permissions.sql` | `user_roles`, `permissions`, `role_permissions`, `user_permissions` et leurs protections |
| `20261119211500_permissions_catalog.sql` | Catalogue de 25 permissions (dont 7 réservées) et permissions du superadministrateur |
| `20261119211600_currencies_and_countries.sql` | `currencies`, `countries`, `country_admin_levels`, `country_payment_methods` |
| `20261119211700_administrative_regions.sql` | `administrative_regions` et ses contrôles de hiérarchie |
| `20261119211800_explicit_grants_and_rls_audit.sql` | Droits explicites du rôle serveur ; **fait échouer la migration** si une table de `public` n'a pas la RLS activée et forcée ou si `anon` ou `authenticated` détient un privilège |

Données de départ (`supabase/seed/`, idempotentes) : `001_currencies.sql` (12 devises) et `002_countries.sql` (24 pays). Leurs sources sont citées dans [geography-strategy.md](geography-strategy.md), section 4.3.

### 0.2. Écarts avec la conception de la phase 1

Les prompts de réalisation précisent le schéma plus finement que la conception initiale. Chaque écart est assumé et listé ici.

| Sujet | Conception initiale | Réalisé | Raison et conséquence |
| --- | --- | --- | --- |
| E-mail dans `profiles` | Non dupliqué : reste dans `auth.users` | Colonne `email` (`citext`, unique, obligatoire) | Exigé par le prompt (colonnes identiques aux champs d'inscription). **Donnée personnelle dupliquée** : copie de `auth.users.email`, à alimenter et resynchroniser par le déclencheur d'inscription (phase d'authentification) ; aucun client ne pourra la modifier (privilèges de colonnes, prompt 08) |
| Téléphone du profil | `phone_country_id` et `phone_e164` | Une colonne `phone`, format E.164 contrôlé, facultative | Prompt ; le pays se déduit de l'indicatif |
| État du compte | Énumération `account_status` | Booléen `is_active` | Prompt ; deux états suffisent aujourd'hui |
| Langue du profil | Table `languages` | Colonne `preferred_locale` avec contrainte (`fr`, `en`, `es`, `pt`, `ar`) | Prompt ; la table `languages` n'est pas créée (la gestion des langues par l'administration relève d'une phase ultérieure) |
| Rôles applicatifs | `app_role` : `owner`, `admin`, `superadmin` | `visitor`, `restaurateur`, `admin`, `superadmin` | Prompt. `visitor` désigne l'absence d'identité et n'est attribué à personne ; `restaurateur` remplace `owner` |
| Modèle de permissions | `permissions` et `user_permissions` | Plus `role_permissions` (permissions détenues d'office par un rôle) | Prompt. Le superadministrateur détient d'office les 25 permissions ; un test vérifie que toute nouvelle permission lui est donnée |
| Subdivisions | `administrative_units` avec `administrative_unit_names` et `geo_import_batches` | **`administrative_regions`**, noms traduits en `jsonb` (`translations`), provenance dans les colonnes `source` et `data_version` | Prompt (et prompts 07 et 13, qui citent `administrative_regions`). Moins de tables ; la traçabilité d'import détaillée (licence, empreinte) pourra être ajoutée par migration au prompt 13 si besoin |
| Niveau d'une unité | `level_id` | `level_id` (clé étrangère composite avec le pays) | Identique au principe ; la clé composite garantit que le niveau est du même pays |
| `country_admin_levels` | `slot` | `hierarchy_level` (énumération) | Même rôle, nom plus explicite |
| Pays | `is_enabled`, `phone_required_at_signup` (booléen), `bounding_box` | `is_active`, `phone_policy` (énumération `required`/`optional`), `default_locale` ; **pas** d'`bounding_box` | Prompt. L'emprise (plausibilité des coordonnées) sera ajoutée avec les restaurants. Tous les pays sont créés inactifs |
| Extensions | `postgis`, `pgcrypto`, `citext`, `pg_trgm` (schéma `extensions`) ; `unaccent` et `btree_gist` seront ajoutées avec les tables qui en ont besoin ; pgTAP pour les tests |
| Fonctions d'aide | Schéma `private` | Idem : `private.set_updated_at()` et `private.assert_valid_timezone()` | Conforme |

### 0.3. Garanties de la base

- **RLS activée et forcée sur chaque table**, sans politique : l'accès est refusé à `anon` et `authenticated` (les politiques arrivent au prompt 08). Un test pgTAP générique échoue pour toute table de `public` sans RLS forcée, et la dernière migration vérifie la même chose à l'application.
- **Aucun privilège par défaut** pour `anon` et `authenticated` sur le schéma `public` ; seul `service_role` (clé secrète, serveur) accède aux tables. Chaque droit sera accordé explicitement avec sa politique.
- **Formats contrôlés par `CHECK`** : e-mail, téléphone E.164, langue, codes ISO, indicatif, fuseau (en plus d'un contrôle d'existence dans la base IANA du serveur), noms par langue, codes de niveau.
- **Hiérarchie sans cycle** : le parent et le niveau d'une unité appartiennent au même pays (clés étrangères composites) ; le niveau du parent est strictement plus haut que celui de l'unité ; une unité sans parent est du premier niveau. Un niveau déjà utilisé ne peut plus changer de profondeur.
- **Permissions réservées** : jamais détenues par un autre rôle que `superadmin`, jamais accordées individuellement. **Le dernier superadministrateur** ne peut être ni retiré, ni rétrogradé, ni supprimé avec son profil.
- **Fonctions** : toutes dans `private`, sans droit d'exécution pour personne d'autre que leur propriétaire (les déclencheurs n'en ont pas besoin), avec un `search_path` vide.

## 1. Conventions

| Sujet | Convention |
| --- | --- |
| Nommage | `snake_case`, tables au pluriel, colonnes au singulier, clés étrangères nommées `<table_au_singulier>_id` |
| Clés primaires | `uuid` généré par la base. Exception justifiée : les tables de référence dont la clé naturelle est un code normalisé et stable (`currencies.code`, `permissions.code` ; `languages.code` si la table `languages` est créée un jour) utilisent ce code, plus lisible et sans jointure inutile |
| Horodatage | `timestamptz`, stocké en UTC. Colonnes `created_at` et `updated_at` (mise à jour par déclencheur). Suppression logique par `deleted_at` lorsque l'historique doit être conservé |
| Heures de service | Type `time` sans fuseau, interprété dans le fuseau IANA du restaurant (colonne `timezone`). Un intervalle dont la fin précède le début traverse minuit |
| Montants | Entiers (`bigint`) dans l'unité minimale de la devise, avec le code de devise ISO 4217 associé. Aucun nombre à virgule flottante. Pour le franc CFA (XOF, XAF), l'unité minimale est le franc : 3 000 FCFA sont stockés `3000` |
| Statuts | Types énumérés PostgreSQL (section 3). Aucune chaîne libre pour un statut |
| Intégrité | Clés étrangères systématiques, `NOT NULL` par défaut, contraintes `CHECK` pour les bornes (latitude, longitude, longueurs, formats), index sur chaque clé étrangère |
| Suppression | `ON DELETE RESTRICT` par défaut ; `CASCADE` uniquement pour les dépendances sans valeur propre. Les données financières et d'audit ne sont jamais supprimées en cascade |
| Sécurité | RLS activée dès la création de chaque table du schéma exposé ; aucune politique signifie aucun accès. Les tables internes vivent dans un schéma non exposé (`private`) |
| Migrations | Fichiers `supabase/migrations/AAAAMMJJHHMMSS_description.sql`, une préoccupation par fichier, uniquement vers l'avant (une erreur se corrige par une nouvelle migration). Une migration qui crée une table active sa RLS dans le même fichier |
| Jeux de données | `supabase/seed/` : pays, géographie, devises, tarifs. Scripts idempotents |
| Extensions | `postgis`, `pg_trgm`, `unaccent`, `btree_gist` (contraintes d'exclusion), pgTAP pour les tests |

Un identifiant `uuid` aléatoire fragmente les index des très grosses tables. Une génération ordonnée dans le temps pourra être étudiée pour `restaurants`, `payments` et `audit_logs` lors de la montée en charge ([scalability.md](scalability.md)).

## 2. Diagrammes entité-relation

### 2.1. Identité, géographie, restaurants et menus

```mermaid
erDiagram
  PROFILES ||--o{ USER_ROLES : "possède"
  PROFILES ||--o{ USER_PERMISSIONS : "reçoit"
  PERMISSIONS ||--o{ USER_PERMISSIONS : "catalogue"
  PROFILES ||--o{ RESTAURANTS : "est propriétaire de"
  COUNTRIES ||--o{ COUNTRY_ADMIN_LEVELS : "définit"
  COUNTRIES ||--o{ ADMINISTRATIVE_REGIONS : "contient"
  COUNTRY_ADMIN_LEVELS ||--o{ ADMINISTRATIVE_REGIONS : "type de niveau"
  ADMINISTRATIVE_REGIONS ||--o{ ADMINISTRATIVE_REGIONS : "parent de"
  ADMINISTRATIVE_REGIONS ||--o{ RESTAURANTS : "localise"
  COUNTRIES ||--o{ RESTAURANTS : "accueille"
  RESTAURANTS ||--o{ RESTAURANT_PHOTOS : "possède"
  RESTAURANTS ||--|{ MENU_CATEGORIES : "organise"
  MENU_CATEGORIES ||--o{ RESTAURANT_MENUS : "contient"

  PROFILES {
    uuid id PK
    text full_name
    text phone
    text preferred_locale FK
    boolean is_active
  }
  RESTAURANTS {
    uuid id PK
    uuid owner_id FK
    text slug UK
    text name
    restaurant_status status
    timestamptz visible_until
    uuid country_id FK
    uuid admin_unit_id FK
    uuid_array admin_path
    numeric latitude
    numeric longitude
    geography location
  }
  MENU_CATEGORIES {
    uuid id PK
    uuid restaurant_id FK
    meal_service service
    time start_time
    time end_time
    boolean is_active
  }
  RESTAURANT_MENUS {
    uuid id PK
    uuid category_id FK
    text name
    boolean is_active
  }
  ADMINISTRATIVE_REGIONS {
    uuid id PK
    uuid country_id FK
    uuid level_id FK
    uuid parent_id FK
    text name
  }
```

### 2.2. Abonnements, paiements, publicité, notifications et audit

```mermaid
erDiagram
  RESTAURANTS ||--|| SUBSCRIPTIONS : "a un abonnement"
  PLANS ||--o{ PLAN_PRICES : "versions de tarifs"
  CURRENCIES ||--o{ PLAN_PRICES : "en devise"
  PLANS ||--o{ SUBSCRIPTIONS : "souscrit"
  SUBSCRIPTIONS ||--o{ PAYMENTS : "est réglé par"
  PLAN_PRICES ||--o{ PAYMENTS : "tarif appliqué"
  PAYMENT_PROVIDERS ||--o{ PAYMENTS : "traite"
  PAYMENTS ||--o{ PAYMENT_TRANSACTIONS : "journalise"
  PAYMENT_WEBHOOK_EVENTS ||--o{ PAYMENT_TRANSACTIONS : "origine"
  RESTAURANTS ||--o{ SPONSORED_RESTAURANTS : "peut être sponsorisé"
  PAYMENTS ||--o| SPONSORED_RESTAURANTS : "finance"
  PROFILES ||--o{ NOTIFICATIONS : "reçoit"
  PROFILES ||--o{ AUDIT_LOGS : "agit"
  PROFILES ||--o{ PAYMENTS : "initie"

  SUBSCRIPTIONS {
    uuid id PK
    uuid restaurant_id FK
    uuid plan_id FK
    char currency_code FK
    bigint amount_minor
    subscription_status status
    timestamptz current_period_end
    uuid last_payment_id FK
  }
  PAYMENTS {
    uuid id PK
    uuid subscription_id FK
    bigint amount_minor
    char currency_code FK
    payment_status status
    text provider_code FK
    text provider_payment_ref
    text idempotency_key UK
  }
  PAYMENT_TRANSACTIONS {
    uuid id PK
    uuid payment_id FK
    transaction_type type
    bigint amount_minor
    text provider_transaction_ref
  }
  PLAN_PRICES {
    uuid id PK
    uuid plan_id FK
    char currency_code FK
    bigint amount_minor
    price_status status
    timestamptz valid_from
  }
```

Les relations de l'identité, de la géographie et des menus sont reprises du schéma précédent ; les tables `advertisements`, `platform_settings`, `rate_limit_counters` et `scheduled_job_runs` n'ont pas de relation structurante et ne sont pas dessinées.

## 3. Types énumérés

| Type | Valeurs |
| --- | --- |
| `app_role` | `visitor`, `restaurateur`, `admin`, `superadmin` (réalisé en phase 6 ; `visitor` n'est attribué à personne) |
| `account_status` | `active`, `suspended` (**non créé** : remplacé par `profiles.is_active`, section 0.2) |
| `restaurant_status` | `draft`, `active`, `inactive`, `suspended` |
| `meal_service` | `breakfast`, `lunch`, `snack`, `dinner` |
| `subscription_status` | `pending`, `active`, `expired`, `suspended`, `canceled`, `payment_failed` |
| `payment_status` | `pending`, `succeeded`, `failed`, `canceled`, `refunded`, `partially_refunded` |
| `payment_purpose` | `subscription`, `sponsorship` |
| `payment_method` | `wave`, `orange_money`, `mtn_momo`, `other_mobile_money`, `card` (réalisé) |
| `transaction_type` | `charge`, `refund` |
| `transaction_status` | `pending`, `succeeded`, `failed` |
| `price_status` | `draft`, `validated`, `retired` |
| `notification_type` | `subscription_expiring`, `subscription_expired`, `payment_succeeded`, `payment_failed`, `restaurant_suspended`, `restaurant_reactivated` |
| `notification_channel` | `in_app`, `email` |
| `notification_status` | `pending`, `sent`, `failed`, `read` |
| `advertisement_status` | `draft`, `active`, `paused`, `ended` |
| `sponsorship_status` | `pending`, `active`, `ended`, `canceled` |
| `suggestion_status` | `pending`, `approved`, `rejected` |
| `text_direction` | `ltr`, `rtl` |
| `phone_policy` | `required`, `optional` (réalisé en phase 6) |
| `hierarchy_level` | `region`, `department`, `arrondissement`, `commune`, `locality` (réalisé en phase 6) |
| `economic_zone` | `uemoa`, `cemac`, `other` (réalisé) |
| `audit_outcome` | `success`, `denied`, `error` |

Les statuts du cahier (partie 6.2) sont tous représentés : en attente (`pending`), actif (`active`), expiré (`expired`), suspendu (`suspended`), annulé (`canceled`), échec de paiement (`payment_failed`). L'ajout d'une valeur à un type énuméré est une migration simple ; la suppression ou le renommage ne l'est pas, d'où le soin apporté à ces listes.

### Cycle de vie d'un restaurant

```mermaid
stateDiagram-v2
  [*] --> draft : création
  draft --> active : paiement confirmé
  active --> inactive : expiration, retrait volontaire ou désactivation
  inactive --> active : paiement confirmé ou réactivation
  active --> suspended : suspension par un administrateur
  inactive --> suspended : suspension par un administrateur
  suspended --> inactive : levée de la suspension
```

- **`inactive` et `suspended` ne sont pas équivalents.** `inactive` est récupérable par le restaurateur (paiement) ; `suspended` ne l'est que par un administrateur (modération).
- **La visibilité publique** exige `status = 'active'`, `visible_until` postérieur à l'instant courant et `deleted_at` vide. Ce prédicat est défini une seule fois (fonction ou vue) et réutilisé partout.
- **Passage à `active` :** réservé aux fonctions système (confirmation de paiement) et aux administrateurs ; le restaurateur ne peut ni modifier `status` ni `visible_until` directement.

## 4. Tables prévues par le cahier

Le cahier (partie 9.3) en liste quinze. Une seule change de nom, avec justification : `administrative_regions` devait devenir `administrative_units` (nom initialement proposé ; abandonné en phase 6, voir la section 0.2), car la table doit représenter des niveaux de profondeur variable selon le pays, pas seulement des régions ([geography-strategy.md](geography-strategy.md)).

### 4.1. `profiles`

Un profil par compte Supabase Auth, avec EXACTEMENT les champs du formulaire d'inscription (la confirmation du mot de passe n'est jamais stockée).

| Colonne | Type et contraintes |
| --- | --- |
| `id` | `uuid`, clé primaire, référence `auth.users(id)` avec suppression en cascade |
| `full_name` | `text`, obligatoire, 1 à 120 caractères, sans espace en début ou fin, sans caractère de contrôle |
| `email` | `citext`, unique (insensible à la casse), obligatoire, 254 caractères au plus, format contrôlé |
| `phone` | `text`, facultatif, format E.164 (`+`, puis 7 à 15 chiffres, le premier non nul) |
| `preferred_locale` | `text`, `fr` par défaut, parmi `fr`, `en`, `es`, `pt`, `ar` |
| `is_active` | `boolean`, vrai par défaut ; faux si le compte est suspendu |
| `created_at`, `updated_at` | `timestamptz` ; `updated_at` est tenu par déclencheur |

- Le mot de passe n'existe que dans Supabase Auth, haché. L'adresse e-mail y reste la source de vérité ; la colonne `email` en est une copie (voir la section 0.2).
- Le déclencheur d'inscription (création du profil et du rôle `restaurateur` dans la même transaction, depuis des métadonnées traitées comme non fiables) viendra avec la phase d'authentification.

### 4.2. Rôles et permissions

| Table | Contenu |
| --- | --- |
| `user_roles` | `(user_id, role)` clé primaire composite ; `granted_by`, `granted_at`. Un utilisateur peut cumuler plusieurs rôles |
| `permissions` | `code` (clé primaire, forme `ressource:opération`), `description`, `is_reserved` |
| `role_permissions` | `(role, permission_code)` : permissions détenues d'office par un rôle (toutes pour `superadmin`) |
| `user_permissions` | `(user_id, permission_code)` : permissions individuelles ; `granted_by`, `granted_at` |

Les rôles ne sont jamais lus depuis les métadonnées modifiables par l'utilisateur. Voir [roles-permissions.md](roles-permissions.md).

### 4.3. `currencies`, `countries`, `country_admin_levels`, `country_payment_methods`

| Table | Colonnes principales |
| --- | --- |
| `currencies` | `code` (ISO 4217, clé primaire), `name` (anglais ISO), `decimals` (0 à 4) |
| `countries` | `id`, `iso2`, `iso3` (uniques), `names` (`jsonb` : les cinq langues, toutes obligatoires), `dial_code` (chiffres, sans `+`), `currency_code`, `default_timezone` (IANA, vérifié), `default_locale`, `phone_policy`, `is_active` (faux par défaut), `economic_zone` |
| `country_admin_levels` | `id`, `country_id`, `depth` (1 = niveau le plus haut), `code`, `labels` (`jsonb`, au moins une langue), `hierarchy_level` (niveau du cahier correspondant, facultatif et unique par pays), `is_required` |
| `country_payment_methods` | `(country_id, method)` clé primaire, `is_active` (faux par défaut) |

Les valeurs de `countries` et `currencies` (indicatifs, fuseaux, devises, noms) sont importées depuis des sources officielles et vérifiées, jamais saisies de mémoire ([geography-strategy.md](geography-strategy.md), section 4.3). Les 24 pays sont chargés inactifs : un pays n'est activé qu'après l'import et la relecture de ses subdivisions.

### 4.4. `administrative_regions`

Table hiérarchique unique pour les subdivisions de tous les pays ([geography-strategy.md](geography-strategy.md)).

| Colonne | Contenu |
| --- | --- |
| `id`, `country_id` | Identifiant et pays |
| `parent_id` | Unité parente, du même pays (clé étrangère composite `(country_id, parent_id)`) ; nul pour une unité du premier niveau |
| `level_id` | Niveau du pays (`country_admin_levels`), du même pays (clé étrangère composite) |
| `code` | Code officiel de la source, unique par pays et par niveau lorsqu'il existe |
| `name`, `translations` | Nom officiel ; noms par langue (`jsonb`, langues autorisées : les cinq) |
| `source`, `data_version` | Provenance et version des données (obligatoires) |
| `centroid` | `geography(Point, 4326)`, facultatif (aucun polygone) |
| `is_active`, `created_at`, `updated_at` | Suivi |

Index : `(country_id, parent_id, level_id)`, `(country_id, level_id)`, trigramme GIN sur `name`, unicité `(country_id, level_id, code)` lorsque le code existe.

### 4.5. `restaurants`

| Colonne | Contenu |
| --- | --- |
| `id`, `owner_id` | Identifiant et propriétaire principal unique (référence `profiles`) |
| `slug` | Identifiant d'URL unique, en minuscules, immuable après la première publication |
| `name` | Nom, obligatoire |
| `description`, `description_locale` | Description facultative en texte brut, avec la langue de rédaction |
| `status`, `visible_until` | Statut du restaurant ; fin de visibilité alimentée par la confirmation de paiement |
| `country_id`, `admin_unit_id`, `admin_path` | Pays ; unité administrative la plus fine connue ; chemin des ancêtres (tableau d'identifiants) maintenu par déclencheur |
| `locality_label`, `neighborhood` | Ville ou village saisi de façon contrôlée lorsqu'il manque dans les données ; quartier (obligatoire) |
| `latitude`, `longitude` | Coordonnées obligatoires, bornées (latitude de −90 à 90, longitude de −180 à 180), validées côté serveur |
| `location` | Colonne `geography(Point, 4326)` générée à partir des deux précédentes, utilisée par l'index de proximité |
| `phone_country_id`, `phone_e164` | Indicatif et numéro de téléphone ou WhatsApp, obligatoires, au format international contrôlé |
| `timezone` | Fuseau IANA du restaurant, par défaut celui du pays |
| `primary_photo_id` | Photo principale (facultative) |
| `created_at`, `updated_at`, `published_at`, `deleted_at` | Suivi |

Contraintes et comportements importants :

- Un restaurant au statut `active` doit avoir une valeur de `visible_until`.
- Le serveur vérifie que le point se trouve dans l'emprise du pays et signale les inversions probables entre latitude et longitude.
- Les colonnes réservées (`owner_id`, `status`, `visible_until`, `slug` après publication) ne sont pas modifiables par le restaurateur : la RLS limite les lignes, un déclencheur protège les colonnes.
- Aucune politique RLS n'ouvre cette table au rôle anonyme ; la lecture publique passe par une vue et des fonctions dédiées (section 7 et ADR-009 de [architecture.md](architecture.md)).

### 4.6. `restaurant_photos`

`restaurant_id`, `storage_path` (unique, nom généré par le serveur), `position`, `is_primary` (une seule photo principale par restaurant, garantie par un index unique partiel), `content_type`, `byte_size`, `width`, `height`. Le nombre maximal de photos par restaurant n'est pas fixé par le cahier (question ouverte 20). La suppression d'une ligne s'accompagne de celle du fichier ; une tâche de nettoyage supprime les fichiers orphelins.

### 4.7. `menu_categories`

Une ligne par restaurant et par service (`meal_service` : petit déjeuner, déjeuner, goûter, dîner), unique pour le couple (`restaurant_id`, `service`). Colonnes : `start_time`, `end_time`, `is_active`. Une catégorie active exige les deux horaires ; début et fin ne peuvent pas être égaux. Les quatre lignes sont créées, inactives et sans horaires, à la création du restaurant ; le restaurateur renseigne ensuite les horaires.

### 4.8. `restaurant_menus`

Le cahier nomme « menu » ce qui est une proposition de plat ou de formule : une ligne de cette table est un menu au sens du cahier. Colonnes : `restaurant_id`, `category_id`, `name` (obligatoire), `description` (facultative), `photo_path` (une image), `is_active`, `position`.

- Une clé étrangère composite (`category_id`, `restaurant_id`) garantit que le menu appartient à une catégorie du même restaurant.
- **Limite de quinze menus par catégorie et par restaurant :** appliquée par un déclencheur à l'insertion, qui verrouille la ligne de la catégorie pour empêcher le dépassement par deux requêtes simultanées. Proposition : tous les menus existants comptent, actifs ou non (question ouverte 28). Le plafond de soixante menus par restaurant en découle.
- Désactiver un menu ou une catégorie (`is_active`) ne le supprime pas.
- La description est stockée en texte brut avec des règles de mise en forme simples (sauts de ligne, listes) ; elle est rendue de façon élégante par l'interface, sans HTML saisi par l'utilisateur (protection contre le XSS, voir [security.md](security.md)).

### 4.9. `subscriptions`

Un abonnement par restaurant (`restaurant_id` unique), créé en statut `pending` par un déclencheur à la création du restaurant.

Correspondance avec les informations exigées par le cahier (partie 6.2) :

| Information du cahier | Stockage |
| --- | --- |
| Restaurant concerné | `restaurant_id` |
| Montant | `amount_minor` (prix appliqué au dernier paiement) |
| Devise | `currency_code` |
| Date de début | `started_at` (première activation) et `current_period_start` |
| Date d'expiration | `current_period_end` |
| Date du dernier paiement | `last_paid_at` |
| Statut de paiement | Statut du paiement référencé par `last_payment_id` (exposé par une vue, sans duplication) |
| Statut de l'abonnement | `status` (`subscription_status`) |
| Référence de transaction | Référence du prestataire portée par le paiement et sa transaction, via `last_payment_id` |

`restaurants.visible_until` est recopié depuis `current_period_end` par les fonctions de confirmation et d'expiration, dans la même transaction. La suppression d'un abonnement est interdite.

### 4.10. `payments`

Une ligne par tentative de paiement : `restaurant_id`, `subscription_id` (nul pour une sponsorisation), `payer_id`, `purpose`, `plan_price_id` (version de tarif appliquée), `amount_minor` et `currency_code` (copie calculée par le serveur), `provider_code`, `method`, `provider_payment_ref`, `idempotency_key` (unique), `status`, `covers_from` et `covers_to` (période couverte), dates d'initiation, de confirmation et d'échec, `failure_code`.

- Unicité du couple (`provider_code`, `provider_payment_ref`).
- Une seule tentative `pending` par abonnement : empêche les paiements dupliqués par double clic ou réessai. Le traitement d'un paiement tardif sur une tentative annulée sera spécifié en phase 9.
- Le restaurateur ne peut jamais fournir `amount_minor` : il est calculé par une fonction serveur à partir de `plan_prices`.

### 4.11. `payment_transactions`

Journal en ajout seul de chaque opération financière : `payment_id`, `type` (`charge` ou `refund`), `status`, `amount_minor`, `currency_code`, `provider_code`, `provider_transaction_ref`, `webhook_event_id`, `occurred_at`. Unicité du couple (`provider_code`, `provider_transaction_ref`). Les privilèges de modification et de suppression sont retirés et un déclencheur les refuse.

### 4.12. `advertisements`

Espaces publicitaires futurs (cahier, partie 2.3.C) : `advertiser_name`, titre interne, `image_path`, `target_url` (HTTPS uniquement, contrôlée), `placement_code`, ciblage facultatif (`country_id`, langue), `starts_at`, `ends_at`, `status`, `created_by`. Structure minimale, à détailler en phase 10.

### 4.13. `sponsored_restaurants`

Visibilité renforcée temporaire (cahier, partie 2.3.B) : `restaurant_id`, `payment_id`, `starts_at`, `ends_at`, `status`. Une contrainte d'exclusion interdit deux périodes actives qui se chevauchent pour le même restaurant. L'effet sur le classement est une question ouverte (question 19).

### 4.14. `notifications`

`user_id`, `restaurant_id` (facultatif), `type`, `channel`, `params` (paramètres du gabarit, sans donnée personnelle), `locale`, `status`, `dedupe_key` (unique : empêche l'envoi en double lorsqu'une tâche planifiée est rejouée), `scheduled_for`, `sent_at`, `read_at`.

### 4.15. `audit_logs`

Journal d'audit en ajout seul : `occurred_at`, `actor_id` (nul pour une action système), `actor_role`, `action` (par exemple `restaurant.suspend`), `resource_type`, `resource_id`, `outcome`, `request_id`, `ip_hash` (adresse condensée par HMAC), `metadata` (clés autorisées uniquement, sans donnée personnelle). Table partitionnée par mois à partir d'un certain volume. Politique complète dans [security.md](security.md).

### 4.16. Relations principales exigées par le cahier (partie 14)

| Relation du cahier | Réalisation dans le schéma |
| --- | --- |
| Un utilisateur peut posséder plusieurs restaurants | `restaurants.owner_id` référence `profiles.id` ; plusieurs lignes peuvent avoir le même propriétaire |
| Un restaurant appartient à un seul propriétaire principal | `owner_id` est obligatoire et ne porte qu'une valeur |
| Un restaurant possède un abonnement individuel | `subscriptions.restaurant_id` est unique |
| Un restaurant possède plusieurs photos | `restaurant_photos.restaurant_id` |
| Un restaurant possède plusieurs menus | `restaurant_menus.restaurant_id` |
| Chaque menu appartient à une catégorie de service | `restaurant_menus.category_id` référence `menu_categories.id`, obligatoire |
| Un restaurant peut avoir plusieurs transactions successives | `payments.restaurant_id`, puis `payment_transactions.payment_id` |
| Chaque transaction est associée à un abonnement ou à une opération de paiement | `payment_transactions.payment_id` référence un paiement, lui-même rattaché à un abonnement ou à une sponsorisation |
| Chaque restaurant est rattaché à une localisation administrative et à des coordonnées GPS | `admin_unit_id` et `admin_path` pour la localisation ; `latitude`, `longitude` et `location` pour les coordonnées |

## 5. Tables complémentaires

Chaque table ci-dessous n'est pas dans la liste du cahier ; elle est proposée pour la raison indiquée.

| Table | Justification |
| --- | --- |
| `permissions` | Catalogue des permissions granulaires exigées par le cahier (partie 3.1 : permissions explicites) |
| `user_permissions` | Attribution des permissions aux administrateurs, une par une |
| `currencies` | Devises et leur unité minimale (0 ou 2 décimales) : base des montants entiers et de la tarification par devise (cahier, partie 6.4) |
| `languages` | Cinq langues avec leur sens d'écriture (RTL pour l'arabe) et leur activation, pour la « gestion des langues » de l'administration (partie 7.3). **Non créée en phase 6 : la langue du profil est une contrainte (section 0.2).** |
| `country_admin_levels` | Table de correspondance des niveaux administratifs propres à chaque pays ; évite d'imposer des subdivisions inexistantes (partie 4.2). **Créée en phase 6, avec `country_payment_methods` (moyens de paiement par pays).** |
| `administrative_unit_names` | Noms des unités dans chaque langue de l'interface (cahier, partie 8). **Remplacée par la colonne `translations` de `administrative_regions`.** |
| `administrative_unit_suggestions` | Saisie contrôlée lorsqu'une localité manque dans les données, avec validation par l'administration (partie 4.2) |
| `geo_import_batches` | Provenance, version, licence et empreinte de chaque import de données géographiques : traçabilité et mise à jour (partie 4.2). **Remplacée par les colonnes `source` et `data_version` de `administrative_regions` ; table détaillée à ajouter au prompt 13 si besoin.** |
| `plans` | Identifie le produit facturé (abonnement de base aujourd'hui, services premium demain) sans modifier le schéma |
| `plan_prices` | Table de tarifs versionnée par devise, avec validation explicite : aucun prix hors zone CFA n'est inventé ([pricing-currency-policy.md](pricing-currency-policy.md)) |
| `payment_providers` | Prestataires de paiement comme données : ajouter un prestataire ne modifie pas le schéma (partie 6.4, modularité) |
| `payment_webhook_events` | Déduplication et rejeu des notifications de paiement, preuve de la vérification de signature (partie 6.4). Schéma non exposé |
| `rate_limit_counters` | Compteurs de limitation de débit ([architecture.md](architecture.md), ADR-007). Table `UNLOGGED`, schéma non exposé |
| `scheduled_job_runs` | Trace et reprise des tâches planifiées (partie 17, point 6 : reprise après échec). Schéma non exposé |
| `platform_settings` | Paramètres généraux modifiables par l'administration (partie 7.3), avec indicateur de sensibilité |

Tables envisagées mais **volontairement différées** :

- `restaurant_translations` et `menu_translations` : le cahier prévoit des traductions ultérieures des contenus rédigés par les restaurateurs (partie 8). La première version stocke une langue principale (`description_locale`) ; la structure de traduction sera ajoutée par migration sans réécriture des tables existantes.
- `restaurant_slug_history` : inutile tant que le slug est immuable après publication.
- Une table `neighborhoods` : le quartier est d'abord un texte contrôlé (question ouverte 15).

## 6. Index prévus

| Objectif | Index |
| --- | --- |
| Recherche de proximité | GiST sur `restaurants.location`, partiel (`status = 'active'` et non supprimé) |
| Filtre par zone | GIN sur `restaurants.admin_path` |
| Recherche par nom | GIN trigramme sur le nom normalisé sans accents |
| Page publique | Unique sur `restaurants.slug` |
| Espace restaurateur | B-tree sur `restaurants.owner_id` |
| Listes déroulantes dépendantes | B-tree sur `administrative_units(parent_id)` et sur (`country_id`, `level_id`) |
| Recherche d'unités par nom | GIN trigramme sur `administrative_units.name_search` |
| Expiration | B-tree sur `subscriptions(current_period_end)` filtré sur les abonnements actifs |
| Historique | B-tree sur `payments(subscription_id, created_at)` et `payment_transactions(payment_id)` |
| Notifications | Unique sur `notifications.dedupe_key` ; B-tree sur (`user_id`, `status`) |
| Audit | B-tree sur (`occurred_at`), (`actor_id`, `occurred_at`) et (`resource_type`, `resource_id`) |
| Tarifs | Contrainte d'exclusion sur (`plan_id`, `currency_code`, période de validité) pour les versions validées |

Chaque clé étrangère reçoit un index. Les plans d'exécution des requêtes critiques sont vérifiés par des tests de performance ([scalability.md](scalability.md)).

## 7. Lecture publique : vues et fonctions

Aucune politique n'ouvre `restaurants`, `restaurant_photos`, `menu_categories` ni `restaurant_menus` au rôle anonyme. Les objets suivants, à colonnes explicites et filtre d'éligibilité intégré, constituent toute la surface publique (noms provisoires) :

- vues `public_restaurants`, `public_restaurant_photos`, `public_menu_categories`, `public_restaurant_menus` ;
- fonction `search_nearby_restaurants` (proximité) et fonction de recherche par zone et par nom ;
- vues de référentiels : pays, unités administratives, langues, prix validés.

Fonctions d'aide, non exposées (schéma `private`) : appartenance d'un restaurant à l'utilisateur, détention d'une permission, éligibilité d'un restaurant. Fonctions système (appelées par les webhooks et les tâches planifiées uniquement) : création d'une intention de paiement, confirmation de paiement, expiration des abonnements, consommation d'un jeton de limitation.

## 8. Politiques RLS : principes

- RLS activée et forcée sur chaque table ; aucune politique signifie aucun accès.
- Chaque politique cite explicitement le rôle visé (`anon`, `authenticated`) et l'opération (lecture, insertion, modification, suppression).
- L'identité est lue par un appel de sous-requête unique par instruction pour permettre au moteur de la mettre en cache.
- La propriété se vérifie à partir de `owner_id` et des clés étrangères, jamais d'une valeur envoyée par le client ; les politiques d'insertion et de modification utilisent aussi une clause de contrôle (ce qui est écrit doit rester conforme).
- Les vues qui s'appuient sur des tables protégées s'exécutent avec les droits de l'appelant, sauf les vues publiques volontairement à privilèges élevés (ADR-009).
- Les fonctions à privilèges élevés fixent leur chemin de recherche, valident leurs arguments et n'accordent l'exécution qu'aux rôles prévus.
- Chaque politique est couverte par au moins un test d'accès autorisé et un test d'accès interdit ([roles-permissions.md](roles-permissions.md), section 7).

## 9. Stockage de fichiers

Deux seaux : `restaurant-photos` et `menu-photos`. Chemins `{restaurant_id}/{uuid}.webp`. Types autorisés limités (JPEG, PNG, WebP à l'envoi), taille maximale configurée au niveau du seau et revérifiée côté serveur, noms générés par le serveur, politiques sur `storage.objects` conformes à la matrice de [roles-permissions.md](roles-permissions.md), section 5.6. Le traitement des images est décrit dans [security.md](security.md) et [scalability.md](scalability.md).

## 10. Récapitulatif des tables

| Table | Origine | Schéma |
| --- | --- | --- |
| `profiles` | Cahier | `public` |
| `user_roles` | Cahier | `public` |
| `countries` | Cahier | `public` |
| `administrative_regions` | Cahier (renommage de la conception initiale annulé en phase 6, voir la section 0.2) | `public` |
| `restaurants` | Cahier | `public` |
| `restaurant_photos` | Cahier | `public` |
| `restaurant_menus` | Cahier | `public` |
| `menu_categories` | Cahier | `public` |
| `subscriptions` | Cahier | `public` |
| `payments` | Cahier | `public` |
| `payment_transactions` | Cahier | `public` |
| `advertisements` | Cahier | `public` |
| `sponsored_restaurants` | Cahier | `public` |
| `notifications` | Cahier | `public` |
| `audit_logs` | Cahier | `public` |
| `permissions`, `user_permissions` | Complémentaire | `public` |
| `currencies`, `languages` | Complémentaire | `public` |
| `country_admin_levels`, `administrative_unit_names`, `administrative_unit_suggestions`, `geo_import_batches` | Complémentaire | `public` |
| `plans`, `plan_prices`, `payment_providers` | Complémentaire | `public` |
| `platform_settings` | Complémentaire | `public` |
| `payment_webhook_events`, `rate_limit_counters`, `scheduled_job_runs` | Complémentaire | `private` |

Soit quinze tables prévues par le cahier et quinze tables complémentaires. Les tables du schéma `public` sont exposées par l'API de Supabase et ont donc la RLS activée ; celles du schéma `private` ne le sont pas, mais la RLS y est aussi activée par précaution.
