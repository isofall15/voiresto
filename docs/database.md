# Base de données

- **Statut :** le schéma **complet** est **réalisé** (phases 6 et 7, migrations de `supabase/migrations/`) : comptes, droits, géographie, restaurants, menus, tarifs, abonnements, paiements, publicité, notifications et audit. La section 0 en donne l'état réel et les écarts avec la conception initiale ; la section 2 les diagrammes ; la section 11 le dictionnaire de toutes les colonnes. Les politiques RLS, les privilèges de colonnes, les vues publiques et le stockage sont **réalisés** (phase 8, [security.md](security.md), section 5.1).
- **Date :** 19 novembre 2026.
- **Sources :** cahier des charges, parties 9.3 et 14 ; CLAUDE.md, sections 3 et 5.
- **Documents liés :** [architecture.md](architecture.md), [roles-permissions.md](roles-permissions.md), [security.md](security.md), [geography-strategy.md](geography-strategy.md), [pricing-currency-policy.md](pricing-currency-policy.md).

Les noms de tables et de colonnes sont en anglais, les commentaires en français (CLAUDE.md, section 1). Les noms de fonctions SQL cités sont provisoires.

## 0. Schéma réel (phases 6 à 8) et écarts avec la conception initiale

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
| `20261119220000_business_foundations.sql` | Extension `btree_gist` ; types énumérés métier ; déclencheurs génériques (écritures client interdites, colonnes réservées au serveur, ajout seul) |
| `20261119220100_restaurants.sql` | `restaurants` : formats, coordonnées, localisation sur cinq niveaux, point géographique généré, index, déclencheurs de contrôle |
| `20261119220200_restaurant_content.sql` | `restaurant_photos`, `menu_categories`, `restaurant_menus` et la limite de quinze menus par catégorie |
| `20261119220300_pricing_plans.sql` | `pricing_plans` : tarifs versionnés, exclusion des chevauchements, protection des versions |
| `20261119220400_subscriptions.sql` | `subscriptions` |
| `20261119220500_payments.sql` | `webhook_events`, `payments`, `payment_transactions` (ajout seul), `refunds` |
| `20261119220600_platform_features.sql` | `advertisements`, `sponsored_restaurants`, `notifications`, `audit_logs` (ajout seul), `platform_settings` |
| `20261119220700_visibility_and_lifecycle.sql` | Recalcul de `is_publicly_visible` ; création de l'abonnement en attente et des quatre catégories de menu |
| `20261119220800_rls_and_privileges_audit.sql` | Droits explicites du rôle serveur ; **fait échouer la migration** si une table de `public` n'a pas la RLS forcée, si `anon` ou `authenticated` détient un privilège, ou si une fonction `SECURITY DEFINER` n'a pas de `search_path` vide |
| `20261119230000_authorization_helpers.sql` | Fonctions d'aide à l'autorisation du schéma `private` (rôle, permission, propriété, éligibilité) ; `USAGE` du schéma `private` pour les rôles de l'API ; déclencheurs de protection des rôles en `SECURITY DEFINER` |
| `20261119230100_policies_accounts_and_reference.sql` | Politiques et privilèges de colonnes : profils, rôles, permissions, référentiels géographiques, tarifs |
| `20261119230200_policies_restaurants_and_content.sql` | Politiques et privilèges de colonnes : restaurants (statut et contenu contrôlés par permission), photos, catégories et menus |
| `20261119230300_policies_billing.sql` | Politiques : abonnements, paiements, transactions, remboursements, événements de prestataire, sponsorisations (lecture seule pour les clients) |
| `20261119230400_policies_platform.sql` | Politiques : publicités, notifications, journal d'audit, paramètres |
| `20261119230500_public_views.sql` | Quatre vues publiques en `security_invoker` au-dessus de vues du schéma `private` (restaurants éligibles) |
| `20261119230600_storage_buckets_and_policies.sql` | Seaux `restaurant-photos` et `menu-photos` (privés, 5 Mio, JPEG, PNG, WebP) et leurs politiques |
| `20261119230700_policy_posture_audit.sql` | **Fait échouer la migration** si une règle de posture est rompue (RLS forcée, politique sans rôle ou toujours vraie, écriture du visiteur, vue sans `security_invoker`, fonction exposée ou sans `search_path`) |
| `20261119230800_foreign_key_indexes.sql` | Index des deux clés étrangères composites signalées par l'analyseur de performance |
| `20261120090000_handle_new_user.sql` | Déclencheur d'inscription : crée le profil et le rôle « restaurateur » à chaque nouveau compte (phase 10) |
| `20261121200000_geography_bounds_and_public_read.sql` | Emprise des pays (`countries.bbox_*`, quatre colonnes liées par une contrainte) ; lecture publique des subdivisions limitée aux colonnes utiles (privilèges de colonnes du rôle `anon`) |
| `20261123120000_restaurant_management.sql` | Miniature des photos (`restaurant_photos.thumbnail_path`) ; limite de **huit photos** par restaurant (déclencheur, verrou sur la ligne du restaurant) ; `restaurant_drafts` (brouillon de l'assistant de création, une ligne par restaurateur) (phase 14) |
| `20261123140000_menu_management.sql` | Miniature de la photo d'un menu (`restaurant_menus.thumbnail_path`, liée à `photo_path`, même format de chemin, droits de création et de modification comme `photo_path`) (phase 15) |
| `20261123160000_proximity_search.sql` | Recherche géographique (phase 16) : extension `unaccent` ; `private.search_normalize` (minuscules et sans accents, immuable) ; index `restaurants_name_search_trgm_idx` (trigrammes du nom normalisé) et `restaurants_name_order_idx` (ordre alphabétique), partiels sur les restaurants visibles ; vues `private.searchable_restaurants` et `private.searchable_primary_photos` ; fonctions `search_nearby_restaurants` et `search_restaurants` (SECURITY INVOKER, `search_path` vide, exécutables par `anon` et `authenticated`) |
| `20261123180000_drop_raw_name_index.sql` | Retrait de l'index trigramme sur le nom BRUT (`restaurants_name_trgm_idx`, phase 7) : plus aucune requête ne l'utilise depuis la recherche sur le nom normalisé (phase 16) ; 32 Mo par million de lignes et un coût d'écriture en moins. Réversible (recréation en quelques secondes) |
| `20261124100000_public_pages_thumbnails.sql` | Pages publiques (phase 17) : les vues publiques `public_restaurant_photos` et `public_restaurant_menus` (et leurs vues du schéma `private`) exposent la **miniature** (`thumbnail_path`, colonne ajoutée **en dernier**) ; rien d'autre ne change (mêmes filtres d'éligibilité, mêmes droits, `security_invoker` conservé). Les colonnes EXACTES des quatre vues sont vérifiées par pgTAP (`31-public-pages-views`) |
| `20261125100000_subscription_expiration.sql` | Expiration automatique (phase 19) : `scheduled_job_runs` ; colonnes d'envoi de `notifications` ; fonctions `expire_due_subscriptions`, `enqueue_expiry_reminders`, `claim_pending_emails`, `mark_email_delivery`, `start_scheduled_job_run`, `finish_scheduled_job_run` (service_role seulement) ; déclencheur de réactivation à la confirmation d'un renouvellement ; `begin_subscription_payment` accepte un restaurant `inactive` dont l'abonnement est `expired` |
| `20261203100000_admin_space.sql` | Espace d'administration (phase 20) : `private.admin_session_ok` (second facteur) et nouvelle définition de `private.has_role` et `private.has_permission` ; `private.audit_actor_role` ; journal des rôles, des permissions et de l'état des comptes par déclencheurs (`user_roles_z_audit`, `user_permissions_z_audit`, `profiles_z_audit_state`) ; index `profiles_created_at_idx` et `audit_logs_action_occurred_idx`. Aucune table, colonne ni politique nouvelle |
| `20261204100000_admin_management.sql` | Gestion par l'administration (phase 21) : permission `exports:create` ; colonnes de modération (`restaurants`, `restaurant_photos`, `menu_categories`, `restaurant_menus`) ; un compte suspendu masque ses restaurants ; les contenus rejetés ou désactivés quittent les vues publiques et le stockage public ; plus aucune écriture directe d'un statut de restaurant (sauf archivage) ni d'abonnement ; un restaurant désactivé par l'administration n'est ni réactivé ni payé ; fonctions `admin_*` (permission, motif et journal dans la même transaction), statistiques agrégées et trace des exports |
| `20261204120000_platform_administration.sql` | Administration de la plateforme (phase 22) : journal par déclencheurs de chaque écriture d'un compte sur les référentiels, tarifs, publicités et paramètres ; valeurs des paramètres contrôlées ; réglages publics (`platform_public_settings`) ; limite de photos et jours de rappel lus dans les paramètres ; moyens de paiement réservés à `pricing:manage` ; `admin_create_price_version` ; seau privé `ad-images` |
| `20261204130000_sponsored_restaurants.sql` | Restaurants sponsorisés (phase 22) : colonnes `offered_by` et `offered_at` ; paiement (`begin_sponsorship_payment`, webhook aiguillé selon le motif du paiement, remboursement total), offre et arrêt par l'administration, liste et recherche des candidats, expiration (`expire_due_sponsorships`), recherche avec la place sponsorisée (`search_nearby_with_sponsored`) |
| `20261204150000_multilingual.sql` | Multilinguisme (phase 23) : `restaurants.primary_locale` (français par défaut), ajoutée aussi en dernière colonne de `public_restaurants` ; tables `restaurant_translations` et `menu_translations` (lecture au propriétaire et à l'administration, aucune écriture pour un client) ; `handle_new_user` enregistre la langue des écrans dans `profiles.preferred_locale` |
| `20261204170000_seo_sitemap.sql` | Référencement (phase 24) : vue `private.sitemap_restaurants` (identifiant d'URL et date de dernière modification des restaurants éligibles) et fonction `public_sitemap_restaurants`. Aucune table, colonne ni politique nouvelle |
| `20261205170000_storage_registered_files.sql` | Campagne d’attaque (prompt 29) : seuls les fichiers enregistrés sont publics (`private.is_registered_file`) et leur nombre par restaurant est plafonné par un déclencheur sur `storage.objects` |
| `20261210120000_photos_registered_by_server.sql` | Campagne d’attaque (prompt 29, constat F7) : le propriétaire n’écrit plus la ligne d’une photo ni le chemin de la photo d’un menu ; deux fonctions réservées à `service_role` (`register_restaurant_photo`, `set_menu_photo`) les enregistrent après relecture du fichier ; un nom de fichier enregistré ne peut plus être redéposé. |

Données de départ (`supabase/seed/`, idempotentes) : `001_currencies.sql` (12 devises), `002_countries.sql` (24 pays), `003_pricing_plans.sql` (prix de base de l'abonnement dans les 12 devises : 3 000 XOF et XAF, équivalent arrondi au-dessus dans les dix autres), `004_country_bounds.sql` (emprises des 24 pays, générée) et `005_geography_<pays>.sql` (niveaux et subdivisions de chacun des 24 pays : 185 pour le Sénégal, 13 721 pour les 23 autres, générés à partir de `scripts/geo/data/<pays>.json`). Leurs sources sont citées dans [geography-strategy.md](geography-strategy.md), sections 4.3 et 4.4, et [pricing-currency-policy.md](pricing-currency-policy.md). **Tarifs des dix devises hors franc CFA** : décidés par le propriétaire le 22/11/2026 ([pricing-currency-policy.md](pricing-currency-policy.md), section 3.1), à réviser. En staging et en production, les graines ne sont pas rejouées par `db push` : voir [runbooks/environments.md](runbooks/environments.md).

### 0.2. Écarts avec la conception de la phase 1

Les prompts de réalisation précisent le schéma plus finement que la conception initiale. Chaque écart est assumé et listé ici.

| Sujet | Conception initiale | Réalisé | Raison et conséquence |
| --- | --- | --- | --- |
| E-mail dans `profiles` | Non dupliqué : reste dans `auth.users` | Colonne `email` (`citext`, unique, obligatoire) | Exigé par le prompt (colonnes identiques aux champs d'inscription). **Donnée personnelle dupliquée** : copie de `auth.users.email`, alimentée à l’inscription par le déclencheur `handle_new_user` (phase 10) ; la resynchronisation lors d’un changement d’adresse reste à faire (phase de gestion du profil) ; aucun client ne pourra la modifier (privilèges de colonnes, prompt 08) |
| Téléphone du profil | `phone_country_id` et `phone_e164` | Une colonne `phone`, format E.164 contrôlé, facultative | Prompt ; le pays se déduit de l'indicatif |
| État du compte | Énumération `account_status` | Booléen `is_active` | Prompt ; deux états suffisent aujourd'hui |
| Langue du profil | Table `languages` | Colonne `preferred_locale` avec contrainte (`fr`, `en`, `es`, `pt`, `ar`) | Prompt ; la table `languages` n'est pas créée (la gestion des langues par l'administration relève d'une phase ultérieure) |
| Rôles applicatifs | `app_role` : `owner`, `admin`, `superadmin` | `visitor`, `restaurateur`, `admin`, `superadmin` | Prompt. `visitor` désigne l'absence d'identité et n'est attribué à personne ; `restaurateur` remplace `owner` |
| Modèle de permissions | `permissions` et `user_permissions` | Plus `role_permissions` (permissions détenues d'office par un rôle) | Prompt. Le superadministrateur détient d'office les 26 permissions (25 en phase 6, plus `exports:create` en phase 21) ; un test vérifie que toute nouvelle permission lui est donnée |
| Subdivisions | `administrative_units` avec `administrative_unit_names` et `geo_import_batches` | **`administrative_regions`**, noms traduits en `jsonb` (`translations`), provenance dans les colonnes `source` et `data_version` | Prompt (et prompts 07 et 13, qui citent `administrative_regions`). Moins de tables ; la traçabilité d'import détaillée (licence, empreinte) pourra être ajoutée par migration au prompt 13 si besoin |
| Niveau d'une unité | `level_id` | `level_id` (clé étrangère composite avec le pays) | Identique au principe ; la clé composite garantit que le niveau est du même pays |
| `country_admin_levels` | `slot` | `hierarchy_level` (énumération) | Même rôle, nom plus explicite |
| Pays | `is_enabled`, `phone_required_at_signup` (booléen), `bounding_box` | `is_active`, `phone_policy` (énumération `required`/`optional`), `default_locale` ; **pas** d'`bounding_box` | Prompt. L'emprise (plausibilité des coordonnées) est ajoutée au prompt 13 : quatre colonnes `bbox_west`, `bbox_south`, `bbox_east` et `bbox_north` (Natural Earth, domaine public). Tous les pays sont créés inactifs |
| Extensions | `postgis`, `pgcrypto`, `citext`, `pg_trgm` (schéma `extensions`) ; `unaccent` et `btree_gist` ajoutées avec les tables qui en ont besoin ; pgTAP pour les tests | `postgis`, `pgcrypto`, `citext`, `pg_trgm` en phase 6 ; **`btree_gist` ajoutée en phase 7** ; `unaccent` pas encore | `btree_gist` sert les contraintes d'exclusion (tarifs, sponsorisations). `unaccent` viendra avec la recherche par nom (phase de recherche) |
| Fonctions d'aide | Schéma `private` | Idem : `private.set_updated_at()` et `private.assert_valid_timezone()` | Conforme |
| Statuts d'un restaurant | `draft`, `active`, `inactive`, `suspended` | Plus `pending_payment` et `archived` | Prompt 07. `archived` remplace la suppression logique (`deleted_at` n'existe pas) |
| Visibilité publique | `visible_until` et prédicat défini une fois | Colonne dérivée `is_publicly_visible` (restaurant actif ET abonnement actif), recalculée par déclencheur ; pas de `visible_until` | Prompt 07. L'expiration dans le temps est portée par la tâche planifiée (phase 9) et par un contrôle de `subscriptions.expires_at` à la recherche (section 0.4) |
| Localisation du restaurant | `admin_unit_id`, `admin_path` (tableau), `locality_label` | Cinq colonnes `region_id`, `department_id`, `arrondissement_id`, `commune_id`, `locality_id`, plus `manual_locality` et ses dates de signalement | Prompt 07. Un déclencheur vérifie l'existence, le pays, le niveau et la cohérence de la chaîne des ancêtres ; pas de chemin recopié à tenir à jour |
| Téléphone du restaurant | `phone_country_id` et `phone_e164` | `phone_country_code` et `phone_number` (chiffres, 7 à 15 chiffres au total) | Prompt 07 ; le numéro national et l'indicatif se valident séparément |
| Colonnes de `restaurants` omises | `description_locale`, `primary_photo_id`, `deleted_at` | Non créées ; la langue des textes est `primary_locale` (phase 23) | La photo principale est `restaurant_photos.is_primary` (index unique partiel, sans référence circulaire) ; une seule colonne dit la langue de tous les textes du restaurant (description et plats), d'où son nom |
| Catégories de menu | Colonne `service` | Colonne `kind` ; quatre catégories créées avec le restaurant | Prompt 07 ; nom plus explicite |
| Limite de menus | Quinze par catégorie, question ouverte 28 | Quinze par catégorie, tous les menus comptent, actifs ou non | Hypothèse de la conception retenue ; verrou de la catégorie contre les insertions simultanées |
| Tarifs | `plans`, `plan_prices`, `price_status` | Une table **`pricing_plans`** versionnée (`is_active`, période de validité, exclusion des chevauchements) | Prompt 07. Une version n'est jamais modifiée. Le prix de base est chargé par `supabase/seed/003_pricing_plans.sql` (3 000 en XOF et XAF) ; **les autres devises sont ajoutées par le propriétaire après validation, aucun prix n'est inventé** |
| Prestataires de paiement | Table `payment_providers` | Pas de table : `provider_code` est un texte au format contrôlé | Aucun prestataire n'est encore choisi (cahier, partie 6.4) ; une table pourra être ajoutée par migration |
| Notifications de prestataires | `payment_webhook_events` dans le schéma `private` | **`webhook_events`** dans `public` | Même protection (RLS forcée, aucun privilège client) ; lecture réservée au superadministrateur par politique au prompt 08 |
| Paiements | `payer_id`, `plan_price_id`, `idempotency_key`, `provider_payment_ref` | `restaurant_id`, `purpose`, `pricing_plan_id`, `internal_reference` (clé d'idempotence générée par la base), `provider_reference`, `covers_from` et `covers_to` | Prompt 07. Le paiement est rattaché au restaurant même pour une sponsorisation ; le payeur est le propriétaire du restaurant |
| Abonnements | `plan_id`, `current_period_start`, `current_period_end`, `last_payment_id` | `pricing_plan_id`, `started_at`, `expires_at`, `last_payment_at`, `payment_status`, `transaction_reference` | Les informations exigées par le cahier (partie 6.2) sont des colonnes directes de lecture |
| Remboursements | Type `refund` des transactions | Table **`refunds`** en plus | Permet de garantir que la somme remboursée ne dépasse pas le montant payé |
| Notifications | `status`, `params`, `scheduled_for`, `sent_at` | `payload`, `channel`, `locale`, `dedupe_key`, `read_at` | Version minimale : l'envoi par e-mail relèvera de la tâche planifiée (phase 9) |
| Journal d'audit | `metadata`, clé étrangère sur l'auteur, partitionnement | `before_state` et `after_state` (JSON bornés), **aucune clé étrangère** sur `actor_id`, pas de partition | Un compte supprimé ou anonymisé ne doit jamais bloquer ni modifier le journal ; le partitionnement mensuel sera étudié à la montée en charge |
| Sponsorisation | Pas de priorité | Colonne `priority` (0 à 100) | Prompt 07 ; son effet sur le classement reste la question ouverte 19 |
| Lecture publique des restaurants | Vue `public_restaurants` à privilèges élevés (ADR-009) | Vue exposée en `security_invoker` au-dessus d'une vue du schéma `private` ; éligibilité contrôlée aussi sur la date d'expiration | Phase 8. L'analyseur de Supabase signale en erreur toute vue exposée non `security_invoker` ; la construction en deux couches l'évite sans perdre l'usage des index |
| Recherche géographique | Fonctions « SECURITY DEFINER » du schéma `private`, appelées par une vue ou une fonction exposée (ADR-009, mise à jour de la phase 8) | Deux fonctions exposées en **SECURITY INVOKER** (`search_nearby_restaurants`, `search_restaurants`) qui lisent deux vues du schéma `private` ; la normalisation du texte (`private.search_normalize`) est exécutable par `anon`, `authenticated` et `service_role` | Prompt 16 (« RPC, SECURITY DEFINER avec `search_path` fixé **ou vue sécurisée** ») : aucune fonction SECURITY DEFINER n'est ajoutée, donc aucune alerte de l'analyseur (0028 et 0029). Le droit d'exécution de la normalisation est nécessaire : PostgreSQL contrôle le droit du rôle qui exécute l'expression, y compris pour la maintenance d'un index (sans lui, un propriétaire ne pourrait plus renommer un restaurant visible). Les listes fermées des tests 06 et 22 sont mises à jour (adaptations consignées dans la matrice) |
| Statut d'un restaurant par le propriétaire | Retrait volontaire et réactivation par le restaurateur | Jamais par le restaurateur ; un administrateur autorisé par transition | Prompt 08 ; les opérations du propriétaire passeront par des fonctions serveur dédiées |
| Écriture d'un administrateur | Selon la matrice de la phase 1 | Directe par l'API pour les restaurants (statut, contenu), photos, menus, suspension de compte, statut et échéance d'un abonnement, géographie, publicités, paramètres, rôles et permissions ; serveur pour le reste | Les permissions d'écriture ouvrent aussi la lecture des lignes concernées (une écriture ciblée exige de voir la ligne) |
| Fichiers | Seaux publics ou signés, noms générés par le serveur | Seaux privés ; chemin `{restaurant_id}/{uuid}.{extension}` imposé par la politique d'envoi ; fichiers immuables | Phase 8 ; limites de 5 Mio et de types au niveau du seau |
| Rôles d'administration et second facteur | Question ouverte 3 | La base n'accorde un rôle d'administration qu'à une session à deux facteurs (`aal2`) ; sur une pile locale seulement, un compte sans application configurée garde ses droits | Prompt 20 ; voir [security.md](security.md), section 29 |
| Mises en avant | Créées par un paiement confirmé seulement | Aussi **offertes** par `ads:manage`, avec motif (colonnes `offered_by`, `offered_at`) ; une mise en avant active est payée ou offerte | Décision du propriétaire du 04/12/2026 |
| Moyens de paiement par pays | `geography:manage` | `pricing:manage` (réservée) | Prompt 22 : permission dédiée |
| Audit des droits | Écrit par l'action serveur | Écrit **par la base** (déclencheurs), avec l'état avant et après ; l'action serveur ajoute sa propre ligne (`admin.*`), refus compris | Une écriture directe par l'API reste tracée |

### 0.3. Garanties de la base

- **RLS activée et forcée sur chaque table**, sans politique : l'accès est refusé à `anon` et `authenticated` (les politiques arrivent au prompt 08). Un test pgTAP générique échoue pour toute table de `public` sans RLS forcée, et la dernière migration vérifie la même chose à l'application.
- **Aucun privilège par défaut** pour `anon` et `authenticated` sur le schéma `public` ; seul `service_role` (clé secrète, serveur) accède aux tables. Chaque droit sera accordé explicitement avec sa politique.
- **Formats contrôlés par `CHECK`** : e-mail, téléphone E.164, langue, codes ISO, indicatif, fuseau (en plus d'un contrôle d'existence dans la base IANA du serveur), noms par langue, codes de niveau.
- **Hiérarchie sans cycle** : le parent et le niveau d'une unité appartiennent au même pays (clés étrangères composites) ; le niveau du parent est strictement plus haut que celui de l'unité ; une unité sans parent est du premier niveau. Un niveau déjà utilisé ne peut plus changer de profondeur.
- **Permissions réservées** : jamais détenues par un autre rôle que `superadmin`, jamais accordées individuellement. **Le dernier superadministrateur** ne peut être ni retiré, ni rétrogradé, ni supprimé avec son profil.
- **Fonctions** : toutes dans `private`, sans droit d'exécution pour personne d'autre que leur propriétaire (les déclencheurs n'en ont pas besoin), avec un `search_path` vide.
- **Colonnes réservées au serveur** (phase 7) : un déclencheur refuse (`42501`) à `anon` et `authenticated` toute écriture sur `subscriptions`, `payments`, `payment_transactions`, `refunds`, `webhook_events`, `sponsored_restaurants` et `audit_logs` ; sur `restaurants`, toute écriture de `owner_id`, `status`, `is_publicly_visible`, des dates de publication et d'archivage et des signalements de modération (un client ne peut créer qu'un restaurant au statut `draft`) ; sur `notifications`, toute création, suppression et modification autre que `read_at`. Cette garde est indépendante des politiques RLS : elle tient même si une politique trop large était ajoutée par erreur. `pricing_plans`, `advertisements` et `platform_settings` n'ont pas de garde propre : aucun privilège client n'existe aujourd'hui, et leurs écritures d'administration seront bornées par les politiques et les privilèges de colonnes du prompt 08.
- **Données financières et d'audit immuables** : `payment_transactions` et `audit_logs` n'acceptent ni `UPDATE`, ni `DELETE`, ni `TRUNCATE`, pour personne (code `23001`, y compris pour la clé de service) ; le montant, la devise, le restaurant, l'abonnement, l'objet et la référence interne d'un paiement sont figés après création ; une version de tarif n'est jamais modifiée ni supprimée (une nouvelle version la remplace) ; la somme des remboursements d'un paiement ne dépasse jamais son montant.
- **Unicités et exclusions** : un abonnement par restaurant, une seule tentative de paiement en attente par abonnement, références de paiement et de transaction uniques par prestataire, une seule photo principale par restaurant, une seule catégorie par service et par restaurant, deux versions de tarif actives qui se chevauchent refusées, deux sponsorisations actives qui se chevauchent refusées.
- **Limite de quinze menus par catégorie sous charge concurrente** : le déclencheur verrouille la ligne de la catégorie avant de compter ; deux insertions simultanées ne peuvent pas dépasser la limite (test d'insertions parallèles par l'API, `tests/supabase/menu-limit-concurrency.test.ts`).
- **Visibilité publique dérivée** : `is_publicly_visible` n'est jamais écrite par l'application ; la base la recalcule à chaque changement de statut du restaurant ou de l'abonnement (section 0.4).
- **Contrôle à l'application** : la dernière migration fait échouer `db reset` si une table de `public` n'a pas la RLS forcée, si `anon` ou `authenticated` détient un privilège, ou si une fonction `SECURITY DEFINER` n'a pas un `search_path` vide.

- **Droits explicites, politiques séparées** (phase 8) : aucun privilège par défaut ; chaque droit de lecture ou d'écriture d'`anon` et `authenticated` est accordé table par table ou colonne par colonne, avec au moins une politique de la même opération (jamais de politique pour `PUBLIC`, ni `ALL`, ni d'écriture « toujours vraie »). La liste exacte de ce que chaque rôle lit et écrit est figée par un test ([security.md](security.md), section 5.1).
- **Autorisations dans la base** : rôles et permissions lus dans `user_roles`, `role_permissions` et `user_permissions` par des fonctions `SECURITY DEFINER` à `search_path` vide ; un compte suspendu n'a plus aucun droit dès la requête suivante.
- **Lecture publique par vues** : le visiteur ne lit aucune table de restaurants, seulement quatre vues qui n'exposent ni propriétaire, ni statut, ni donnée de modération.
- **Stockage** : seaux privés, chemins et types imposés, fichiers immuables.

### 0.4. Statuts, cycle de vie et visibilité publique (phase 7)

**Statuts d'un restaurant** (`restaurant_status`) : `draft` (brouillon), `pending_payment` (fiche complète, paiement attendu), `active`, `inactive` (récupérable par le restaurateur, par exemple après expiration), `suspended` (modération : seul un administrateur la lève), `archived` (retrait définitif, sans suppression).

```mermaid
stateDiagram-v2
  [*] --> draft : création
  draft --> pending_payment : fiche complète
  pending_payment --> active : paiement confirmé
  active --> inactive : expiration ou retrait volontaire
  inactive --> active : paiement confirmé ou réactivation
  active --> suspended : suspension par un administrateur
  inactive --> suspended : suspension par un administrateur
  suspended --> inactive : levée de la suspension
  inactive --> archived : archivage
```

Ce diagramme est le **cycle visé**. La base garantit les **invariants** suivants ; l'enchaînement des transitions relève des fonctions du serveur (phases suivantes), la base ne l'impose pas.

- `archived_at` est renseignée si et seulement si le statut est `archived` ; `published_at` est posée à la première activation et un restaurant `active` en a toujours une ; le **slug devient immuable** une fois le restaurant publié.
- Passer à `pending_payment` ou `active` exige les niveaux administratifs obligatoires du pays (`country_admin_levels.is_required`) ; à tout moment, les niveaux renseignés existent, sont du pays du restaurant, correspondent à leur colonne et forment une chaîne cohérente (la commune appartient bien au département, etc.).
- Le fuseau horaire est toujours valide (contrôlé dans la base IANA du serveur) et prend par défaut celui du pays.
- Une **localité saisie à la main** (`manual_locality`) est signalée à la modération (`manual_locality_flagged_at`) par la base.
- À la création d'un restaurant, la base crée son **abonnement en attente** (`pending`) et ses **quatre catégories de menu** inactives et sans horaires.
- Une catégorie dont l'heure de fin précède l'heure de début se termine **le lendemain** (22:00 à 02:00) ; début et fin ne sont jamais égaux ; une catégorie active exige les deux horaires.

**Visibilité publique.** `restaurants.is_publicly_visible` vaut vrai si et seulement si le restaurant est `active` **et** son abonnement est `active`. La valeur est recalculée par la base à chaque insertion ou modification du restaurant, et à chaque changement de statut (ou suppression) de l'abonnement ; toute valeur écrite par ailleurs est remplacée par la valeur calculée.

| Événement | Effet sur la visibilité |
| --- | --- |
| Abonnement `pending` → `active` (paiement confirmé) sur un restaurant `active` | visible |
| Abonnement → `expired` (expiration) | non visible |
| Abonnement → `active` de nouveau (renouvellement) | visible |
| Abonnement → `suspended`, `canceled` ou `payment_failed` | non visible |
| Restaurant → `suspended`, `inactive` ou `archived` | non visible |
| Restaurant réactivé avec un abonnement actif | visible |
| Abonnement supprimé (maintenance) | non visible |

**Expiration dans le temps.** Une colonne ne change pas toute seule à l'échéance : la tâche planifiée de la phase 9 passe l'abonnement échu à `expired`, ce qui déclenche le recalcul. La recherche publique contrôlera en plus `subscriptions.expires_at` à chaque requête ([architecture.md](architecture.md), ADR-003), pour qu'un retard de la tâche ne laisse jamais un restaurant échu visible.

### 0.5. Index principaux (phase 7)

| Objectif | Index |
| --- | --- |
| Recherche de proximité | GiST partiel sur `restaurants.location`, limité aux restaurants publiquement visibles |
| Filtre par zone | B-tree sur (`country_id`, `region_id`, `commune_id`) ; un index partiel sur chacun des cinq niveaux administratifs |
| Recherche par nom, sans accent ni majuscule (phase 16) | GIN trigramme partiel sur `private.search_normalize(name)` (`restaurants_name_search_trgm_idx`, restaurants visibles). L'index sur le nom brut (`restaurants_name_trgm_idx`, phase 7) est **retiré** par la migration 20261123180000 : il ne servait plus à aucune requête |
| Ordre alphabétique et curseur (phase 16) | B-tree partiel sur (`name`, `id`) (`restaurants_name_order_idx`, restaurants visibles) : recherche par zone sans position, reprise par curseur (nom, identifiant) |
| Espace restaurateur | B-tree sur `restaurants.owner_id` |
| Page publique | Unicité de `restaurants.slug` |
| Modération | Index partiel sur les localités saisies à la main non relues |
| Photo principale | Unicité partielle (`restaurant_id` où `is_primary`) |
| Tarifs | Contrainte d'exclusion GiST sur (code de tarif, devise, durée, période de validité) pour les versions actives |
| Expiration | B-tree partiel sur `subscriptions.expires_at` pour les abonnements actifs |
| Paiements | Unicités sur `internal_reference` et (`provider_code`, `provider_reference`) ; une seule tentative `pending` par abonnement |
| Sponsorisation | Contrainte d'exclusion GiST sur (`restaurant_id`, période) pour les sponsorisations en attente ou actives |
| Notifications | Unicité de `dedupe_key` |
| Liste des comptes (phase 20) | B-tree sur `profiles (created_at desc, id)` |
| Journal filtré par action (phase 20) | B-tree sur `audit_logs (action, occurred_at)` |

Chaque clé étrangère est couverte par un index dont la première colonne est la sienne ; la section 6 reste la liste des objectifs de performance de la conception.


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

Ces diagrammes décrivent le schéma **réalisé** (phases 6 et 7) ; les colonnes détaillées sont au dictionnaire (section 11).

### 2.1. Identité, géographie, restaurants et menus

```mermaid
erDiagram
  PROFILES ||--o{ USER_ROLES : "possède"
  PROFILES ||--o{ USER_PERMISSIONS : "reçoit"
  PERMISSIONS ||--o{ USER_PERMISSIONS : "catalogue"
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : "détenue d'office"
  CURRENCIES ||--o{ COUNTRIES : "monnaie"
  COUNTRIES ||--o{ COUNTRY_ADMIN_LEVELS : "définit"
  COUNTRIES ||--o{ COUNTRY_PAYMENT_METHODS : "autorise"
  COUNTRIES ||--o{ ADMINISTRATIVE_REGIONS : "contient"
  COUNTRY_ADMIN_LEVELS ||--o{ ADMINISTRATIVE_REGIONS : "type de niveau"
  ADMINISTRATIVE_REGIONS ||--o{ ADMINISTRATIVE_REGIONS : "parent de"
  PROFILES ||--o{ RESTAURANTS : "est propriétaire de"
  COUNTRIES ||--o{ RESTAURANTS : "accueille"
  ADMINISTRATIVE_REGIONS ||--o{ RESTAURANTS : "localise sur cinq niveaux"
  RESTAURANTS ||--o{ RESTAURANT_PHOTOS : "possède"
  RESTAURANTS ||--|{ MENU_CATEGORIES : "organise quatre services"
  MENU_CATEGORIES ||--o{ RESTAURANT_MENUS : "contient quinze menus au plus"
  RESTAURANTS ||--o{ RESTAURANT_MENUS : "possède"

  PROFILES {
    uuid id PK
    text full_name
    citext email UK
    text phone
    text preferred_locale
    boolean is_active
  }
  RESTAURANTS {
    uuid id PK
    uuid owner_id FK
    text slug UK
    text name
    uuid country_id FK
    uuid region_id FK
    uuid locality_id FK
    numeric latitude
    numeric longitude
    geography location
    restaurant_status status
    boolean is_publicly_visible
    timestamptz published_at
    timestamptz archived_at
  }
  RESTAURANT_PHOTOS {
    uuid id PK
    uuid restaurant_id FK
    text storage_path UK
    boolean is_primary
  }
  MENU_CATEGORIES {
    uuid id PK
    uuid restaurant_id FK
    meal_service kind
    time start_time
    time end_time
    boolean is_active
  }
  RESTAURANT_MENUS {
    uuid id PK
    uuid restaurant_id FK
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
  CURRENCIES ||--o{ PRICING_PLANS : "en devise"
  PRICING_PLANS |o--o{ SUBSCRIPTIONS : "tarif appliqué"
  PRICING_PLANS |o--o{ PAYMENTS : "tarif appliqué"
  RESTAURANTS ||--o{ PAYMENTS : "paie"
  SUBSCRIPTIONS |o--o{ PAYMENTS : "est réglé par"
  PAYMENTS ||--o{ PAYMENT_TRANSACTIONS : "journalise"
  WEBHOOK_EVENTS |o--o{ PAYMENT_TRANSACTIONS : "origine"
  PAYMENTS ||--o{ REFUNDS : "remboursé par"
  RESTAURANTS ||--o{ SPONSORED_RESTAURANTS : "peut être sponsorisé"
  PAYMENTS |o--o{ SPONSORED_RESTAURANTS : "finance"
  PROFILES ||--o{ NOTIFICATIONS : "reçoit"
  RESTAURANTS |o--o{ NOTIFICATIONS : "concerne"
  PROFILES |o--o{ REFUNDS : "demande"
  COUNTRIES |o--o{ ADVERTISEMENTS : "cible"
  PROFILES |o..o{ AUDIT_LOGS : "agit, sans clé étrangère"

  PRICING_PLANS {
    uuid id PK
    text plan_code
    char currency_code FK
    bigint amount_minor
    smallint period_months
    timestamptz effective_from
    boolean is_active
  }
  SUBSCRIPTIONS {
    uuid id PK
    uuid restaurant_id FK
    uuid pricing_plan_id FK
    bigint amount_minor
    char currency_code FK
    subscription_status status
    timestamptz started_at
    timestamptz expires_at
    timestamptz last_payment_at
    payment_status payment_status
    text transaction_reference
  }
  PAYMENTS {
    uuid id PK
    uuid restaurant_id FK
    uuid subscription_id FK
    payment_purpose purpose
    bigint amount_minor
    char currency_code FK
    text provider_code
    text internal_reference UK
    text provider_reference
    payment_status status
  }
  PAYMENT_TRANSACTIONS {
    uuid id PK
    uuid payment_id FK
    transaction_type type
    bigint amount_minor
    text provider_transaction_ref
  }
  REFUNDS {
    uuid id PK
    uuid payment_id FK
    bigint amount_minor
    transaction_status status
  }
  WEBHOOK_EVENTS {
    uuid id PK
    text provider_code
    text provider_event_id
    boolean signature_verified
    webhook_processing_status processing_status
  }
  SPONSORED_RESTAURANTS {
    uuid id PK
    uuid restaurant_id FK
    uuid payment_id FK
    sponsorship_status status
  }
  NOTIFICATIONS {
    uuid id PK
    uuid user_id FK
    notification_type type
    text dedupe_key UK
    timestamptz read_at
  }
  AUDIT_LOGS {
    uuid id PK
    uuid actor_id
    text action
    audit_outcome outcome
    timestamptz occurred_at
  }
  ADVERTISEMENTS {
    uuid id PK
    text target_url
    advertisement_status status
  }
  PLATFORM_SETTINGS {
    text key PK
    jsonb value
    boolean is_sensitive
  }
```

`platform_settings` n'a aucune relation structurante. `audit_logs.actor_id` n'est volontairement pas une clé étrangère (relation en pointillé) : supprimer ou anonymiser un compte ne doit jamais bloquer, ni modifier, le journal.


## 3. Types énumérés

| Type | Valeurs |
| --- | --- |
| `app_role` | `visitor`, `restaurateur`, `admin`, `superadmin` (réalisé en phase 6 ; `visitor` n'est attribué à personne) |
| `account_status` | `active`, `suspended` (**non créé** : remplacé par `profiles.is_active`, section 0.2) |
| `restaurant_status` | `draft`, `pending_payment`, `active`, `inactive`, `suspended`, `archived` (réalisé en phase 7) |
| `meal_service` | `breakfast`, `lunch`, `snack`, `dinner` |
| `subscription_status` | `pending`, `active`, `expired`, `suspended`, `canceled`, `payment_failed` |
| `payment_status` | `pending`, `succeeded`, `failed`, `canceled`, `refunded`, `partially_refunded` |
| `payment_purpose` | `subscription`, `sponsorship` |
| `payment_method` | `wave`, `orange_money`, `mtn_momo`, `other_mobile_money`, `card` (réalisé) |
| `transaction_type` | `charge`, `refund` |
| `transaction_status` | `pending`, `succeeded`, `failed` |
| `price_status` | **non créé** : un tarif est actif ou non (`pricing_plans.is_active`) et valable sur une période (section 0.2) |
| `notification_type` | `subscription_expiring`, `subscription_expired`, `payment_succeeded`, `payment_failed`, `restaurant_suspended`, `restaurant_reactivated` (réalisé) |
| `notification_channel` | `in_app`, `email` |
| `notification_status` | **non créé** : la lecture est portée par `notifications.read_at` (section 0.2) |
| `advertisement_status` | `draft`, `active`, `paused`, `ended` |
| `sponsorship_status` | `pending`, `active`, `ended`, `canceled` |
| `suggestion_status` | `pending`, `approved`, `rejected` (**non créé** : la table des suggestions viendra plus tard) |
| `text_direction` | `ltr`, `rtl` (**non créé** : la table `languages` n'existe pas, section 0.2) |
| `phone_policy` | `required`, `optional` (réalisé en phase 6) |
| `hierarchy_level` | `region`, `department`, `arrondissement`, `commune`, `locality` (réalisé en phase 6) |
| `economic_zone` | `uemoa`, `cemac`, `other` (réalisé) |
| `audit_outcome` | `success`, `denied`, `error` |
| `webhook_processing_status` | `received`, `processing`, `processed`, `failed`, `ignored` (réalisé en phase 7) |

Les statuts du cahier (partie 6.2) sont tous représentés : en attente (`pending`), actif (`active`), expiré (`expired`), suspendu (`suspended`), annulé (`canceled`), échec de paiement (`payment_failed`). L'ajout d'une valeur à un type énuméré est une migration simple ; la suppression ou le renommage ne l'est pas, d'où le soin apporté à ces listes.

### Cycle de vie d'un restaurant

Réalisé en phase 7 : voir la section 0.4 (statuts, invariants garantis par la base, règle de visibilité publique). La colonne `visible_until` de la conception initiale n'existe pas : la visibilité est la colonne dérivée `is_publicly_visible`.


## 4. Tables prévues par le cahier

> **Conception initiale.** Les sections 4 à 9 décrivent la conception de la phase 1, conservée pour mémoire et pour les règles qui restent à réaliser (lecture publique, politiques RLS, stockage). Quand elles diffèrent du schéma réalisé, **la section 0 et le dictionnaire de la section 11 prévalent**.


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
- **Déclencheur d’inscription (phase 10).** `private.handle_new_user`, déclenché après chaque insertion dans `auth.users` (migration `20261120090000_handle_new_user.sql`), crée dans la même transaction le profil (identifiant, nom complet, e-mail, téléphone facultatif) et le rôle `restaurateur` (écrit en dur : jamais lu des métadonnées). Les métadonnées reçues sont traitées comme non fiables et revalidées ; une erreur annule l’inscription entière. La fonction est `SECURITY DEFINER` avec un `search_path` vide et n’est exécutable ni par `PUBLIC`, ni par `anon`, ni par `authenticated`. Tests : `supabase/tests/database/24-signup-trigger.test.sql`.
- **Conséquence pour les tests.** Tout compte créé dans `auth.users` reçoit désormais un profil et un rôle. Les tests pgTAP 03 à 21, qui construisent eux-mêmes profils et rôles, créent leurs comptes Auth avec `set local session_replication_role = replica` (les gâchettes ordinaires, donc celle d’inscription, ne s’exécutent pas le temps de l’insertion) ; les suites Vitest de `tests/supabase` donnent un nom complet aux comptes créés par l’API d’administration. Aucune assertion n’a été modifiée.
- **Reste à faire.** La **resynchronisation** de `profiles.email` lors d’un changement d’adresse (la source de vérité reste `auth.users.email`) viendra avec la phase de gestion du profil.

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

Les valeurs de `countries` et `currencies` (indicatifs, fuseaux, devises, noms) sont importées depuis des sources officielles et vérifiées, jamais saisies de mémoire ([geography-strategy.md](geography-strategy.md), section 4.3). Les 24 pays sont chargés actifs au premier chargement des données de départ (décision du propriétaire du 22/11/2026, après l'import de leurs subdivisions) ; rejouer le script ne réécrit jamais `is_active`.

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

**Lecture publique (prompt 13).** Le visiteur (`anon`) ne lit que `id`, `country_id`, `parent_id`, `level_id`, `code`, `name`, `translations` et `is_active` (privilèges de colonnes) : ni la provenance, ni les dates, ni les centres. Les comptes connectés lisent toutes les colonnes ; l'écriture reste réservée à la permission `geography:manage`. Le Sénégal est chargé par `supabase/seed/005_geography_sn.sql` : 14 régions, 46 départements, 125 arrondissements ([geography-coverage.md](geography-coverage.md)).

### 4.5. `restaurants`

| Colonne | Contenu |
| --- | --- |
| `id`, `owner_id` | Identifiant et propriétaire principal unique (référence `profiles`) |
| `slug` | Identifiant d'URL unique, en minuscules, immuable après la première publication |
| `name` | Nom, obligatoire |
| `description`, `primary_locale` | Description facultative en texte brut ; langue principale des textes saisis par le restaurateur (description et plats) |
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

`restaurant_id`, `storage_path` (unique, nom généré par le serveur), `position`, `is_primary` (une seule photo principale par restaurant, garantie par un index unique partiel), `content_type`, `byte_size`, `width`, `height`. Le nombre maximal de photos par restaurant est de **huit** (réponse à la question ouverte 20, prompt 14) : la base le garantit (`private.enforce_photo_limit`, qui verrouille la ligne du restaurant avant de compter, donc sûr sous des envois simultanés). Chaque photo peut avoir une **miniature** de 400 px (`thumbnail_path`, même format de chemin, fixée à la création, jamais modifiée). La suppression d'une ligne s'accompagne de celle du fichier ; une tâche de nettoyage supprime les fichiers orphelins.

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

Visibilité renforcée temporaire (cahier, partie 2.3.B) : `restaurant_id`, `payment_id`, `starts_at`, `ends_at`, `status`. Une contrainte d'exclusion interdit deux périodes actives qui se chevauchent pour le même restaurant. Depuis la phase 22 : `offered_by` et `offered_at` (mise en avant offerte) ; l'effet sur le classement est décidé (question 19) : une seule place, la deuxième, dans le rayon `sponsored.radius_km`.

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
| `scheduled_job_runs` | **Créée en phase 19.** Journal d'exécution des tâches planifiées : début, fin, statut, lignes traitées, erreurs, codes d'erreur par étape (reprise après échec, partie 17, point 6). Écrite par le serveur seulement ; lue par `audit:read` |
| `platform_settings` | Paramètres généraux modifiables par l'administration (partie 7.3), avec indicateur de sensibilité |

Tables envisagées mais **volontairement différées** :

- `restaurant_translations` et `menu_translations` : **créées en phase 23** (structure seulement). Le cahier prévoit des traductions ultérieures des contenus rédigés par les restaurateurs (partie 8) : la langue principale est dans `restaurants.primary_locale`, et aucune traduction n'est demandée ni écrite pour l'instant.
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

> **Réalisé en phase 8.** La surface publique est constituée des quatre vues `public_restaurants`, `public_restaurant_photos`, `public_menu_categories` et `public_restaurant_menus`, en `security_invoker` au-dessus de vues du schéma `private` (voir [security.md](security.md), section 5.1). Les fonctions de recherche de proximité, de nom et de zone ont été réalisées en phase 16 (section 7.1). **Phase 17** : les vues des photos et des menus exposent aussi la miniature (`thumbnail_path`), pour que les pages publiques n'affichent que des vignettes légères.

Aucune politique n'ouvre `restaurants`, `restaurant_photos`, `menu_categories` ni `restaurant_menus` au rôle anonyme. Les objets suivants, à colonnes explicites et filtre d'éligibilité intégré, constituent toute la surface publique (noms provisoires) :

- vues `public_restaurants`, `public_restaurant_photos`, `public_menu_categories`, `public_restaurant_menus` ;
- fonction `search_nearby_restaurants` (proximité) et fonction de recherche par zone et par nom ;
- vues de référentiels : pays, unités administratives, langues, prix validés.

Fonctions d'aide, non exposées (schéma `private`) : appartenance d'un restaurant à l'utilisateur, détention d'une permission, éligibilité d'un restaurant. Fonctions système (appelées par les webhooks et les tâches planifiées uniquement) : création d'une intention de paiement, confirmation de paiement, expiration des abonnements, consommation d'un jeton de limitation.

### 7.1. Recherche géographique (phase 16)

Aucune table ni politique de plus : deux fonctions, deux vues privées, une fonction d'aide, deux index. Mesures et plans : [scalability.md](scalability.md), section 14 ; menaces et mesures : [security.md](security.md), section 25.

| Objet | Rôle | Sécurité |
| --- | --- | --- |
| `private.searchable_restaurants` (vue) | Restaurants **éligibles** (actifs, visibles, abonnement actif et non échu dans le temps, même critère que `private.visible_restaurants` : un test compare les deux ensembles) avec leur position, leur zone, les noms normalisés et le numéro | Propriétaire des migrations (lit hors RLS) ; lecture accordée à `anon` et `authenticated` ; ni propriétaire, ni statut, ni donnée de modération |
| `private.searchable_primary_photos` (vue) | Miniature de la photo principale des restaurants éligibles (à défaut, la photo elle-même) | Idem |
| `private.search_normalize(text)` | Minuscules et suppression des accents (`unaccent`), **immuable** (indexable) | Exécutable par `anon`, `authenticated` et `service_role`, jamais par PUBLIC : PostgreSQL contrôle le droit du rôle qui exécute l'expression (vue ou maintenance de l'index du nom) ; fonction pure, aucune lecture de table |
| `search_nearby_restaurants(latitude, longitude, taille, distance_après, id_après)` | Les restaurants éligibles les plus proches d'un point, par l'index GiST partiel ; curseur (distance, identifiant) | SECURITY INVOKER, `search_path` vide ; sept colonnes ; dix lignes au plus ; erreurs `22023` |
| `search_restaurants(nom, pays, zone, quartier, latitude, longitude, taille, distance_après, nom_après, id_après)` | Recherche par nom (trigrammes, sans accent), pays, zone (une des cinq colonnes administratives), quartier ; **une zone ou une position sont exigées** ; classée par distance si un point est fourni, sinon par nom | Idem ; les jokers de `LIKE` sont neutralisés |

Colonnes renvoyées par les deux fonctions, **exactement** (un test pgTAP compare la signature) : `id`, `slug`, `name`, `thumbnail_path`, `distance_m` (mètres, distance sphérique de PostGIS ; nulle sans point de départ), `phone_country_code`, `phone_number`.

Règles communes : éligibilité contrôlée **à chaque requête** ; taille de page ramenée à dix (nulle : dix, zéro ou négative : un) ; latitude et longitude validées (hors bornes, NaN et infini refusés) ; curseur cohérent (les deux valeurs ou aucune) ; plans personnalisés (`plan_cache_mode = force_custom_plan`) pour que les filtres facultatifs soient simplifiés avant le choix des index. **La distance du curseur est relue par l'identifiant** : l'API sérialise les nombres décimaux avec quinze chiffres significatifs (`extra_float_digits` vaut 0), la distance reçue peut donc différer de la vraie valeur au seizième chiffre, et une comparaison stricte renverrait de nouveau la dernière ligne ou en sauterait une (défaut trouvé par le test d'intégration de l'API) ; la base recalcule la distance exacte de la dernière ligne vue avec la même expression et le même point, et ne se sert de la valeur du curseur que si ce restaurant n'est plus éligible.

Le classement par distance avec filtres (nom, zone) suit une stratégie **en deux temps**, exacte dans les deux cas : on lit d'abord les mille restaurants les plus proches (en continu, la lecture s'arrête dès que la page est pleine) et on applique les filtres ; si la page n'est pas pleine, on filtre d'abord par l'index (trigrammes ou zone) puis on trie par distance. Raison et mesures : [scalability.md](scalability.md), section 14.

### 7.2. Traitement des paiements (phase 18)

Migration `20261124120000_payments_processing.sql`. Deux fonctions du schéma `public`, `SECURITY DEFINER` (chemin de recherche vide), **exécutables par `service_role` seulement** (la liste fermée des fonctions exposées à `anon` et `authenticated` ne change pas : recherche uniquement) :

| Fonction | Rôle |
| --- | --- |
| `begin_subscription_payment(restaurant, prestataire, moyen, version de prix, durée de validité, requête)` | Crée la tentative `pending`. **Relit le prix** (version en vigueur, devise du pays, `restaurant_base`) : aucun montant en paramètre. Verrouille l'abonnement. Refuse un restaurant autre que `pending_payment` ou `active`, un abonnement `suspended`, une tentative récente en cours ; abandonne une tentative de plus de 30 minutes. Retourne un objet JSON `{ ok, ... }`. |
| `process_payment_webhook(prestataire, événement, type, référence interne, charge expurgée, [référence prestataire, montant, devise, code d'échec, requête])` | Applique UN événement déjà authentifié, dans une transaction : idempotence par `webhook_events`, rapprochement référence + devise + montant attendu, paiement, `payment_transactions`, abonnement, restaurant (`pending_payment` → `active`), remboursements, `audit_logs`. Retourne `{ outcome, reason?, ... }`. |
| `expire_due_subscriptions(taille de lot, identifiants exclus, requête)` | Phase 19. Traite UN lot d'abonnements `active` dont l'échéance est dépassée (horloge de la base) : `expired`, restaurant `active` → `inactive` (visibilité recalculée), audit, notifications. `FOR UPDATE SKIP LOCKED` ; point de sauvegarde par ligne (une ligne en échec est annulée seule et reprise ensuite) ; idempotente. Retourne `{ scanned, processed, failed, failed_ids, error_codes, slugs }`. `service_role` seulement |
| `enqueue_expiry_reminders(taille de lot)` | Phase 19. Crée les rappels J-7, J-3 et J-1 (notification dans l'application et e-mail), UN par abonnement, échéance, seuil et canal (clé d'unicité). Retourne `{ candidates, created }`. `service_role` seulement |
| `claim_pending_emails(taille de lot, bail en minutes, tentatives maximales)` | Phase 19. Réserve les e-mails à envoyer (canal `email`, non envoyés, de moins de 3 jours, sous la limite de tentatives) avec un bail, `SKIP LOCKED`, et retourne de quoi les composer (type, paramètres, langue, adresse, nom du restaurant). `service_role` seulement |
| `mark_email_delivery(message, envoyé, code d'erreur)` | Phase 19. Consigne la date d'envoi, ou un CODE d'erreur et une attente de 30 minutes par tentative. `service_role` seulement |
| `start_scheduled_job_run(tâche, requête)` et `finish_scheduled_job_run(exécution, statut, lignes, erreurs, détail)` | Phase 19. Ouvrent et closent une ligne de `scheduled_job_runs` ; l'ouverture marque « interrompue » une exécution restée en cours plus d'une heure et purge les lignes de plus de 90 jours. `service_role` seulement |
| `private.subscription_next_status(état, événement)` | Table des transitions de l'abonnement (19 lignes) ; `NULL` si interdit. Copie dans `src/lib/payments/state-machine.ts`, comparée par un test. |
| `private.payment_next_status(état, événement)` | Table des transitions du paiement (9 lignes). |

Voir [payments.md](payments.md), sections 7 à 10, pour les résultats et les codes de réponse. Tests : `supabase/tests/database/32-payments-processing.test.sql`.

### 7.3. Plan de site (phase 24)

Migration `20261204170000_seo_sitemap.sql`. Une vue privée et une fonction ; aucune table de plus.

| Objet | Rôle | Sécurité |
| --- | --- | --- |
| `private.sitemap_restaurants` (vue) | Identifiant d'URL et date de dernière modification (fiche, services, plats, photos) des seuls restaurants éligibles | Propriétaire des migrations ; deux colonnes ; lecture accordée à `anon` et `authenticated`, aucune écriture |
| `public_sitemap_restaurants(décalage, limite)` | Une tranche de la liste, triée par identifiant, avec le total | SECURITY INVOKER, `search_path` vide ; trois colonnes ; mille lignes au plus ; bornes appliquées dans la fonction |

Elle s'ajoute à la liste fermée des fonctions exposées à `anon` et `authenticated` (tests pgTAP 06 et 22). Tests : `supabase/tests/database/39-seo-sitemap.test.sql`.

## 8. Politiques RLS : principes

> **Réalisé en phase 8.** Les politiques, leurs règles et leurs tests sont décrits dans [security.md](security.md), section 5.1, et prévalent sur ces principes en cas de différence.

- RLS activée et forcée sur chaque table ; aucune politique signifie aucun accès.
- Chaque politique cite explicitement le rôle visé (`anon`, `authenticated`) et l'opération (lecture, insertion, modification, suppression).
- L'identité est lue par un appel de sous-requête unique par instruction pour permettre au moteur de la mettre en cache.
- Quand une politique de lecture réunit une permission et la propriété, la **permission est écrite en premier** : évaluée une fois par requête, elle évite à l'administration un contrôle de propriété à chaque ligne (migration `20261205090000_rls_permission_first.sql`, test pgTAP 40 ; mesures : [performance.md](performance.md), section 8).
- La propriété se vérifie à partir de `owner_id` et des clés étrangères, jamais d'une valeur envoyée par le client ; les politiques d'insertion et de modification utilisent aussi une clause de contrôle (ce qui est écrit doit rester conforme).
- Les vues qui s'appuient sur des tables protégées s'exécutent avec les droits de l'appelant, sauf les vues publiques volontairement à privilèges élevés (ADR-009).
- Les fonctions à privilèges élevés fixent leur chemin de recherche, valident leurs arguments et n'accordent l'exécution qu'aux rôles prévus.
- Chaque politique est couverte par au moins un test d'accès autorisé et un test d'accès interdit ([roles-permissions.md](roles-permissions.md), section 7).

## 9. Stockage de fichiers

> **Réalisé en phase 8.** Seaux privés, limites de 5 Mio et de types au niveau du seau, chemin `{restaurant_id}/{uuid}.{extension}` imposé, fichiers immuables : voir [security.md](security.md), section 5.1.

Deux seaux : `restaurant-photos` et `menu-photos`. Chemins `{restaurant_id}/{uuid}.webp`. Types autorisés limités (JPEG, PNG, WebP à l'envoi), taille maximale configurée au niveau du seau et revérifiée côté serveur, noms générés par le serveur, politiques sur `storage.objects` conformes à la matrice de [roles-permissions.md](roles-permissions.md), section 5.6. Le traitement des images est décrit dans [security.md](security.md) et [scalability.md](scalability.md).

Depuis la migration `20261205170000_storage_registered_files.sql` : seuls les fichiers **enregistrés** comme photo ou miniature sont lisibles par le public (`private.is_registered_file`), et un déclencheur plafonne les fichiers par restaurant (60 dans `restaurant-photos`, 240 dans `menu-photos`).

Depuis la migration `20261210120000_photos_registered_by_server.sql` (constat F7) : le propriétaire n'écrit plus lui-même la ligne d'une photo (`insert` retiré sur `restaurant_photos`, politique d'insertion supprimée) ni `photo_path` et `thumbnail_path` d'un menu. Deux fonctions publiques réservées à `service_role` les écrivent : `register_restaurant_photo(p_actor, p_restaurant_id, p_storage_path, p_storage_object_id, p_thumbnail_path, p_thumbnail_object_id, p_alt_text, p_content_type, p_width, p_height, p_byte_size)` (renvoie l'identifiant de la photo ; position et photo principale calculées sous le verrou du restaurant) et `set_menu_photo(p_actor, p_restaurant_id, p_menu_id, p_photo_path, p_photo_object_id, p_thumbnail_path, p_thumbnail_object_id)` (photo et miniature ensemble ou retirées ensemble). Deux contrôles internes (`private.assert_owner_can_edit`, `private.assert_stored_object`) vérifient l'acteur transmis, l'état du restaurant et l'identité du fichier (nom, identifiant d'objet, poids) ; un déclencheur `refuse_registered_file_name` sur `storage.objects` refuse (23505) de redéposer un nom déjà enregistré, ou de renommer un fichier vers ce nom. Codes d'erreur : `42501` (acteur ou restaurant refusé), `P0002` (fichier absent ou remplacé), `22023` (photo sans miniature), `23514` (règle de chemin ou limite de huit photos).

## 10. Récapitulatif des tables

Les 28 tables réalisées (phases 6, 7, 14, 18, 19 et 23) sont toutes dans le schéma `public`, avec la RLS activée et forcée.

| Origine | Tables |
| --- | --- |
| Cahier des charges (15) | `profiles`, `user_roles`, `countries`, `administrative_regions`, `restaurants`, `restaurant_photos`, `restaurant_menus`, `menu_categories`, `subscriptions`, `payments`, `payment_transactions`, `advertisements`, `sponsored_restaurants`, `notifications`, `audit_logs` |
| Complémentaires réalisées (13) | `permissions`, `role_permissions`, `user_permissions`, `currencies`, `country_admin_levels`, `country_payment_methods`, `pricing_plans`, `refunds`, `webhook_events`, `platform_settings`, `restaurant_drafts`, `restaurant_translations`, `menu_translations` |

Tables de la conception initiale **non créées** : `languages` (contrainte sur `profiles.preferred_locale`), `administrative_unit_names` (colonne `translations`), `geo_import_batches` (colonnes `source` et `data_version`), `plans` et `plan_prices` (remplacées par `pricing_plans`), `payment_providers` (code de prestataire contrôlé par un format), `payment_webhook_events` (réalisée sous le nom `webhook_events`). Restent à concevoir avec les phases qui en ont besoin : `administrative_unit_suggestions`, `rate_limit_counters` et `scheduled_job_runs` (schéma `private`).

Les tables du schéma `public` sont exposées par l'API de Supabase et ont donc la RLS activée et forcée ; sans politique, l'accès est refusé (les politiques arrivent au prompt 08).


## 11. Dictionnaire des données

Ce dictionnaire décrit **chaque colonne de chaque table du schéma `public`** (28 tables). Les types, les obligations et les valeurs par défaut sont lus dans le catalogue de la base ; les descriptions reprennent les commentaires de colonne de la base ou, à défaut, les règles des migrations. Il prévaut sur les sections 4 à 9 en cas de différence. Un test (`scripts/__tests__/database-dictionary.test.ts`) échoue si une table ou une colonne des types générés (`src/lib/supabase/database.types.ts`) n'y figure pas : toute migration qui ajoute une colonne oblige à la documenter.

Les contraintes complètes (formats, bornes, unicités, exclusions) sont dans les migrations de la section 0.1, qui font foi. « Référence » indique la clé étrangère et son comportement à la suppression : `RESTRICT` pour les données financières et d'audit (jamais supprimées en cascade), `CASCADE` pour les dépendances sans valeur propre, `SET NULL` pour l'auteur d'une action dont le compte disparaît.

### 11.1. Identité, droits et géographie (phase 6)

#### `profiles`

Profil d'un compte (un par compte Supabase Auth) : exactement les champs du formulaire d'inscription.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui |  | Identifiant du compte Supabase Auth (auth.users.id). |
| `full_name` | `text` | oui |  | Nom complet, obligatoire (1 à 120 caractères, sans espace en début ou fin). |
| `email` | `citext` | oui |  | Adresse e-mail (insensible à la casse, unique). Copie de auth.users.email. |
| `phone` | `text` | non |  | Téléphone au format E.164 (+ et 7 à 15 chiffres), facultatif. |
| `preferred_locale` | `text` | oui | `'fr'` | Langue de l'interface : fr, en, es, pt ou ar. |
| `is_active` | `boolean` | oui | `true` | Faux si le compte est suspendu. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `user_roles`

Rôles applicatifs d'un utilisateur (cumulables).

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `user_id` | `uuid` | oui |  | Utilisateur. Référence `profiles` (CASCADE). |
| `role` | `app_role` | oui |  | Rôle attribué. |
| `granted_by` | `uuid` | non |  | Administrateur qui a attribué le rôle ; conservé nul si son compte disparaît. Référence `profiles` (SET NULL). |
| `granted_at` | `timestamptz` | oui | `now()` | Date d'attribution (UTC). |

#### `permissions`

Catalogue des permissions granulaires ; certaines sont réservées au superadministrateur.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `code` | `text` | oui |  | Code de la permission, de la forme « ressource:opération », clé primaire. |
| `description` | `text` | oui |  | Rôle de la permission. |
| `is_reserved` | `boolean` | oui | `false` | Vrai : attribuable uniquement au superadministrateur. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |

#### `role_permissions`

Permissions détenues d'office par un rôle.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `role` | `app_role` | oui |  | Rôle qui détient la permission. |
| `permission_code` | `text` | oui |  | Permission détenue. Référence `permissions` (RESTRICT). |

#### `user_permissions`

Permissions accordées individuellement à un utilisateur.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `user_id` | `uuid` | oui |  | Utilisateur qui reçoit la permission. Référence `profiles` (CASCADE). |
| `permission_code` | `text` | oui |  | Permission accordée. Référence `permissions` (RESTRICT). |
| `granted_by` | `uuid` | non |  | Administrateur qui l'a accordée ; conservé nul si son compte disparaît. Référence `profiles` (SET NULL). |
| `granted_at` | `timestamptz` | oui | `now()` | Date d'attribution (UTC). |

#### `currencies`

Devises (ISO 4217) et leur unité minimale.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `code` | `char(3)` | oui |  | Code ISO 4217, clé primaire. |
| `name` | `text` | oui |  | Nom officiel de la devise en anglais (liste ISO 4217). |
| `decimals` | `smallint` | oui |  | Décimales de la devise (exposant ISO 4217) : 0 pour le franc CFA. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `countries`

Pays pris en charge, créés inactifs ; activés après import et relecture de leurs subdivisions (subdivisions des 24 pays importées le 22/11/2026 ; les 24 pays sont actifs dans les données de départ locales).  Le Sénégal (pays pilote) est actif depuis le 22/11/2026 (décision du propriétaire, après recoupement de ses données).

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `iso2` | `char(2)` | oui |  | Code ISO 3166-1 alpha-2, unique. |
| `iso3` | `char(3)` | oui |  | Code ISO 3166-1 alpha-3, unique. |
| `names` | `jsonb` | oui |  | Noms du pays dans les cinq langues de l'interface (jsonb). |
| `dial_code` | `text` | oui |  | Indicatif téléphonique international (UIT E.164), sans « + ». |
| `currency_code` | `char(3)` | oui |  | Devise (code ISO 4217). Référence `currencies` (RESTRICT). |
| `default_timezone` | `text` | oui |  | Fuseau horaire IANA par défaut du pays. |
| `default_locale` | `text` | oui |  | Langue d'interface par défaut du pays (parmi fr, en, es, pt, ar). |
| `phone_policy` | `phone_policy` | oui | `'optional'` | Politique du téléphone à l'inscription : required ou optional. |
| `is_active` | `boolean` | oui | `false` | Pays ouvert : activé après contrôle et relecture des données géographiques. |
| `economic_zone` | `economic_zone` | oui | `'other'` | Zone économique : UEMOA, CEMAC ou autre. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |
| `bbox_west` | `numeric(9,6)` | non |  | Emprise du pays (WGS 84) : longitude ouest. Les quatre bornes vont ensemble ; ouest avant est, sud avant nord. Sert au contrôle de plausibilité des coordonnées GPS. |
| `bbox_south` | `numeric(9,6)` | non |  | Emprise du pays (WGS 84) : latitude sud. Les quatre bornes vont ensemble ; ouest avant est, sud avant nord. Sert au contrôle de plausibilité des coordonnées GPS. |
| `bbox_east` | `numeric(9,6)` | non |  | Emprise du pays (WGS 84) : longitude est. Les quatre bornes vont ensemble ; ouest avant est, sud avant nord. Sert au contrôle de plausibilité des coordonnées GPS. |
| `bbox_north` | `numeric(9,6)` | non |  | Emprise du pays (WGS 84) : latitude nord. Les quatre bornes vont ensemble ; ouest avant est, sud avant nord. Sert au contrôle de plausibilité des coordonnées GPS. |

#### `country_admin_levels`

Niveaux administratifs propres à chaque pays.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `country_id` | `uuid` | oui |  | Pays. Référence `countries` (RESTRICT). |
| `depth` | `smallint` | oui |  | Rang du niveau dans le pays (1 = le plus haut). |
| `code` | `text` | oui |  | Code du niveau (par exemple « region »), unique par pays. |
| `labels` | `jsonb` | oui |  | Libellés du niveau par langue (au moins une). |
| `hierarchy_level` | `hierarchy_level` | non |  | Niveau du cahier correspondant (région, département, arrondissement, commune, localité), s'il existe. |
| `is_required` | `boolean` | oui | `true` | Niveau obligatoire pour localiser un restaurant de ce pays. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `country_payment_methods`

Moyens de paiement disponibles par pays, inactifs par défaut.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `country_id` | `uuid` | oui |  | Pays. Référence `countries` (CASCADE). |
| `method` | `payment_method` | oui |  | Moyen de paiement, clé primaire avec le pays. |
| `is_active` | `boolean` | oui | `false` | Disponible dans ce pays ; faux par défaut. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `administrative_regions`

Subdivisions administratives de tous les pays, en une hiérarchie unique.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `country_id` | `uuid` | oui |  | Pays. Référence `countries` (RESTRICT). |
| `parent_id` | `uuid` | non |  | Unité parente, du même pays et d'un niveau strictement plus haut. Référence `administrative_regions` (RESTRICT). |
| `level_id` | `uuid` | oui |  | Niveau du pays (country_admin_levels), du même pays. |
| `code` | `text` | non |  | Code officiel de la source, unique par pays et par niveau lorsqu'il existe. |
| `name` | `text` | oui |  | Nom officiel de l'unité. |
| `translations` | `jsonb` | oui | `'{}'` | Noms par langue (cinq langues autorisées). |
| `source` | `text` | oui |  | Source des données (organisme, jeu de données). |
| `data_version` | `text` | oui |  | Version ou date de la source utilisée. |
| `centroid` | `geography(Point,4326)` | non |  | Centroïde (geography Point, WGS 84), facultatif. |
| `is_active` | `boolean` | oui | `true` | Unité utilisable pour localiser un restaurant. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

### 11.2. Restaurants, contenus, facturation et plateforme (phase 7)

#### `restaurants`

Un restaurant : identité, localisation, contact, statut de cycle de vie et visibilité publique dérivée.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `owner_id` | `uuid` | oui |  | Propriétaire principal (profil). Réservé au serveur : non modifiable par le client. Référence `profiles` (RESTRICT). |
| `slug` | `text` | oui |  | Identifiant d'URL (minuscules, chiffres et tirets), unique ; immuable après la première publication. |
| `name` | `text` | oui |  | Nom du restaurant (1 à 120 caractères, sans balise HTML). |
| `description` | `text` | non |  | Description en texte brut (2 000 caractères au plus), facultative. |
| `primary_locale` | `text` | oui | `'fr'` | Langue principale des textes saisis par le restaurateur (`fr`, `en`, `es`, `pt` ou `ar`) : elle fixe leur sens de lecture à l'écran (phase 23). |
| `country_id` | `uuid` | oui |  | Pays. Référence `countries` (RESTRICT). |
| `region_id` | `uuid` | non |  | Région (niveau « region » du pays), facultative si le pays n'a pas ce niveau. Référence `administrative_regions` (RESTRICT). |
| `department_id` | `uuid` | non |  | Département (niveau « department » du pays). Référence `administrative_regions` (RESTRICT). |
| `arrondissement_id` | `uuid` | non |  | Arrondissement (niveau « arrondissement » du pays). Référence `administrative_regions` (RESTRICT). |
| `commune_id` | `uuid` | non |  | Commune (niveau « commune » du pays). Référence `administrative_regions` (RESTRICT). |
| `locality_id` | `uuid` | non |  | Ville ou village (niveau « locality » du pays). Référence `administrative_regions` (RESTRICT). |
| `neighborhood` | `text` | oui |  | Quartier, obligatoire. |
| `manual_locality` | `text` | non |  | Localité saisie à la main lorsqu'elle manque dans les données ; signalée à la modération. |
| `manual_locality_flagged_at` | `timestamptz` | non |  | Date du signalement à la modération (posée par la base). |
| `manual_locality_reviewed_at` | `timestamptz` | non |  | Date de relecture du signalement par la modération. |
| `phone_country_code` | `text` | oui |  | Indicatif téléphonique, chiffres seulement, sans « + ». |
| `phone_number` | `text` | oui |  | Numéro national (chiffres seulement) ; téléphone et WhatsApp. |
| `latitude` | `numeric(9,6)` | oui |  | Latitude WGS 84, de −90 à 90, six décimales. |
| `longitude` | `numeric(9,6)` | oui |  | Longitude WGS 84, de −180 à 180, six décimales. |
| `location` | `geography(Point,4326)` | non | calculée (colonne générée) | Point géographique WGS 84, déduit de la latitude et de la longitude. |
| `status` | `restaurant_status` | oui | `'draft'` | Statut du cycle de vie. Réservé au serveur ; un client ne crée que des brouillons. |
| `is_publicly_visible` | `boolean` | oui | `false` | Dérivé : restaurant actif ET abonnement actif. Jamais modifiable directement. |
| `timezone` | `text` | oui |  | Fuseau horaire IANA du restaurant (celui du pays par défaut). |
| `published_at` | `timestamptz` | non |  | Première activation. Posée par la base ; après cette date, le slug est figé. |
| `archived_at` | `timestamptz` | non |  | Date d'archivage, renseignée si et seulement si le statut est « archived ». |
| `deactivated_by_admin_at` | `timestamptz` | non |  | Désactivation décidée par l'administration (seulement avec le statut « inactive ») : ni un paiement ni un renouvellement ne réactive le restaurant (phase 21). |
| `reviewed_at` | `timestamptz` | non |  | Fiche vérifiée par la modération (phase 21). |
| `description_reviewed_at` | `timestamptz` | non |  | Description vérifiée ; remise à nul à chaque modification de la description (phase 21). |
| `description_hidden_at` | `timestamptz` | non |  | Description rejetée : masquée au public ; remise à nul à chaque modification (phase 21). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `restaurant_photos`

Photos d'un restaurant ; une seule photo principale par restaurant.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `restaurant_id` | `uuid` | oui |  | Restaurant propriétaire de la photo. Référence `restaurants` (CASCADE). |
| `storage_path` | `text` | oui |  | Chemin dans le seau de stockage : {restaurant_id}/{uuid}.{extension}. |
| `position` | `smallint` | oui | `0` | Ordre d'affichage. |
| `is_primary` | `boolean` | oui | `false` | Photo principale (une seule par restaurant, index unique partiel). |
| `alt_text` | `text` | oui |  | Texte alternatif de l'image, obligatoire. |
| `content_type` | `text` | oui |  | Type du fichier : image/webp, image/jpeg ou image/png. |
| `width` | `integer` | oui |  | Largeur en pixels (1 à 10 000). |
| `height` | `integer` | oui |  | Hauteur en pixels (1 à 10 000). |
| `byte_size` | `integer` | oui |  | Poids du fichier en octets (20 Mio au plus). |
| `thumbnail_path` | `text` | non |  | Chemin de la miniature (400 px de large) dans le seau de stockage : {restaurant_id}/{uuid}.{extension}, facultatif. |
| `reviewed_at` | `timestamptz` | non |  | Photo vérifiée par la modération (phase 21). |
| `hidden_at` | `timestamptz` | non |  | Photo rejetée : masquée au public (phase 21). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |

#### `restaurant_translations`

Traductions facultatives de la description d'un restaurant (phase 23) ; aucune n'est écrite pour l'instant.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `restaurant_id` | `uuid` | oui |  | Restaurant traduit (avec `locale`, clé primaire). Référence `restaurants` (CASCADE). |
| `locale` | `text` | oui |  | Langue de la traduction : `fr`, `en`, `es`, `pt` ou `ar`. |
| `description` | `text` | oui |  | Description traduite, en texte brut (2 000 caractères au plus, sans balise). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `menu_translations`

Traductions facultatives d'un plat (phase 23) ; aucune n'est écrite pour l'instant.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `menu_id` | `uuid` | oui |  | Plat traduit (avec `locale`, clé primaire). Référence `restaurant_menus` (CASCADE). |
| `locale` | `text` | oui |  | Langue de la traduction : `fr`, `en`, `es`, `pt` ou `ar`. |
| `name` | `text` | oui |  | Nom traduit (1 à 120 caractères, sans balise). |
| `description` | `text` | non |  | Description traduite (1 000 caractères au plus, sans balise). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `restaurant_drafts`

Brouillon de l'assistant de création d'un restaurant : une ligne par restaurateur, lisible par lui seul.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `owner_id` | `uuid` | oui |  | Restaurateur propriétaire du brouillon (clé primaire : un seul brouillon). Référence `profiles` (CASCADE). |
| `step` | `smallint` | oui | `1` | Dernière étape atteinte de l'assistant (1 à 4). |
| `data` | `jsonb` | oui | `'{}'::jsonb` | Réponses déjà données (objet JSON, 8 Kio au plus), revalidées par le serveur à la lecture. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `menu_categories`

Services de repas d'un restaurant (petit déjeuner, déjeuner, goûter, dîner) avec leurs horaires ; quatre lignes inactives créées avec le restaurant.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `restaurant_id` | `uuid` | oui |  | Restaurant concerné. Référence `restaurants` (CASCADE). |
| `kind` | `meal_service` | oui |  | Service : petit déjeuner, déjeuner, goûter ou dîner. Unique par restaurant. |
| `start_time` | `time` | non |  | Heure de début (heure locale du restaurant). |
| `end_time` | `time` | non |  | Heure de fin. Si elle précède l'heure de début, le service se termine le lendemain (par exemple 22:00 à 02:00). Début et fin ne sont jamais égaux. |
| `is_active` | `boolean` | oui | `false` | Une catégorie active exige les deux horaires. |
| `blocked_at` | `timestamptz` | non |  | Catégorie désactivée par l'administration ; le restaurateur ne peut pas la rétablir (phase 21). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `restaurant_menus`

Menus (propositions de plats ou de formules) d'une catégorie ; quinze au plus par catégorie.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `restaurant_id` | `uuid` | oui |  | Restaurant concerné. Référence `restaurants` (CASCADE). |
| `category_id` | `uuid` | oui |  | Catégorie du même restaurant (clé étrangère composite). Référence `menu_categories` (CASCADE). |
| `name` | `text` | oui |  | Nom du menu, sans balise HTML. |
| `description` | `text` | non |  | Texte simple (sauts de ligne autorisés), jamais de HTML. |
| `photo_path` | `text` | non |  | Chemin de la photo du menu dans le seau de stockage, facultatif. |
| `thumbnail_path` | `text` | non |  | Chemin de la miniature (400 px de large) de la photo du menu dans le seau « menu-photos », facultatif ; n'existe qu'avec photo_path. |
| `is_active` | `boolean` | oui | `true` | Désactiver un menu ne le supprime pas. |
| `blocked_at` | `timestamptz` | non |  | Menu désactivé par l'administration ; le restaurateur ne peut pas le rétablir (phase 21). |
| `position` | `smallint` | oui | `0` | Ordre d'affichage dans la catégorie. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `pricing_plans`

Tarifs versionnés par devise ; une version n'est jamais modifiée, une nouvelle la remplace.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `plan_code` | `text` | oui | `'restaurant_base'` | Produit facturé ; « restaurant_base » pour l'abonnement de base. |
| `currency_code` | `char(3)` | oui |  | Devise (code ISO 4217). Référence `currencies` (RESTRICT). |
| `amount_minor` | `bigint` | oui |  | Montant entier dans l'unité minimale de la devise (3000 pour 3 000 FCFA). |
| `period_months` | `smallint` | oui | `1` | Durée couverte par un paiement, en mois. |
| `effective_from` | `timestamptz` | oui |  | Début de validité de cette version. |
| `effective_to` | `timestamptz` | non |  | Fin de validité (exclue) ; nulle si la version est en vigueur sans limite. |
| `is_active` | `boolean` | oui | `false` | Seule une version active est utilisable pour un paiement. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `subscriptions`

Abonnement d'un restaurant (un seul par restaurant), créé en attente avec le restaurant.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `restaurant_id` | `uuid` | oui |  | Restaurant concerné. Référence `restaurants` (RESTRICT). |
| `pricing_plan_id` | `uuid` | non |  | Version de tarif appliquée au dernier paiement. Référence `pricing_plans` (RESTRICT). |
| `amount_minor` | `bigint` | non |  | Montant du dernier paiement, en unité minimale de la devise (entier). |
| `currency_code` | `char(3)` | non |  | Devise (code ISO 4217). Référence `currencies` (RESTRICT). |
| `started_at` | `timestamptz` | non |  | Date de la première activation. |
| `expires_at` | `timestamptz` | non |  | Date d'expiration de la période en cours (UTC). |
| `last_payment_at` | `timestamptz` | non |  | Date du dernier paiement confirmé. |
| `payment_status` | `payment_status` | non |  | Statut du dernier paiement (copie de lecture). |
| `status` | `subscription_status` | oui | `'pending'` | Statut de l'abonnement. Réservé au serveur ; son changement recalcule la visibilité du restaurant. |
| `transaction_reference` | `text` | non |  | Référence de transaction du prestataire pour le dernier paiement. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `payments`

Tentatives de paiement d'un abonnement ou d'une sponsorisation ; montants calculés par le serveur.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `restaurant_id` | `uuid` | oui |  | Restaurant concerné. Référence `restaurants` (RESTRICT). |
| `subscription_id` | `uuid` | non |  | Abonnement réglé ; nul pour une sponsorisation (clé étrangère composite avec le restaurant). Référence `subscriptions` (RESTRICT). |
| `purpose` | `payment_purpose` | oui | `'subscription'` | Objet du paiement : abonnement ou sponsorisation. |
| `pricing_plan_id` | `uuid` | non |  | Version de tarif appliquée. Référence `pricing_plans` (RESTRICT). |
| `amount_minor` | `bigint` | oui |  | Montant dans l'unité minimale de la devise (entier). Immuable après création. |
| `currency_code` | `char(3)` | oui |  | Devise (code ISO 4217). Référence `currencies` (RESTRICT). |
| `provider_code` | `text` | oui |  | Code du prestataire de paiement (minuscules et tirets bas). |
| `method` | `payment_method` | non |  | Moyen de paiement. |
| `internal_reference` | `text` | oui | `'PAY-'` + 20 hexadécimaux | Référence interne unique, générée par la base (clé d'idempotence). |
| `provider_reference` | `text` | non |  | Référence chez le prestataire, unique par prestataire. |
| `status` | `payment_status` | oui | `'pending'` | Statut du paiement. Réservé au serveur. |
| `covers_from` | `timestamptz` | non |  | Début de la période couverte par le paiement. |
| `covers_to` | `timestamptz` | non |  | Fin de la période couverte par le paiement. |
| `failure_code` | `text` | non |  | Code d'échec fourni par le prestataire, sans donnée personnelle. |
| `initiated_at` | `timestamptz` | oui | `now()` | Date d'initiation (UTC). |
| `confirmed_at` | `timestamptz` | non |  | Date de confirmation ; obligatoire pour un paiement réussi ou remboursé. |
| `failed_at` | `timestamptz` | non |  | Date d'échec. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `payment_transactions`

Journal des opérations financières, en ajout seul.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `payment_id` | `uuid` | oui |  | Paiement concerné. Référence `payments` (RESTRICT). |
| `type` | `transaction_type` | oui |  | Débit (« charge ») ou remboursement (« refund »). |
| `status` | `transaction_status` | oui |  | Statut de l'opération. |
| `amount_minor` | `bigint` | oui |  | Montant entier dans l'unité minimale de la devise. |
| `currency_code` | `char(3)` | oui |  | Devise (code ISO 4217). Référence `currencies` (RESTRICT). |
| `provider_code` | `text` | oui |  | Code du prestataire. |
| `provider_transaction_ref` | `text` | non |  | Référence de transaction chez le prestataire, unique par prestataire. |
| `webhook_event_id` | `uuid` | non |  | Notification d'origine, si l'opération en vient. Référence `webhook_events` (RESTRICT). |
| `payload` | `jsonb` | oui | `'{}'` | Charge utile expurgée (aucune donnée personnelle). |
| `occurred_at` | `timestamptz` | oui | `now()` | Horodatage de l'opération (UTC). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |

#### `refunds`

Remboursements d'un paiement ; leur somme ne dépasse jamais le montant payé.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `payment_id` | `uuid` | oui |  | Paiement remboursé. Référence `payments` (RESTRICT). |
| `amount_minor` | `bigint` | oui |  | Montant remboursé, entier dans l'unité minimale de la devise. |
| `currency_code` | `char(3)` | oui |  | Devise (code ISO 4217). Référence `currencies` (RESTRICT). |
| `status` | `transaction_status` | oui | `'pending'` | Statut du remboursement. |
| `reason` | `text` | non |  | Motif (texte court, sans donnée personnelle). |
| `provider_refund_reference` | `text` | non |  | Référence du remboursement chez le prestataire. |
| `requested_by` | `uuid` | non |  | Administrateur demandeur ; conservé nul si son compte disparaît. Référence `profiles` (SET NULL). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `webhook_events`

Notifications reçues des prestataires de paiement : déduplication et preuve de vérification de la signature.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `provider_code` | `text` | oui |  | Code du prestataire. |
| `provider_event_id` | `text` | oui |  | Identifiant de l'événement chez le prestataire, unique par prestataire. |
| `signature_verified` | `boolean` | oui | `false` | Vrai si la signature a été vérifiée par le serveur. |
| `processing_status` | `webhook_processing_status` | oui | `'received'` | État du traitement (reçu, en cours, traité, en échec, ignoré). |
| `attempts` | `integer` | oui | `0` | Nombre de tentatives de traitement. |
| `payload` | `jsonb` | oui | `'{}'` | Charge utile expurgée (aucune donnée personnelle). |
| `last_error` | `text` | non |  | Dernière erreur de traitement, sans donnée personnelle. |
| `received_at` | `timestamptz` | oui | `now()` | Date de réception (UTC). |
| `processed_at` | `timestamptz` | non |  | Date de fin de traitement ; renseignée si et seulement si l'événement est traité. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `advertisements`

Publicités (phase 22) : image dans le seau privé `ad-images`, emplacements `home_bottom` et `search_bottom`, publication par `ads:manage`.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `advertiser_name` | `text` | oui |  | Nom de l'annonceur. |
| `title` | `text` | oui |  | Titre interne. |
| `image_path` | `text` | non |  | Chemin de l'image dans le stockage. |
| `target_url` | `text` | oui |  | Adresse de destination, HTTPS uniquement. |
| `placement_code` | `text` | oui |  | Emplacement (code technique). |
| `country_id` | `uuid` | non |  | Pays. Référence `countries` (RESTRICT). |
| `locale` | `text` | non |  | Langue ciblée, facultative. |
| `starts_at` | `timestamptz` | oui |  | Début de diffusion (UTC). |
| `ends_at` | `timestamptz` | oui |  | Fin de diffusion (UTC), postérieure au début. |
| `status` | `advertisement_status` | oui | `'draft'` | Statut de la publicité. |
| `created_by` | `uuid` | non |  | Administrateur créateur ; conservé nul si son compte disparaît. Référence `profiles` (SET NULL). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `sponsored_restaurants`

Visibilité renforcée temporaire d'un restaurant ; deux périodes actives ne se chevauchent pas.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `restaurant_id` | `uuid` | oui |  | Restaurant concerné. Référence `restaurants` (RESTRICT). |
| `payment_id` | `uuid` | non |  | Paiement qui finance la sponsorisation ; une sponsorisation active a un paiement ou a été offerte. Référence `payments` (RESTRICT). |
| `offered_by` | `uuid` | non |  | Administrateur qui a offert la mise en avant (phase 22). Référence `profiles` (SET NULL). |
| `offered_at` | `timestamptz` | non |  | Date de l'offre ; nulle pour une mise en avant payée. |
| `starts_at` | `timestamptz` | oui |  | Début de la période (UTC). |
| `ends_at` | `timestamptz` | oui |  | Fin de la période (UTC), postérieure au début. |
| `priority` | `smallint` | oui | `0` | Priorité de 0 à 100 : départage deux mises en avant éligibles au même endroit (aucun écran ne la modifie encore). |
| `status` | `sponsorship_status` | oui | `'pending'` | Statut de la sponsorisation. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |

#### `notifications`

Notifications adressées à un utilisateur (dans l'application ou par e-mail).

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `user_id` | `uuid` | oui |  | Destinataire (profil). Référence `profiles` (CASCADE). |
| `restaurant_id` | `uuid` | non |  | Restaurant concerné, facultatif. Référence `restaurants` (CASCADE). |
| `type` | `notification_type` | oui |  | Type de notification (gabarit). |
| `channel` | `notification_channel` | oui | `'in_app'` | Canal : dans l'application ou e-mail. |
| `payload` | `jsonb` | oui | `'{}'` | Paramètres du gabarit de message, sans donnée personnelle. |
| `locale` | `text` | non |  | Langue du message. |
| `dedupe_key` | `text` | non |  | Clé unique contre l'envoi en double lorsqu'une tâche est rejouée. |
| `read_at` | `timestamptz` | non |  | Date de lecture ; nulle si non lue. |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `sent_at` | `timestamptz` | non |  | Date d'envoi du message (canal e-mail) ; nulle tant qu'il n'est pas parti. Prompt 19. |
| `delivery_attempts` | `smallint` | oui | `0` | Nombre de tentatives d'envoi (canal e-mail), de 0 à 20. Prompt 19. |
| `next_attempt_at` | `timestamptz` | non |  | Prochaine tentative d'envoi permise : bail pendant l'envoi, attente croissante après un échec (canal e-mail). Prompt 19. |
| `delivery_error` | `text` | non |  | CODE de la dernière erreur d'envoi (minuscules, chiffres, tiret bas), jamais un message libre ni une donnée personnelle. Prompt 19. |

Pour le canal « e-mail », la ligne EST la file d'envoi (docs/runbooks/cron.md). Les quatre colonnes d'envoi restent vides pour le canal « in_app » (contrainte `notifications_delivery_channel_check`) ; elles sont réservées au serveur (privilège de colonne et déclencheur `notifications_b_guard_update`).

#### `scheduled_job_runs`

Journal d'exécution des tâches planifiées (prompt 19) : début, fin, nombre de lignes, codes d'erreur. Écrit par le serveur seulement (fonctions `start_scheduled_job_run` et `finish_scheduled_job_run`) ; lu par la permission `audit:read`. Les lignes de plus de 90 jours sont purgées à l'ouverture d'une exécution.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `job_name` | `text` | oui |  | Nom de la tâche (`expire-subscriptions`) : minuscules, chiffres, tirets. |
| `request_id` | `text` | non |  | Identifiant de requête, pour rapprocher la ligne des journaux du serveur. |
| `status` | `text` | oui | `'running'` | `running` (en cours), `succeeded`, `partial` (des lignes à reprendre) ou `failed`. |
| `started_at` | `timestamptz` | oui | `now()` | Début de l'exécution (UTC). |
| `finished_at` | `timestamptz` | non |  | Fin de l'exécution ; nulle tant qu'elle est en cours. |
| `processed_count` | `integer` | oui | `0` | Lignes traitées (abonnements expirés, rappels créés, e-mails envoyés). |
| `error_count` | `integer` | oui | `0` | Erreurs rencontrées (lignes en échec, étapes en panne). |
| `details` | `jsonb` | oui | `'{}'` | Compteurs et codes d'erreur par étape, jamais de message libre ni de donnée personnelle (8 Ko au plus). |

#### `audit_logs`

Journal d'audit en ajout seul des opérations sensibles.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | oui | `gen_random_uuid()` | Identifiant, généré par la base. |
| `occurred_at` | `timestamptz` | oui | `now()` | Date de l'action (UTC). |
| `actor_id` | `uuid` | non |  | Auteur de l'action ; nul pour une action système. Sans clé étrangère : identifiant conservé. |
| `actor_role` | `app_role` | non |  | Rôle de l'auteur au moment de l'action. |
| `action` | `text` | oui |  | Action, au format « ressource.verbe » (par exemple restaurant.suspend). |
| `resource_type` | `text` | oui |  | Type de ressource concernée. |
| `resource_id` | `uuid` | non |  | Identifiant de la ressource concernée. |
| `outcome` | `audit_outcome` | oui | `'success'` | Résultat : réussite, refus ou erreur. |
| `request_id` | `text` | non |  | Identifiant de requête, pour le rapprochement avec les journaux techniques. |
| `ip_hash` | `text` | non |  | Adresse IP condensée par HMAC-SHA256 (64 caractères hexadécimaux). |
| `before_state` | `jsonb` | non |  | État de la ressource avant l'action (sans donnée personnelle). |
| `after_state` | `jsonb` | non |  | État de la ressource après l'action (sans donnée personnelle). |

#### `platform_settings`

Paramètres généraux modifiables par l'administration. Clés lues par l'application, aux valeurs contrôlées par la base (phase 22) : `sponsored.radius_km` (5 par défaut), `photos.max_per_restaurant` (8), `reminders.days_before` (7, 3, 1), `languages.disabled` (aucune). Aucune ligne n'est nécessaire : sans elle, la valeur par défaut s'applique.

| Colonne | Type | Obligatoire | Défaut | Description |
| --- | --- | --- | --- | --- |
| `key` | `text` | oui |  | Clé du paramètre (minuscules, chiffres, points et tirets bas), clé primaire. |
| `value` | `jsonb` | oui |  | Valeur JSON (16 Ko au plus). |
| `description` | `text` | non |  | Rôle du paramètre. |
| `is_sensitive` | `boolean` | oui | `false` | Vrai pour un paramètre de sécurité ou de paiement (permission réservée). |
| `updated_by` | `uuid` | non |  | Dernier auteur de la modification ; conservé nul si son compte disparaît. Référence `profiles` (SET NULL). |
| `created_at` | `timestamptz` | oui | `now()` | Date de création (UTC). |
| `updated_at` | `timestamptz` | oui | `now()` | Date de dernière modification (UTC), tenue par déclencheur. |
