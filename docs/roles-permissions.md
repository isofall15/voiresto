# Rôles et permissions

- **Statut :** proposition de la phase 1, **réalisée en phase 8** (politiques RLS, privilèges de colonnes, vues publiques, stockage). Les écarts entre la matrice ci-dessous et le réalisé sont listés en section 8.
- **Date :** 19 novembre 2026.
- **Sources :** cahier des charges, parties 3.1, 10.1 et 10.3 ; CLAUDE.md, section 5.
- **Documents liés :** [architecture.md](architecture.md) (ADR-008, ADR-009), [database.md](database.md), [security.md](security.md).

Ce document définit les quatre rôles de Nearesto, le modèle de permissions et la matrice des droits par ressource et par opération. Il ne contient aucun code applicatif.

## 1. Les quatre rôles

| Rôle | Identité | Comment on l'obtient | Périmètre en une phrase |
| --- | --- | --- | --- |
| Visiteur | Aucune (rôle PostgreSQL `anon`) | Par défaut, sans compte | Consulte les informations publiques des restaurants éligibles |
| Restaurateur | Compte authentifié (rôle `authenticated`) | À l'inscription, automatiquement | Gère uniquement ses propres restaurants, menus, abonnements et paiements |
| Administrateur | Compte authentifié | Attribué par un superadministrateur | Exerce uniquement les permissions explicitement accordées |
| Superadministrateur | Compte authentifié | Attribué par un autre superadministrateur ou par la procédure d'amorçage | Dispose de toutes les permissions et gère les rôles et les droits |

Précisions :

- **Le visiteur n'est pas un rôle stocké.** C'est l'absence d'identité. Le rôle PostgreSQL `anon` ne reçoit que le droit de lire un petit nombre de vues et d'exécuter des fonctions publiques explicitement désignées ([architecture.md](architecture.md), ADR-009).
- **Tout compte créé par l'inscription est restaurateur.** Le cahier ne prévoit pas d'autre inscription publique : le rôle `owner` est attribué par un déclencheur de base de données, jamais à partir de données envoyées par le navigateur.
- **Un administrateur nouvellement créé ne dispose d'aucune permission.** Chaque permission est accordée explicitement, une par une (cahier, partie 3.1 : « utilisateurs disposant explicitement des permissions nécessaires »).
- **Le superadministrateur dispose implicitement de toutes les permissions**, mais chacune de ses actions sensibles est journalisée comme celles des autres.
- **Acteurs système.** Les webhooks de paiement, les tâches planifiées et certaines opérations d'administration utilisent la clé `service_role`. Ce ne sont pas des rôles d'utilisateurs : leur autorisation repose sur une preuve technique préalable (signature du webhook, secret de la tâche planifiée, permission de l'administrateur à l'origine de l'opération), comme l'impose CLAUDE.md, section 5.
- **Cumul de rôles.** Le schéma permet de cumuler plusieurs rôles. La proposition est de séparer strictement les comptes d'administration et les comptes de restaurateurs (question ouverte 2 de [architecture.md](architecture.md)).

## 2. Principes

1. **Les autorisations vivent dans la base de données**, pas dans le jeton de session : une révocation prend effet à la requête suivante ([architecture.md](architecture.md), ADR-008).
2. **Le rôle n'est jamais lu dans `user_metadata`**, qui est modifiable par l'utilisateur lui-même. Le rôle ne vient que des tables `user_roles` et `user_permissions`.
3. **Propriété vérifiée en base.** Un restaurateur n'accède à une ressource que si la relation de propriété enregistrée (`restaurants.owner_id` et ses dépendances) le désigne, à partir de l'identité authentifiée.
4. **Moindre privilège.** Aucune permission par défaut ; les permissions réservées (section 4) ne sont jamais attribuables à un administrateur.
5. **Double contrôle.** Chaque règle est appliquée deux fois : dans la couche applicative (garde de l'action serveur, de la route ou de la page) et dans la base (RLS). Le proxy (ou middleware) n'est qu'un complément.
6. **Authentification forte pour l'administration.** Décidé en phase 20 (question ouverte 3) : un second facteur (application d'authentification) est exigé des administrateurs et superadministrateurs, par l'application **et** par la base (niveau d'assurance deux) ; voir [security.md](security.md), section 29.
7. **Traçabilité.** Toute attribution ou révocation de rôle ou de permission, et toute opération d'administration, est écrite dans `audit_logs` ([security.md](security.md)).

