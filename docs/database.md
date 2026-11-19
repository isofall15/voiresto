# Base de données

- **Statut :** conception de la phase 1, à valider. Le schéma définitif (types exacts, contraintes, politiques RLS) sera écrit en phase 3 sous forme de migrations versionnées.
- **Date :** 19 novembre 2026.
- **Sources :** cahier des charges, parties 9.3 et 14 ; CLAUDE.md, sections 3 et 5.
- **Documents liés :** [architecture.md](architecture.md), [roles-permissions.md](roles-permissions.md), [security.md](security.md), [geography-strategy.md](geography-strategy.md), [pricing-currency-policy.md](pricing-currency-policy.md).

Les noms de tables et de colonnes sont en anglais, les commentaires en français (CLAUDE.md, section 1). Les noms de fonctions SQL cités sont provisoires.

## 1. Conventions

| Sujet | Convention |
| --- | --- |
| Nommage | `snake_case`, tables au pluriel, colonnes au singulier, clés étrangères nommées `<table_au_singulier>_id` |
| Clés primaires | `uuid` généré par la base. Exception justifiée : les tables de référence dont la clé naturelle est un code normalisé et stable (`currencies.code`, `languages.code`, `permissions.code`) utilisent ce code, plus lisible et sans jointure inutile |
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
  COUNTRIES ||--o{ ADMINISTRATIVE_UNITS : "contient"
  COUNTRY_ADMIN_LEVELS ||--o{ ADMINISTRATIVE_UNITS : "type de niveau"
  ADMINISTRATIVE_UNITS ||--o{ ADMINISTRATIVE_UNITS : "parent de"
  ADMINISTRATIVE_UNITS ||--o{ ADMINISTRATIVE_UNIT_NAMES : "traduit en"
  ADMINISTRATIVE_UNITS ||--o{ RESTAURANTS : "localise"
  COUNTRIES ||--o{ RESTAURANTS : "accueille"
  RESTAURANTS ||--o{ RESTAURANT_PHOTOS : "possède"
  RESTAURANTS ||--|{ MENU_CATEGORIES : "organise"
  MENU_CATEGORIES ||--o{ RESTAURANT_MENUS : "contient"

  PROFILES {
    uuid id PK
    text full_name
    text phone_e164
    text preferred_locale FK
    account_status status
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
  ADMINISTRATIVE_UNITS {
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
| `app_role` | `owner`, `admin`, `superadmin` (le visiteur n'est pas un rôle stocké) |
| `account_status` | `active`, `suspended` |
| `restaurant_status` | `draft`, `active`, `inactive`, `suspended` |
| `meal_service` | `breakfast`, `lunch`, `snack`, `dinner` |
| `subscription_status` | `pending`, `active`, `expired`, `suspended`, `canceled`, `payment_failed` |
| `payment_status` | `pending`, `succeeded`, `failed`, `canceled`, `refunded`, `partially_refunded` |
| `payment_purpose` | `subscription`, `sponsorship` |
| `payment_method` | `wave`, `orange_money`, `mtn_momo`, `other_mobile_money`, `card` |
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
| `economic_zone` | `uemoa`, `cemac`, `other` |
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

Le cahier (partie 9.3) en liste quinze. Une seule change de nom, avec justification : `administrative_regions` devient `administrative_units`, car la table doit représenter des niveaux de profondeur variable selon le pays, pas seulement des régions ([geography-strategy.md](geography-strategy.md)).

### 4.1. `profiles`

Un profil par compte Supabase Auth. Il porte les champs du formulaire d'inscription : l'inscription ne se fait qu'une fois et alimente directement cette table.

| Colonne | Contenu |
| --- | --- |
| `id` | Identique à l'identifiant du compte Auth |
| `full_name` | Nom complet, obligatoire, longueur bornée |
| `phone_country_id`, `phone_e164` | Téléphone facultatif ou obligatoire selon la politique du pays ; format international contrôlé |
| `preferred_locale` | Langue de l'interface (référence `languages`) |
| `status` | `account_status` |
| `created_at`, `updated_at`, `anonymized_at` | Suivi ; anonymisation à la suppression du compte |

- L'adresse e-mail reste dans `auth.users` (source de vérité unique, donnée personnelle non dupliquée). Les administrateurs la consultent par une opération serveur contrôlée.
- Le mot de passe n'existe que dans Supabase Auth, haché ; la confirmation du mot de passe est un contrôle de formulaire, jamais stockée.
- Un déclencheur sur la création d'un compte Auth crée le profil et le rôle `owner` dans la même transaction. Il lit les métadonnées d'inscription comme des données non fiables : champs limités, longueurs et formats contrôlés, aucun rôle accepté. Une défaillance du déclencheur bloquerait toutes les inscriptions ; il est donc couvert par des tests pgTAP et par un test de parcours.

### 4.2. `user_roles`

Association (utilisateur, rôle) : clé primaire composite, `granted_by`, `granted_at`. Voir [roles-permissions.md](roles-permissions.md).

### 4.3. `countries`

| Colonne | Contenu |
| --- | --- |
| `id`, `iso2`, `iso3` | Identifiant et codes ISO 3166-1 uniques |
| `names` | Noms par langue (JSON contrôlé : clés limitées aux langues prises en charge) |
| `dial_code` | Indicatif téléphonique international |
| `currency_code` | Devise par défaut (référence `currencies`) |
| `default_timezone` | Fuseau IANA par défaut |
| `economic_zone` | `uemoa`, `cemac` ou `other` |
| `phone_required_at_signup` | Politique d'inscription par pays (question ouverte 1) |
| `bounding_box` | Emprise du pays, pour contrôler la plausibilité des coordonnées |
| `is_enabled` | Pays ouvert au lancement |

Les valeurs (indicatifs, fuseaux, devises) sont importées depuis des sources officielles et vérifiées, jamais saisies de mémoire ([geography-strategy.md](geography-strategy.md)).

### 4.4. `administrative_units` (ex-`administrative_regions`)

Table hiérarchique unique pour toutes les subdivisions de tous les pays : voir [geography-strategy.md](geography-strategy.md) pour le modèle complet. Colonnes principales : `country_id`, `level_id` (type de niveau propre au pays), `parent_id` (auto-référence), `name`, `name_search` (forme normalisée sans accents ni majuscules), `external_ref` (code de la source officielle), `centroid`, `is_active`, `replaced_by_id`, `import_batch_id`.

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
| `languages` | Cinq langues avec leur sens d'écriture (RTL pour l'arabe) et leur activation, pour la « gestion des langues » de l'administration (partie 7.3) |
| `country_admin_levels` | Table de correspondance des niveaux administratifs propres à chaque pays ; évite d'imposer des subdivisions inexistantes (partie 4.2) |
| `administrative_unit_names` | Noms des unités dans chaque langue de l'interface (cahier, partie 8) |
| `administrative_unit_suggestions` | Saisie contrôlée lorsqu'une localité manque dans les données, avec validation par l'administration (partie 4.2) |
| `geo_import_batches` | Provenance, version, licence et empreinte de chaque import de données géographiques : traçabilité et mise à jour (partie 4.2) |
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
| `administrative_units` | Cahier (`administrative_regions`) | `public` |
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