## 3. Modèle de décision

```mermaid
flowchart TD
  Q["Requête reçue"] --> I{"Identité vérifiée côté serveur ?"}
  I -- Non --> V["Visiteur : ressources publiques uniquement"]
  I -- Oui --> RL{"Rôle de l'utilisateur"}
  RL -- Restaurateur --> O{"La ressource lui appartient-elle ?"}
  O -- Oui --> OK1["Autorisé, dans la limite des champs modifiables"]
  O -- Non --> NO1["Refusé"]
  RL -- Administrateur --> P{"Permission explicite accordée ?"}
  P -- Oui --> OK2["Autorisé et journalisé"]
  P -- Non --> NO2["Refusé"]
  RL -- Superadministrateur --> OK3["Autorisé et journalisé"]
```

Les fonctions d'aide à l'autorisation (par exemple « cet utilisateur possède-t-il ce restaurant ? » ou « cet utilisateur détient-il cette permission ? ») résident dans un schéma non exposé de la base et sont appelées par les politiques RLS. Leur conception détaillée relève de la phase 3.

## 4. Catalogue des permissions

Format d'un code : `ressource:opération`. Les permissions marquées « réservée » ne peuvent être attribuées qu'au superadministrateur.

| Code | Description | Attribuable à un administrateur |
| --- | --- | --- |
| `users:read` | Consulter les comptes et leurs profils | Oui |
| `users:suspend` | Suspendre ou réactiver un compte | Oui |
| `users:delete` | Supprimer ou anonymiser un compte | Non (réservée) |
| `roles:manage` | Attribuer ou retirer un rôle | Non (réservée) |
| `permissions:grant` | Accorder ou retirer des permissions | Non (réservée) |
| `restaurants:read_all` | Consulter tous les restaurants, quel que soit leur statut | Oui |
| `restaurants:moderate` | Corriger ou masquer des informations et des photos | Oui |
| `restaurants:activate` | Activer ou réactiver un restaurant | Oui |
| `restaurants:suspend` | Suspendre un restaurant | Oui |
| `restaurants:deactivate` | Désactiver un restaurant | Oui |
| `restaurants:delete` | Supprimer un restaurant (suppression logique) | Oui |
| `menus:read_all` | Consulter tous les menus, quel que soit leur état | Oui |
| `menus:moderate` | Modifier, désactiver ou supprimer des menus | Oui |
| `geography:manage` | Gérer pays, subdivisions, niveaux et suggestions de localités | Oui |
| `subscriptions:read_all` | Consulter tous les abonnements | Oui |
| `subscriptions:manage` | Prolonger, suspendre ou annuler un abonnement manuellement | Oui |
| `payments:read_all` | Consulter tous les paiements et transactions | Oui |
| `payments:refund` | Déclencher un remboursement | Non (réservée) |
| `pricing:manage` | Créer et valider des versions de tarifs | Non (réservée) |
| `ads:manage` | Gérer les publicités et les restaurants sponsorisés | Oui |
| `settings:manage` | Gérer les langues et les paramètres généraux non sensibles | Oui |
| `settings:manage_sensitive` | Gérer les paramètres de sécurité et de paiement | Non (réservée) |
| `stats:read` | Consulter les statistiques globales | Oui |
| `exports:create` | Exporter des listes au format CSV (en plus du droit de lire la liste) — phase 21 | Oui |
| `audit:read` | Consulter le journal d'audit | Oui |
| `webhooks:read` | Consulter les charges brutes des webhooks | Non (réservée) |

Ce catalogue est une base de travail. Il sera figé en phase 3 en même temps que le schéma, puis alimenté par migration (table `permissions`).

## 5. Matrice par ressource et par opération

### Légende

- **Non** : refusé.
- **Publiques** : uniquement les informations publiques des restaurants éligibles (statut actif et abonnement valide).
- **Siennes** : uniquement les données qui lui appartiennent, vérifiées en base.
- **Perm.** : nécessite la permission indiquée ; sans elle, l'accès est refusé.
- **Oui** : autorisé.
- **Système** : réservé aux déclencheurs, fonctions SQL et acteurs système ; aucun utilisateur n'écrit directement.

### 5.1. Comptes, rôles et droits

| Ressource | Opération | Visiteur | Restaurateur | Administrateur | Superadministrateur |
| --- | --- | --- | --- | --- | --- |
| `profiles` | Lire | Non | Son profil | Perm. `users:read` | Oui |
| `profiles` | Créer | Non | Système (déclencheur à l'inscription) | Non | Système |
| `profiles` | Modifier | Non | Son nom, son téléphone, sa langue | Non | Oui (correction journalisée) |
| `profiles` | Suspendre un compte | Non | Non | Perm. `users:suspend` | Oui |
| `profiles` | Supprimer ou anonymiser | Non | Demander la suppression de son compte | Non | Perm. `users:delete` (implicite) |
| `user_roles` | Lire | Non | Ses rôles | Perm. `users:read` | Oui |
| `user_roles` | Créer, modifier, supprimer | Non | Non | Non | Oui (`roles:manage`) |
| `permissions` | Lire | Non | Non | Les siennes | Oui |
| `permissions` | Écrire | Non | Non | Non | Migration uniquement |
| `user_permissions` | Lire | Non | Non | Les siennes | Oui |
| `user_permissions` | Créer, modifier, supprimer | Non | Non | Non | Oui (`permissions:grant`) |

### 5.2. Restaurants, photos et menus

| Ressource | Opération | Visiteur | Restaurateur | Administrateur | Superadministrateur |
| --- | --- | --- | --- | --- | --- |
| `restaurants` | Lire | Publiques | Siens, tous statuts | Perm. `restaurants:read_all` | Oui |
| `restaurants` | Créer | Non | Oui, propriétaire forcé à lui-même | Non | Non |
| `restaurants` | Modifier les informations | Non | Siens, hors champs réservés | Perm. `restaurants:moderate` | Oui |
| `restaurants` | Champs réservés (propriétaire, statut, fin de visibilité) | Non | Non (le serveur les gère) | Perm. selon l'opération | Oui |
| `restaurants` | Passer à « actif » | Non | Uniquement si l'abonnement est valide et le restaurant non suspendu | Perm. `restaurants:activate` | Oui |
| `restaurants` | Passer à « inactif » | Non | Siens (retrait volontaire) | Perm. `restaurants:deactivate` | Oui |
| `restaurants` | Suspendre | Non | Non | Perm. `restaurants:suspend` | Oui |
| `restaurants` | Supprimer (logique) | Non | Siens | Perm. `restaurants:delete` | Oui |
| `restaurant_photos` | Lire | Publiques | Siennes | Perm. `restaurants:read_all` | Oui |
| `restaurant_photos` | Créer | Non | Non : la photo est enregistrée par le serveur (fonction réservée à la clé de service) après relecture du fichier | Non | Non |
| `restaurant_photos` | Modifier (ordre, photo principale, texte alternatif) | Non | Siennes | Perm. `restaurants:moderate` | Oui |
| `restaurant_photos` | Supprimer | Non | Siennes | Perm. `restaurants:moderate` | Oui |
| `menu_categories` | Lire | Publiques | Siennes | Perm. `menus:read_all` | Oui |
| `menu_categories` | Modifier (horaires, activation) | Non | Siennes | Perm. `menus:moderate` | Oui |
| `restaurant_menus` | Lire | Publiques, menus actifs seulement | Siens | Perm. `menus:read_all` | Oui |
| `restaurant_menus` | Créer | Non | Siens, dans la limite de quinze par catégorie | Non | Non |
| `restaurant_menus` | Modifier | Non | Siens, sauf le chemin de la photo et de sa miniature (posés par le serveur après relecture du fichier) | Perm. `menus:moderate` | Oui |
| `restaurant_menus` | Supprimer | Non | Siens | Perm. `menus:moderate` | Oui |

### 5.3. Géographie et référentiels

| Ressource | Opération | Visiteur | Restaurateur | Administrateur | Superadministrateur |
| --- | --- | --- | --- | --- | --- |
| `countries`, `currencies`, `languages` | Lire | Oui | Oui | Oui | Oui |
| `countries`, `currencies`, `languages` | Créer, modifier | Non | Non | Perm. `geography:manage` (langues : `settings:manage`) | Oui |
| `administrative_units` et niveaux par pays | Lire | Oui | Oui | Oui | Oui |
| `administrative_units` et niveaux par pays | Créer, modifier | Non | Non | Perm. `geography:manage` | Oui |
| Suggestions de localités | Créer | Non | Oui, en attente de validation | Perm. `geography:manage` | Oui |
| Suggestions de localités | Valider ou refuser | Non | Non | Perm. `geography:manage` | Oui |

Les référentiels géographiques ne contiennent aucune donnée personnelle : leur lecture publique est volontaire et nécessaire aux formulaires de recherche.

### 5.4. Abonnements, paiements et tarifs

| Ressource | Opération | Visiteur | Restaurateur | Administrateur | Superadministrateur |
| --- | --- | --- | --- | --- | --- |
| `subscriptions` | Lire | Non | Ceux de ses restaurants | Perm. `subscriptions:read_all` | Oui |
| `subscriptions` | Créer | Non | Système (déclencheur à la création du restaurant) | Non | Système |
| `subscriptions` | Modifier (confirmation de paiement, expiration) | Non | Non | Non | Système |
| `subscriptions` | Prolonger, suspendre, annuler manuellement | Non | Non | Perm. `subscriptions:manage` | Oui |
| `subscriptions` | Supprimer | Non | Non | Non | Non |
| `payments` | Lire | Non | Siens | Perm. `payments:read_all` | Oui |
| `payments` | Créer (initier un paiement) | Non | Oui, par une fonction serveur qui calcule le montant | Non | Non |
| `payments` | Modifier le statut | Non | Non | Non | Système (webhook, rapprochement) |
| `payments` | Rembourser | Non | Non | Non (réservée) | Perm. `payments:refund` (implicite) |
| `payment_transactions` | Lire | Non | Celles de ses paiements | Perm. `payments:read_all` | Oui |
| `payment_transactions` | Écrire | Non | Non | Non | Système, en ajout seul |
| `payment_webhook_events` | Lire | Non | Non | Non | Perm. `webhooks:read` (implicite) |
| `plans` et `plan_prices` | Lire | Prix validés | Prix validés | Oui | Oui |
| `plans` et `plan_prices` | Créer, valider | Non | Non | Non (réservée) | Perm. `pricing:manage` (implicite) |
| `plans` et `plan_prices` | Supprimer | Non | Non | Non | Non (versions conservées) |

### 5.5. Publicité, notifications, journal et paramètres

| Ressource | Opération | Visiteur | Restaurateur | Administrateur | Superadministrateur |
| --- | --- | --- | --- | --- | --- |
| `advertisements` | Lire | Publiques actives | Publiques actives | Perm. `ads:manage` | Oui |
| `advertisements` | Créer, modifier, supprimer | Non | Non | Perm. `ads:manage` | Oui |
| `sponsored_restaurants` | Lire | Non | Les siennes | Perm. `ads:manage` | Oui |
| `sponsored_restaurants` | Créer | Non | Via un paiement confirmé (système) | Perm. `ads:manage` | Oui |
| `notifications` | Lire | Non | Les siennes | Non | Non |
| `notifications` | Marquer comme lue | Non | Les siennes | Non | Non |
| `notifications` | Créer | Non | Non | Non | Système |
| `audit_logs` | Lire | Non | Non | Perm. `audit:read` | Oui |
| `audit_logs` | Écrire | Non | Non | Non | Système, en ajout seul |
| `audit_logs` | Modifier, supprimer | Non | Non | Non | Non (aucun rôle) |
| `platform_settings` | Lire | Non | Non | Perm. `settings:manage` | Oui |
| `platform_settings` | Modifier (non sensibles) | Non | Non | Perm. `settings:manage` | Oui |
| `platform_settings` | Modifier (sécurité, paiement) | Non | Non | Non (réservée) | Perm. `settings:manage_sensitive` (implicite) |
| Statistiques globales | Lire | Non | Non | Perm. `stats:read` | Oui |
| Listes (restaurants, abonnements, paiements) | Exporter en CSV | Non | Non | Perm. `exports:create` et lecture de la liste | Oui |
| `scheduled_job_runs` | Lire | Non | Non | Perm. `audit:read` | Oui |

### 5.6. Stockage de fichiers

| Seau | Opération | Visiteur | Restaurateur | Administrateur | Superadministrateur |
| --- | --- | --- | --- | --- | --- |
| `restaurant-photos`, `menu-photos` | Lire | Images **enregistrées** des restaurants éligibles | Siennes | Perm. `restaurants:read_all` ou `menus:read_all` | Oui |
| `restaurant-photos`, `menu-photos` | Téléverser | Non | Dans le dossier de son propre restaurant, avec contrôle du type et de la taille | Non | Non |
| `restaurant-photos`, `menu-photos` | Supprimer | Non | Siennes | Perm. `restaurants:moderate` ou `menus:moderate` | Oui |

Le serveur génère les noms de fichiers (identifiants aléatoires) ; le nom d'un fichier n'est jamais fourni par l'utilisateur. Un autre compte lit comme un visiteur. Un restaurant ne dépasse pas 60 fichiers dans `restaurant-photos` ni 240 dans `menu-photos`.

## 6. Cycle de vie des rôles

1. **Inscription.** Création du compte dans Supabase Auth, puis création automatique du profil et attribution du rôle restaurateur par un déclencheur. Les métadonnées envoyées à l'inscription sont validées et limitées aux champs prévus ; elles ne peuvent jamais contenir de rôle.
2. **Création d'un administrateur.** Réalisée uniquement par un superadministrateur, par une opération serveur qui vérifie sa permission. Le nouveau compte n'a aucune permission ; il doit activer son second facteur s'il est exigé.
3. **Octroi ou retrait de permissions.** Réservé au superadministrateur, journalisé, notifié aux autres superadministrateurs.
4. **Amorçage du premier superadministrateur.** Procédure manuelle documentée dans un guide d'exploitation (phase 3), exécutée une seule fois en dehors de l'interface, par un opérateur autorisé.
5. **Continuité.** Il doit toujours rester au moins un superadministrateur ; la base empêche la suppression ou la rétrogradation du dernier. Il est recommandé d'en maintenir au moins deux.
6. **Suspension d'un compte.** Le compte est bloqué dans Supabase Auth et marqué dans son profil ; ses restaurants restent en base mais deviennent invisibles tant que la suspension dure (règle confirmée le 03/12/2026, réalisée en phase 21).
7. **Suppression d'un compte.** Anonymisation du profil et suppression logique des restaurants rattachés, avec conservation des données financières nécessaires à la traçabilité ; la durée de conservation est une question ouverte (question 24 de [architecture.md](architecture.md)).

## 7. Tests exigés

Chaque ligne de la matrice de la section 5 devient au moins un test pgTAP (accès autorisé et accès interdit, avec des comptes de rôles différents) et, pour les actions serveur, un test d'intégration vérifiant le refus en l'absence d'identité, avec une identité sans droit et avec une identité d'un autre restaurateur. Ces tests sont référencés dans [non-regression-matrix.md](non-regression-matrix.md).


## 8. Réalisation (phase 8) et écarts avec la matrice

Les politiques sont décrites et testées dans [security.md](security.md), section 5.1. Quand cette section 8 diffère de la matrice de la section 5, **c'est cette section 8 qui prévaut** (le prompt 08 précise la matrice de la phase 1).

| Sujet | Matrice de la phase 1 | Réalisé | Raison |
| --- | --- | --- | --- |
| Statut d'un restaurant par le restaurateur | Retrait volontaire, réactivation, suppression logique | Jamais ; un administrateur avec la permission de la transition, et depuis la phase 21 par la seule fonction `admin_set_restaurant_status` (motif et journal) ; seul l'archivage reste une écriture directe | Prompt 08 : le restaurateur ne modifie jamais le statut. Fonctions serveur dédiées à prévoir pour le retrait volontaire |
| Restaurant suspendu ou archivé | Non précisé | Lecture seule pour le propriétaire (fiche, photos, menus, fichiers) | La modération ne doit pas se contourner |
| Compte suspendu | À confirmer | Plus aucun rôle ni aucune permission, immédiatement | Une suspension ne doit pas attendre l'expiration du jeton |
| Permission individuelle | Accordée à un administrateur | Compte uniquement si l'utilisateur est administrateur | Une permission oubliée sur un compte sans rôle d'administrateur est sans effet |
| `user_roles` : modifier | Créer, modifier, supprimer | Créer et supprimer seulement ; jamais `visitor` | Un changement de rôle = retirer puis attribuer (deux opérations tracées) |
| `profiles` : correction par le superadministrateur | Oui | Serveur (clé de service) | Écriture sensible, journalisée par l'action serveur |
| `profiles` : suspendre | `users:suspend` | `users:suspend`, jamais soi-même, et seul un superadministrateur suspend un superadministrateur | Éviter le verrouillage de l'administration |
| `subscriptions` : gestion manuelle | `subscriptions:manage` | Depuis la phase 21, aucune écriture directe : la fonction `admin_manage_subscription` (prolonger, suspendre, rétablir, annuler ; motif et journal) ; le reste est réservé au serveur | Montants et références viennent des paiements ; aucun chemin n'évite le motif |
| `sponsored_restaurants`, `refunds` : création | Administrateur autorisé | Serveur (paiement) ; depuis la phase 22, une mise en avant peut aussi être offerte par `ads:manage` avec motif (`admin_grant_sponsorship`) | Elles découlent d'un paiement confirmé ; l'offre est une décision du propriétaire (04/12/2026) |
| `country_payment_methods` : écrire | `geography:manage` | `pricing:manage` (réservée), depuis la phase 22 | Un moyen de paiement est un réglage d'argent |
| `plans` et `plan_prices` | Prix validés lisibles | Table `pricing_plans` : versions actives lisibles, `pricing:manage` (réservée) crée et active, aucune suppression | Voir [database.md](database.md), section 0.2 |
| `payment_webhook_events` | Lecture `webhooks:read` | Table `webhook_events`, lecture `webhooks:read` (réservée) | Même règle, nom réalisé |
| Notifications : administrateur | Non | Non : un administrateur ne lit pas les notifications d'autrui | Données personnelles |
| Lecture liée à l'écriture | Non précisé | `restaurants:moderate`, `menus:moderate`, `subscriptions:manage` et `users:suspend` ouvrent aussi la lecture des lignes concernées | PostgreSQL exige de voir une ligne pour la modifier par `WHERE` |
| `platform_settings` | Perm. `settings:manage`, sensibles réservés | Idem : lecture, création, modification et suppression ; un paramètre sensible exige `settings:manage_sensitive` | Conforme |
| Stockage : lecture | Images enregistrées des restaurants éligibles | Seaux privés, politique de lecture publique des fichiers enregistrés des restaurants éligibles | Un restaurant échu ou suspendu perd ses images publiques |
| Second facteur | Recommandé | Exigé pour tout droit d'administration (phase 20) ; dispense possible sur un poste local seulement | Question ouverte 3 |
| Entrée dans l'espace d'administration | Administrateur | `admin` **ou** `superadmin`, puis la permission précise de chaque page et de chaque action | Un superadministrateur ne porte pas forcément le rôle `admin` |
| Restaurants d'un compte suspendu | À confirmer | Masqués au public tant que le compte est suspendu, visibles de nouveau à la réactivation | Décision du propriétaire (03/12/2026) |
| Modération des nouveautés | Non précisé | Visibles tout de suite, vérifiées ensuite ; un rejet suspend la fiche, masque la description ou la photo, ou efface la localité saisie | Décision du propriétaire (03/12/2026) |
| Désactivation décidée par l'administration | Non précisé | Ni un paiement ni un renouvellement ne réactive le restaurant ; le restaurateur ne peut pas payer tant qu'elle dure | Une sanction ne doit pas s'acheter |
| Compte suspendu : service d'authentification | Bloqué dans Supabase Auth | Non « banni » : le profil est marqué inactif, la connexion est refusée et tout droit disparaît | Un compte banni se révélerait à qui connaît son adresse, même avec un mauvais mot de passe |
| Notification des autres superadministrateurs (section 6, point 3) | Oui | Pas encore : le journal garde la trace | Non demandé par le prompt 20 |
| Amorçage (section 6, point 4) | Guide d'exploitation | `scripts/create-superadmin.mjs` et [runbooks/admin-bootstrap.md](runbooks/admin-bootstrap.md) | Réalisé en phase 20 |
