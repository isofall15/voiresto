# Architecture de Nearesto

- **Statut :** proposition de la phase 1 (analyse et conception), à valider avant la phase 2.
- **Date :** 19 novembre 2026.
- **Documents liés :** [roles-permissions.md](roles-permissions.md), [database.md](database.md), [security.md](security.md), [geography-strategy.md](geography-strategy.md), [pricing-currency-policy.md](pricing-currency-policy.md), [rendering-strategy.md](rendering-strategy.md), [scalability.md](scalability.md), [non-regression-matrix.md](non-regression-matrix.md).

Ce document décrit la vue d'ensemble de la plateforme et consigne les décisions d'architecture sous forme d'ADR (contexte, décision, conséquences). Il ne contient aucun code applicatif. Les extraits SQL éventuels sont illustratifs et ne sont pas exécutés.

## 1. Principes directeurs

Ces principes découlent du cahier des charges et de CLAUDE.md. Toute décision ci-dessous doit pouvoir être rattachée à l'un d'eux.

1. **Sécurité par défaut.** Un accès est refusé tant qu'une règle ne l'autorise pas explicitement (RLS sans politique = refus). Le navigateur n'est jamais une source de vérité.
2. **Légèreté.** Le poids des pages, le nombre de requêtes et le nombre de dépendances sont des contraintes de conception, car les réseaux visés sont lents ou instables.
3. **Mobile d'abord et accessibilité.** L'interface doit rester utilisable par une personne qui ne sait ni lire ni écrire.
4. **Multi-pays dès l'origine.** Pays, subdivisions, devises, indicatifs, fuseaux horaires et moyens de paiement sont des données, jamais du code.
5. **Modularité.** Chaque fonctionnalité est autonome ; les prestataires externes (paiement, e-mail) sont remplaçables.
6. **Simplicité d'abord.** On commence par une architecture propre, capable d'évoluer, sans infrastructure complexe prématurée (voir [scalability.md](scalability.md)).
7. **Rien n'est supposé sur un prestataire externe.** Aucune API n'est décrite tant que sa documentation officielle n'a pas été vérifiée.

## 2. Vue d'ensemble

### 2.1. Composants et frontières de confiance

```mermaid
flowchart LR
  V["Visiteur"] --> CDN
  R["Restaurateur"] --> CDN
  A["Administrateur"] --> CDN
  subgraph Vercel["Vercel"]
    CDN["Réseau de diffusion et cache"]
    NX["Next.js<br/>Server Components, Server Actions,<br/>Route Handlers, proxy"]
    CR["Vercel Cron"]
  end
  subgraph Supabase["Supabase"]
    AU["Auth"]
    PG["PostgreSQL et PostGIS<br/>RLS, fonctions SQL"]
    ST["Storage"]
  end
  PSP["Prestataire de paiement"]
  SMTP["Service d'envoi d'e-mails"]
  CDN --> NX
  NX --> AU
  NX --> PG
  NX --> ST
  CR -->|"GET avec secret"| NX
  PSP -->|"webhook signé"| NX
  AU --> SMTP
```

Lecture du schéma :

- Le navigateur ne parle jamais directement à la base pour les opérations sensibles : tout passe par Next.js, qui authentifie, valide, autorise, puis interroge Supabase.
- La clé `service_role` n'existe que côté serveur Next.js, dans `src/lib/supabase/admin.ts`, et n'est utilisée que par les webhooks, les tâches planifiées et les opérations d'administration (CLAUDE.md, section 5).
- Les pages publiques sont servies par le cache du réseau de diffusion autant que possible (voir [rendering-strategy.md](rendering-strategy.md)).

### 2.2. Organisation du code

```mermaid
flowchart TB
  APP["src/app<br/>pages, layouts, route handlers<br/>assemblage uniquement"]
  FEAT["src/features/nom-de-la-fonctionnalité<br/>components, actions, queries,<br/>schemas, services, types, tests"]
  UI["src/components<br/>ui, brand, layout"]
  LIB["src/lib<br/>supabase, security, validation,<br/>env, payments, utils"]
  I18N["src/i18n et src/messages"]
  APP --> FEAT
  APP --> UI
  FEAT --> UI
  FEAT --> LIB
  UI --> I18N
  FEAT --> I18N
```

Règles de dépendance (obligatoires, CLAUDE.md, section 3) :

- `src/app` n'assemble que des fonctionnalités : aucune logique métier.
- Une fonctionnalité ne dépend que de `components`, `lib` et `i18n`. Aucune dépendance circulaire entre fonctionnalités ; si deux fonctionnalités doivent partager du code, celui-ci est remonté dans `lib` ou dans `components`.
- `lib` et `components` ne dépendent jamais de `features` ni de `app`.
- Le respect de ces règles sera contrôlé automatiquement dans l'intégration continue (outil à choisir en phase 2, après vérification de son existence, de sa maintenance et de son poids).

Chaîne de traitement d'une action serveur (détaillée dans [security.md](security.md)) : limitation de débit → authentification → validation Zod → autorisation → exécution → audit → réponse sans détail d'erreur.

Exemple de fonctionnalité autonome (phase 13) : `src/features/geography` regroupe les lectures publiques (`queries/`), les routes en lecture (`api/`, simplement ré-exportées par `src/app/api/geography/`), la validation serveur (`schemas/`, `services/`, `actions/`) et les composants `GeoSelect` et `GeoPointInput` que l'assistant de création d'un restaurant (prompt 14) assemblera. Les données géographiques sont importées hors de l'application, par `scripts/geo/` : l'application déployée ne lit que des données déjà chargées, sans aucune clé de service.

## 3. Flux principaux

### 3.1. Recherche de proximité

```mermaid
sequenceDiagram
  actor V as Visiteur
  participant B as Navigateur
  participant C as Cache du réseau
  participant N as Next.js
  participant DB as PostgreSQL et PostGIS
  V->>B: Autorise la géolocalisation
  B->>C: GET /api/search avec coordonnées arrondies
  alt Réponse en cache
    C-->>B: Dix résultats
  else Absence de cache
    C->>N: Transmet la requête
    N->>N: Valide les paramètres avec Zod
    N->>DB: Appelle search_nearby_restaurants
    DB-->>N: Dix lignes, champs publics uniquement
    N-->>C: Réponse avec Cache-Control
    C-->>B: Dix résultats
  end
```

### 3.2. Paiement d'un abonnement

```mermaid
sequenceDiagram
  autonumber
  actor R as Restaurateur
  participant N as Next.js
  participant DB as PostgreSQL
  participant P as Prestataire
  R->>N: Demande de paiement avec restaurant_id et moyen
  N->>N: Authentifie, valide, vérifie la propriété
  N->>DB: Calcule le montant depuis plan_prices et crée un paiement en attente
  N->>P: Crée la session de paiement avec le montant calculé par le serveur
  P-->>N: Référence prestataire et adresse de paiement
  N-->>R: Redirection vers le prestataire
  R->>P: Effectue le paiement
  P->>N: Webhook signé
  N->>N: Vérifie signature, horodatage et rejeu
  N->>DB: Appelle la fonction confirm_payment, idempotente
  DB->>DB: Vérifie montant et devise, écrit la transaction, prolonge l'abonnement, journalise
  N-->>P: Réponse 200
  R->>N: Consulte l'état du paiement
```

Points essentiels : le montant est calculé par le serveur (jamais lu depuis le navigateur) ; seule la notification serveur authentifiée active l'abonnement ; le retour du navigateur depuis la page du prestataire n'a aucune valeur de confirmation.

### 3.3. Expiration automatique des abonnements

```mermaid
flowchart TD
  T["Déclenchement par Vercel Cron"] --> G{"Secret valide ?"}
  G -- Non --> X["Réponse 401 et journal"]
  G -- Oui --> S["Sélection par lots des abonnements échus"]
  S --> U["Abonnement expiré, restaurant inactif"]
  U --> N["Création des notifications avec clé d'idempotence"]
  N --> RV["Invalidation du cache des pages concernées"]
  RV --> E["Journal d'audit et trace d'exécution"]
```

La visibilité publique ne dépend pas uniquement de cette tâche : la date de fin de visibilité est aussi contrôlée à chaque requête publique (voir ADR-003 et [database.md](database.md)). Un retard ou un échec de la tâche planifiée ne peut donc pas rendre visible un restaurant expiré.

## 4. Environnements

| Environnement | Code | Base de données | Secrets |
| --- | --- | --- | --- |
| Local | Poste du développeur | Supabase local (CLI, conteneurs) | Fichier `.env.local`, jamais versionné |
| Préproduction et prévisualisation | Branches et pull requests, déploiements de prévisualisation Vercel | Projet Supabase distinct de la production | Variables Vercel (portée « Preview ») |
| Production | Branche principale | Projet Supabase de production | Variables Vercel (portée « Production ») |

Règles : trois jeux de variables distincts ; aucune donnée de production dans les environnements de test ; migrations appliquées de la même manière partout (`supabase/migrations`) ; seul `.env.example` (noms uniquement) est versionné. Les tests pgTAP (`supabase test db`) exigent un Supabase local, donc un moteur de conteneurs : sa disponibilité a été vérifiée en phase 5 : Docker Desktop est installé et la pile locale fonctionne (voir [runbooks/environments.md](runbooks/environments.md)). Chaque environnement porte une variable `APP_ENV` (`local`, `staging`, `production`) et un garde-fou refuse les mélanges entre eux.

## 5. Décisions d'architecture (ADR)

Statut de toutes les décisions ci-dessous : **proposée**, en attente de validation.

### ADR-001 — Next.js avec App Router, Server Components par défaut

**Contexte.** Le cahier impose Next.js (App Router), React et TypeScript (partie 9.1) pour le routage multilingue, le référencement, les performances et le rendu hybride. Au 19 novembre 2026, la version publiée de `next` est la 16.4.6 (vérifiée avec `npm view`). Depuis Next.js 16, la convention `middleware` a été renommée `proxy` (fichier `proxy.ts`) ; le renommage est confirmé par la documentation officielle et plusieurs guides de migration, mais le détail du comportement (environnement d'exécution notamment) sera vérifié dans la documentation de la version réellement installée.

**Décision.**

- App Router, React, TypeScript strict, Tailwind CSS.
- Server Components par défaut. `"use client"` uniquement pour l'interactivité réelle, au niveau de la plus petite feuille possible.
- Mutations par Server Actions encapsulées dans une fonction commune (`safe-action`) qui impose authentification, validation, autorisation, limitation de débit et audit.
- Route Handlers (`src/app/api`) uniquement pour les webhooks, les tâches planifiées et les API publiques en lecture.
- Le fichier `proxy.ts` (ou `middleware.ts` selon la version installée) sert au routage de la langue, au rafraîchissement de la session, à l’application de la politique d’expiration des sessions et à la redirection des visiteurs sans session vers la connexion (phase 11, [security.md](security.md) sections 6.2 et 8). Il ne constitue jamais l'unique protection d'une route.
- La version exacte de Next.js, de React et de Node.js (version LTS compatible avec Vercel) est arrêtée en phase 2, avec contrôle des dépendances croisées (`npm view`, dépendances homologues).
- La fonctionnalité « Cache Components » de Next.js 16 reste désactivée tant que la convention `export const dynamic = 'force-dynamic'` de CLAUDE.md est en vigueur. Vérifié en phase 2 sur Next.js 16.4.6 : avec cette fonctionnalité activée, le build échoue dès qu'une route déclare `dynamic` ou `dynamicParams` (« Route segment config "dynamic" is not compatible with `nextConfig.cacheComponents` »). Le modèle de `create-next-app` l'active par défaut ; elle n'a donc pas été reprise.

**Conséquences.**

- Les pages se limitent à assembler des fonctionnalités ; la logique métier vit dans `src/features`.
- Le rendu par page est défini dans [rendering-strategy.md](rendering-strategy.md).
- Le choix de la version est une dette à purger : une mise à jour majeure de Next.js passe par une phase dédiée avec exécution complète de la suite de tests.

**Réalisation (phase 17) :** accueil statique avec îlots clients (restaurants proches), fiche et menus d'un restaurant en **ISR** (`revalidate = 600`, `expireTime` de six heures, invalidation à la demande par l'étiquette `restaurant:<identifiant d'URL>`), recherche statique. Le gabarit de langue ne ferme plus ses paramètres (un seul segment qui les ferme ferme toute la route) : la langue est validée par `requireLocale`, chaque page statique ferme elle-même ses paramètres, et une réécriture de `next.config.ts` refuse les premiers segments inconnus avant toute génération. Détails et vérifications : [rendering-strategy.md](rendering-strategy.md), sections 2.1 bis et 3.

### ADR-002 — Supabase (PostgreSQL, Auth, Storage) avec PostGIS

**Contexte.** Le cahier retient Supabase (partie 9.3) : base relationnelle, authentification, stockage d'images, RLS et PostGIS. Le service doit rester remplaçable dans la mesure du possible, et l'environnement de test doit être strictement séparé de la production.

**Décision.**

- Un projet Supabase par environnement (local, préproduction, production).
- PostgreSQL est la source de vérité. Toute règle d'intégrité (unicité, bornes, quota de menus, cohérence géographique) est exprimée en base par des contraintes, des déclencheurs ou des fonctions, en plus de la validation Zod.
- Extensions prévues : `postgis` (recherche de proximité), `pg_trgm` et `unaccent` (recherche par nom insensible aux accents), pgTAP pour les tests. Aucune extension de planification (`pg_cron`) : voir ADR-005.
- Toutes les tables du schéma exposé ont la RLS activée dès leur création. Les fonctions d'aide à l'autorisation vivent dans un schéma non exposé (`private`).
- Supabase Auth gère identités, sessions et code de vérification à six chiffres (réglage `otp_length`, six par défaut ; durée de validité `otp_expiry` fixée à 600 secondes en phase 5, voir [runbooks/email.md](runbooks/email.md)).
- Supabase Storage stocke les images dans deux seaux (`restaurant-photos`, `menu-photos`) protégés par des politiques RLS sur `storage.objects`.
- Les migrations sont versionnées et horodatées dans `supabase/migrations`.

**Conséquences.**

- Dépendance forte à Supabase pour l'authentification et le stockage ; la base elle-même reste du PostgreSQL standard, donc portable.
- Le service d'e-mail intégré de Supabase est limité à quelques messages par heure pour tout le projet : un service SMTP dédié est indispensable avant toute mise en ligne (question ouverte 22).
- Certains réglages de session (durée maximale, inactivité) dépendent du plan Supabase (voir [security.md](security.md)) : en phase 11, la politique d’inactivité et de durée absolue est appliquée par l’application (cookie d’activité signé), indépendante du plan, et les cookies de session sont `httpOnly` (section 8).

### ADR-003 — Recherche de proximité effectuée dans la base de données

**Contexte.** Le cahier impose le calcul de distance dans PostgreSQL/PostGIS, avec index géographique, tri par distance croissante et dix résultats au maximum pour la première recherche (parties 5.2, 5.5 et 11.2). Un calcul dans le navigateur ou dans le serveur applicatif obligerait à transférer tous les restaurants.

**Décision.**

- Colonne `location` de type `geography(Point, 4326)` sur `restaurants`, avec un index GiST partiel limité aux restaurants au statut `active`.
- Une fonction SQL `search_nearby_restaurants` est la seule porte d'accès à la recherche de proximité. Elle reçoit latitude, longitude, taille de page et décalage ; elle borne elle-même la taille de page (dix au plus), le décalage (plafond à définir) et le rayon éventuel.
- Principe de la requête : tri par l'opérateur de distance `<->` (parcours par plus proches voisins sur l'index GiST) avec `LIMIT`, puis calcul de la distance exacte uniquement pour les lignes retournées.
- Éligibilité contrôlée à chaque requête : statut `active` et date de fin de visibilité `visible_until` postérieure à l'instant courant. Ce double contrôle rend la visibilité indépendante de la cadence de la tâche d'expiration.
- La fonction ne renvoie que les champs nécessaires à l'affichage (identifiant, slug, nom, photo principale, numéro WhatsApp, distance).
- Les coordonnées du visiteur ne sont jamais enregistrées ni journalisées.

Illustration (non exécutée) :

```sql
-- Les dix restaurants éligibles les plus proches du point demandé.
select r.id, r.slug, r.name
from restaurants r
where r.status = 'active' and r.visible_until > now()
order by r.location <-> st_point(:lng, :lat)::geography
limit 10;
```

**Conséquences.**

- Les performances dépendent de la qualité des index et des statistiques de la table : plan d'exécution vérifié par un test de performance (phase 12).
- Le tri par plus proches voisins ne se combine pas avec un tri secondaire arbitraire ; la pagination profonde est donc volontairement plafonnée (question ouverte 18).
- Pour améliorer le taux de réussite du cache et protéger la vie privée, les coordonnées envoyées par le navigateur sont arrondies à une grille d'environ cent mètres (question ouverte 17). La distance affichée est alors une valeur approchée, ce qui est acceptable pour un classement de proximité.
- Le type `geography` est préféré à `geometry` : les distances sont en mètres sur la sphère terrestre, sans projection à choisir par pays.

**Réalisation (phase 16, 23/11/2026).** Le prompt 16 fait foi ; écarts avec le texte ci-dessus :

- **Route** : `GET /api/search` (et non `/api/restaurants/nearby`), mince, dans `src/features/search/api`. Un seul point d'entrée pour la proximité, le nom et la zone ; paramètres validés par un schéma strict (un paramètre inconnu est refusé : aucune adresse « unique » pour contourner le cache).
- **Fonctions** : `search_nearby_restaurants` (proximité) et `search_restaurants` (nom, zone), exposées en **SECURITY INVOKER** au-dessus de deux vues du schéma `private` (mise à jour de l'ADR-009) ; sept colonnes ; éligibilité contrôlée à chaque requête sur le statut, la visibilité, l'abonnement actif **et la date d'expiration** (le champ `visible_until` n'existe pas : c'est `subscriptions.expires_at`).
- **Pagination par curseur** (distance, identifiant), non par décalage : la lecture reprend strictement après la dernière ligne vue, **égalités de distance comprises** (tri incrémental sur l'index de distance). Le curseur est signé (HMAC) et lié à la recherche et à la profondeur ; **profondeur maximale de cinquante résultats** (proposition de la question ouverte 18, appliquée).
- **Arrondi** des coordonnées à **trois décimales** (environ 110 m, question ouverte 17, acceptée par le prompt), par le navigateur puis par le serveur ; avant la requête et dans la clé de cache. **Cache** : `public, s-maxage=30, stale-while-revalidate=60` : une réponse peut garder un restaurant devenu inéligible 90 secondes au plus.
- **Nom et zone** : le nom est cherché sans accent ni majuscule (trigrammes sur le nom normalisé) ; **une zone ou une position sont exigées** (un nom seul est refusé : mesuré à plusieurs secondes sur un million de restaurants). Classement par distance si une position est connue, sinon par nom.
- **Mesures** : [scalability.md](scalability.md), section 14 (un million de restaurants synthétiques, plans, latences à froid et à chaud).
- **Localisation approximative** : en-têtes géographiques de Vercel, lus par le serveur seulement sur Vercel ; jamais de distance affichée ([security.md](security.md), section 25).

### ADR-004 — Paiements modulaires, confirmés uniquement par webhook

**Contexte.** Le cahier demande l'intégration de SaaSPay « sous réserve de vérifier la disponibilité effective de ses API, de sa documentation et de sa couverture géographique », une architecture modulaire, des webhooks authentifiés, la protection contre les doublons et l'historique complet des transactions (partie 6.4). Une recherche sur le web, effectuée le 19 novembre 2026, n'a trouvé aucune documentation développeur pour un service nommé SaaSPay. Aucune API n'est donc supposée dans ce document.

**Décision.**

- Définir, dans `src/lib/payments`, une interface de prestataire indépendante de tout fournisseur : créer une session de paiement, vérifier l'authenticité d'une notification, normaliser un événement, consulter l'état d'un paiement et, si le prestataire le permet, rembourser. Chaque implémentation vit dans `src/lib/payments/providers/<prestataire>`. La liste exacte des méthodes sera arrêtée à partir de la documentation officielle du premier prestataire retenu, jamais avant.
- Le prestataire est un identifiant de donnée (table de référence), pas un type figé : ajouter un prestataire ne modifie ni le schéma ni la logique d'abonnement.
- Seule une notification serveur dont la signature est vérifiée peut confirmer un paiement. Le montant et la devise de la notification sont comparés à ceux enregistrés côté serveur ; toute divergence bloque l'activation et déclenche une alerte.
- Idempotence à trois niveaux : clé d'idempotence unique par tentative de paiement, identifiant d'événement du prestataire unique (table `payment_webhook_events`), fonction SQL `confirm_payment` exécutée sous verrou de ligne et sans effet si le paiement est déjà confirmé.
- Journal des transactions en ajout seul (`payment_transactions`), sans modification ni suppression.
- Rapprochement périodique des paiements restés en attente (tâche planifiée), uniquement si l'API du prestataire le permet.
- Les données personnelles (numéro de mobile, par exemple) présentes dans les notifications sont minimisées avant stockage et exclues des journaux applicatifs.

**Conséquences.**

- La phase 9 est conditionnée à la fourniture de la documentation du prestataire (question ouverte 11).

**Réalisation (phase 18).** Livrée avec un prestataire **simulé** : la documentation de « SaaSPay » n'a pu être confirmée (seul « SasPay » est documenté, et en partie : [payments.md](payments.md), section 1). Interface `PaymentProvider`, registre, webhook, machines d'états, fonctions SQL `begin_subscription_payment` et `process_payment_webhook` (service_role seulement), page « Abonnements » et page de retour sont en place et testés. Écart avec le texte ci-dessus : la table des événements s'appelle `webhook_events` (phase 7) et le traitement est la fonction `process_payment_webhook` (pas `confirm_payment`). Reste : l'adaptateur du prestataire réel, après réponse à la question ouverte 11.
- Le mode de renouvellement par défaut est manuel : le restaurateur déclenche chaque paiement, car les moyens de paiement mobile n'offrent pas systématiquement le prélèvement récurrent (hypothèse à confirmer, question ouverte 6).
- Les remboursements dépendent de la capacité du prestataire et de la politique commerciale (question ouverte 12).

### ADR-005 — Vercel Cron pour les tâches périodiques

**Contexte.** Aucune fonctionnalité essentielle ne doit dépendre d'un processus serveur permanent (cahier, partie 17, point 6). Les tâches périodiques (expiration des abonnements, notifications, rapprochement des paiements, purges) doivent être compatibles avec Vercel, vérifier les autorisations et pouvoir reprendre après un échec. Selon la documentation de Vercel consultée le 19 novembre 2026, les tâches planifiées sont incluses dans tous les plans ; sur le plan gratuit elles sont limitées à une exécution par jour (précision d'une heure), sur le plan Pro à une exécution par minute. La documentation indique aussi que cette fonctionnalité évolue vers un produit nommé « Schedules », encore en version bêta : ces limites seront revérifiées avant la mise en production.

**Décision.**

- Les tâches sont déclarées dans `vercel.json` et exécutent des Route Handlers `GET` sous `src/app/api/cron/<tâche>`.
- Chaque Route Handler vérifie, en comparaison à temps constant, le secret partagé envoyé dans l'en-tête `Authorization` (variable d'environnement `CRON_SECRET`), refuse tout autre appel par un code 401 et écrit la tentative dans le journal.
- Chaque tâche est idempotente et reprenable : traitement par lots bornés avec verrouillage `FOR UPDATE SKIP LOCKED`, état de progression porté par les données elles-mêmes (statut de l'abonnement, clé d'idempotence des notifications), et trace d'exécution dans `scheduled_job_runs`.
- Tâches prévues : expiration des abonnements, envoi des notifications avant et après expiration, rapprochement des paiements en attente, purge des compteurs de limitation et des charges brutes de webhooks anciennes, invalidation du cache des pages concernées.
- Le client service_role n'est utilisé qu'après la vérification du secret.

**Conséquences.**

- Une exécution peut être manquée, retardée ou doublée : la correction des données ne doit jamais en dépendre (voir ADR-003).
- Sur le plan gratuit de Vercel, la tâche d'expiration ne peut s'exécuter qu'une fois par jour ; le passage au plan Pro ou un déclencheur externe sécurisé permettra une cadence plus fine (question ouverte 21).
- Les appels doivent rester courts pour respecter la durée maximale des fonctions du plan retenu.

**Réalisation (phase 19, 25/11/2026).** Tâche `expire-subscriptions` : route `GET /api/cron/expire-subscriptions`, planifiée **une fois par jour à 03:00 UTC** (`vercel.json`), la seule fréquence compatible avec le plan gratuit (limites vérifiées dans la documentation de Vercel le 25/11/2026 : une fois par jour, précision de ±59 minutes, aucune relance, production seulement, doublons possibles ; détail dans [runbooks/cron.md](runbooks/cron.md)). Elle enchaîne trois étapes indépendantes : expiration, rappels J-7, J-3 et J-1, envoi des e-mails en attente par SMTP. Fonctions SQL `expire_due_subscriptions`, `enqueue_expiry_reminders`, `claim_pending_emails`, `mark_email_delivery`, `start_scheduled_job_run`, `finish_scheduled_job_run` (service_role seulement) ; verrouillage `FOR UPDATE SKIP LOCKED`, point de sauvegarde par ligne, clés d'unicité des notifications, journal `scheduled_job_runs`. Les tâches « rapprochement des paiements en attente » et « purge » citées plus haut restent à faire (la tentative en attente de plus de 30 minutes est déjà abandonnée par la suivante, phase 18).

**Notifications (phase 19).** Table `notifications` (déjà créée en phase 6) : une ligne par canal (`in_app`, `email`) et par événement ; la ligne du canal `email` **est** la file d'envoi (colonnes `sent_at`, `delivery_attempts`, `next_attempt_at`, `delivery_error`). Centre de notifications simple : cloche avec compteur dans l'en-tête de l'espace restaurateur, page `/dashboard/notifications`. **Realtime non utilisé** (ADR-006 maintenue) : le compteur est interrogé une fois par minute, à chaque retour sur l'onglet, par une petite action serveur (le cookie de session est `httpOnly` : un client temps réel dans le navigateur ne verrait pas la session ; et les connexions persistantes coûtent cher sur les réseaux faibles). Aucune dépendance de plus côté navigateur ; côté serveur, `nodemailer` pour le SMTP ([dependencies.md](dependencies.md), section 3).

### ADR-006 — Edge Functions et Realtime : non retenus pour la première version

**Contexte.** Le cahier cite les Edge Functions « pour les traitements serveur adaptés » et Realtime pour les « fonctionnalités nécessitant des mises à jour en temps réel » (partie 9.3). CLAUDE.md n'autorise les Edge Functions que si elles sont justifiées.

**Décision.**

- **Edge Functions : non utilisées en première version.** Les Route Handlers Next.js (webhooks, tâches planifiées) et les fonctions SQL couvrent tous les besoins identifiés. Une seconde exécution (environnement, déploiement et secrets distincts) augmenterait la surface d'attaque et la complexité. Elles ne seront envisagées que pour un traitement qui ne peut pas s'exécuter sur Vercel (traitement d'images lourd déclenché par un événement du stockage, par exemple), avec justification écrite.
- **Realtime : non utilisé en première version.** Aucune fonctionnalité du cahier n'exige le temps réel. L'état d'un paiement est suivi par interrogation courte avec intervalle croissant. Les connexions persistantes sont coûteuses et fragiles sur les réseaux instables, et elles consomment des quotas de connexions simultanées. Une réévaluation est prévue pour le tableau de bord d'administration si un besoin réel apparaît.

**Conséquences.**

- Moins de composants à sécuriser, tester et superviser.
- Le suivi des paiements est un peu moins instantané ; l'interface affiche explicitement l'état « en attente » avec une icône.

### ADR-007 — Stratégie de limitation de débit

**Contexte.** Le cahier exige la limitation du débit, la protection contre la force brute, le plafonnement des renvois de code, une limite de cinq tentatives pour la récupération du mot de passe avec contrôle complémentaire par adresse IP, et la protection des API contre les abus (parties 4.1, 10.2 et 10.5). Le modèle de menaces ([security.md](security.md)) identifie aussi l'abus de la recherche et du téléchargement de fichiers.

**Décision.** Trois couches complémentaires :

1. **Périmètre (Vercel Firewall).** Règles de limitation par adresse IP sur `/api/*` et sur les routes d'authentification. Selon la documentation consultée, la limitation de débit du pare-feu est disponible sur tous les plans avec un nombre de règles et des options de comptage variables selon le plan. Cette couche arrête le gros du trafic abusif avant l'application.
2. **Application (`src/lib/security/rate-limit`).** Limiteur à clés composables (action, adresse IP, identifiant normalisé puis condensé par HMAC) avec un stockage interchangeable. Le stockage retenu est Upstash Redis (`@upstash/ratelimit` et `@upstash/redis`, installés en phase 2 à la demande du propriétaire ; justification dans [dependencies.md](dependencies.md)). Il implique un service externe, les secrets `UPSTASH_REDIS_REST_URL` et `UPSTASH_REDIS_REST_TOKEN`, et un aller-retour réseau par vérification. Le limiteur reste derrière une interface interchangeable : un stockage PostgreSQL (table non journalisée `UNLOGGED` et fonction atomique `consume_rate_limit`) reste possible en repli ou pour se passer du service externe ; la table `rate_limit_counters` de [database.md](database.md) n'est alors créée seulement si ce repli est retenu.
3. **Authentification (Supabase Auth).** Les limites natives (envois d'e-mails, vérifications de code, connexions) complètent les nôtres et ne les remplacent pas.

Valeurs initiales proposées, à calibrer pendant les tests de la phase 12 :

| Action | Limite proposée | Clé | En cas d'indisponibilité du limiteur |
| --- | --- | --- | --- |
| Connexion | 5 tentatives par 15 minutes et par couple e-mail + IP, plus 30 par 15 minutes par IP seule (réalisé en phase 11 : les tentatives réussies comptent aussi, la sixième est refusée même avec le bon mot de passe) | e-mail condensé et IP condensée ; IP condensée | Refus |
| Mot de passe oublié | 5 tentatives par heure et par adresse e-mail (toute soumission compte), 20 par heure par IP, délai minimal de 60 secondes entre deux envois, défi Turnstile à partir de la troisième tentative (ou de la sixième par IP) ; code : 5 essais par 10 minutes et par adresse, 30 par IP ; changement depuis le profil : 5 essais par 15 minutes et par compte (réalisé en phase 12) | e-mail condensé ; IP condensée ; identifiant du compte | Refus (le seuil par IP exige alors le défi) |
| Vérification du code à six chiffres | 5 essais par 10 minutes et par adresse e-mail (toutes IP), plus 30 par 10 minutes par IP (réalisé en phase 10 : le sixième essai est refusé même avec le bon code) | e-mail condensé ; IP condensée | Refus |
| Renvoi du code | 1 par minute par adresse e-mail, avec un délai de 60 secondes imposé par le serveur ; 10 par heure par IP (phase 10) | e-mail condensé ; IP condensée | Refus |
| Inscription | 10 par heure par IP, et 5 par heure par adresse e-mail (phase 10) | IP condensée ; e-mail condensé | Refus |
| Recherche publique | 60 par minute | IP | Acceptation, protégée par le cache et le pare-feu |
| Recherche publique, pages suivantes (curseur) | 30 par 10 minutes | IP | Acceptation (phase 16) ; protège contre l'énumération page après page |
| Téléversement de fichiers | 20 par heure | utilisateur | Refus |

**Conséquences.**

- Les réponses de refus utilisent le code 429, un en-tête `Retry-After` et un message générique, sans révéler l'existence d'un compte.
- L'adresse IP utilisée est celle transmise par la plateforme d'hébergement, jamais un en-tête arbitraire fourni par le client (vérifié en phase 4).
- Les clés de limitation ne contiennent aucune donnée personnelle en clair.

**Mise à jour (phase 9).** Le limiteur applicatif est réalisé dans `src/lib/security/rate-limit.ts` : interface `RateLimiter`, Upstash Redis en préproduction et en production, mémoire en local et en test. La clé compose la règle, la route, l'identifiant et l'adresse IP, condensés par HMAC. L'adresse IP n'est lue que dans les en-têtes posés par Vercel. Comportement fermé pour l'authentification, l'écriture et le téléversement, ouvert avec journalisation pour la lecture publique. Voir [security.md](security.md), section 9.


### ADR-008 — Autorisations fondées sur la base de données (pas sur le jeton)

**Contexte.** Le cahier exige quatre rôles, des permissions explicites pour l'administration et un contrôle serveur systématique (parties 3.1 et 10.3). Un rôle copié dans le jeton de session reste valable jusqu'à l'expiration du jeton, ce qui retarde la révocation.

**Décision.** Les rôles et permissions résident dans des tables (`user_roles`, `permissions`, `user_permissions`) et sont lus par des fonctions SQL utilisées dans les politiques RLS et dans les gardes applicatives. Le rôle n'est jamais lu dans `user_metadata`, que l'utilisateur peut modifier. Le détail est dans [roles-permissions.md](roles-permissions.md).

**Conséquences.** Une révocation prend effet à la requête suivante. Le coût d'une lecture supplémentaire par requête est réduit par l'évaluation unique de l'identité dans chaque politique.

### ADR-009 — Lecture publique par vues et fonctions dédiées

**Contexte.** Les visiteurs ne doivent accéder qu'aux informations publiques des restaurants éligibles (cahier, partie 10.1), et les réponses doivent exclure les informations inutiles (partie 5.5).

**Décision.** Aucune politique RLS n'ouvre la table `restaurants` au rôle anonyme. La lecture publique passe par une vue (`public_restaurants`) et des fonctions SQL à liste de colonnes explicite et à filtre d'éligibilité intégré. Ces objets sont créés avec les protections adaptées (chemin de recherche vide, privilèges restreints) et sont couverts par des tests pgTAP vérifiant colonnes exposées et éligibilité.

**Conséquences.** La surface publique est petite et explicite. Les vues et fonctions à privilèges élevés déclenchent des alertes des outils d'analyse de Supabase : chacune sera documentée comme exception volontaire.

**Mise à jour (phase 8).** La vue publique n'est pas « `SECURITY DEFINER` » : l'analyseur de Supabase signale en erreur toute vue exposée qui n'est pas en `security_invoker`. Réalisation : quatre vues exposées en `security_invoker` (`public_restaurants`, `public_restaurant_photos`, `public_menu_categories`, `public_restaurant_menus`) qui relisent des vues du schéma non exposé `private`, lues avec les droits du propriétaire des migrations. Le critère d'éligibilité contrôle aussi la date d'expiration de l'abonnement. Les fonctions de recherche (proximité, zone, nom) seront des fonctions `SECURITY DEFINER` du schéma `private` appelées par une vue ou une fonction exposée, documentées comme exceptions volontaires.

### ADR-010 — PWA avec Serwist

**Contexte.** Le cahier demande une PWA basée sur Serwist (partie 11.3). Les paquets `@serwist/next` et `@serwist/turbopack` existent tous deux (version 9.5.15 au 19 novembre 2026). Next.js 16 utilisant Turbopack par défaut, le choix du paquet adapté est un risque technique réel.

**Décision.** Un essai technique est mené au début de la phase 11 pour choisir le paquet compatible avec la version de Next.js installée. Règles déjà fixées : précache de l'enveloppe de l'interface et d'une page hors connexion ; mise en cache à l'exécution des derniers restaurants et menus consultés, avec indication visible « données en cache » ; aucune mise en cache des pages authentifiées, des requêtes d'écriture et des paiements.

**Conséquences.** Le service worker est une surface de sécurité (contenu mis en cache) et de maintenance (mises à jour) : il est couvert par des tests de parcours hors connexion.

**Réalisé (phase 25).** Ni `@serwist/next` (webpack) ni `@serwist/turbopack` : le paquet `serwist` seul, assemblé par un script après `next build`. Choix, stratégies et poids : [runbooks/pwa.md](runbooks/pwa.md).

### ADR-011 — Internationalisation native par segment de route

**Contexte.** Cinq langues dès la conception, dont l'arabe en écriture de droite à gauche, avec URL localisées et balises hreflang (cahier, parties 8 et 12). Aucun texte d'interface ne doit figurer dans les composants (CLAUDE.md, section 1).

**Décision (phase 3).**

- **Bibliothèque : `next-intl` 4.15.1** (existence, licence MIT, pairs `next ^16` et `react ^19` et maintenance vérifiés ; détail dans [dependencies.md](dependencies.md)). Elle permet le rendu statique grâce à `setRequestLocale`.
- **Routage :** segment dynamique `[locale]` (`fr`, `en`, `es`, `pt`, `ar`) avec le préfixe toujours présent ; langue par défaut : français. Le paramètre reçu est validé contre une liste blanche ; une langue inconnue renvoie une erreur 404.
- **Racine « / » :** le proxy (`src/proxy.ts`) ne traite que cette adresse. Il choisit la langue dans cet ordre : cookie de préférence `NEXT_LOCALE` (valeur validée), langue du navigateur, français. La destination est toujours construite à partir de la liste blanche, jamais d'un paramètre de requête. Les pages `/fr`, `/en`, etc. ne passent pas par le proxy : elles ne reçoivent aucun cookie et restent mises en cache.
- **Mémorisation du choix :** le sélecteur de langue écrit le cookie de préférence au clic (`SameSite=Lax`, un an, sans donnée personnelle).
- **Messages :** `src/messages/<langue>.json`, organisés par espaces de noms (`common`, `nav`, `home`, `auth`, `dashboard`, `restaurant`, `menu`, `search`, `subscription`, `admin`, `errors`, `seo`). Les clés sont typées à partir de `fr.json` : une clé inexistante est refusée par TypeScript. Aucun message n'est envoyé au navigateur par défaut.
- **Politique de traduction (depuis la phase 23) :** les cinq langues sont obligatoires pour chaque nouveau texte. Le script `scripts/check-translations.mjs` (clés manquantes, valeurs vides, clés orphelines, arguments, formes plurielles de chaque langue, typographie) est exécuté par `npm run check` et par l’intégration continue ; `STRICT_LOCALES` est activé par défaut (`STRICT_LOCALES=false` l’assouplit le temps d’un travail en cours). Le repli sur le français reste un filet de sécurité à l’exécution.
- **Formats :** dates, heures, nombres, montants, distances et âges passent par `Intl` avec la langue de l’interface (`src/i18n/formats.ts`) ; en arabe, les chiffres restent latins ; l’anglais et l’arabe comptent les heures sur douze.
- **E-mails :** les modèles d’authentification choisissent la langue d’après la métadonnée `locale` du compte ; les rappels d’abonnement d’après `profiles.preferred_locale` ([runbooks/email.md](runbooks/email.md)).
- **Direction d'écriture :** l'attribut `dir` est piloté par la langue (`rtl` pour l'arabe). Les styles n'emploient que les propriétés logiques de Tailwind (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`, `text-end`) : une règle ESLint refuse les classes physiques (`ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, etc.).
- **Aucun texte en dur :** la règle `react/jsx-no-literals` et une règle sur les attributs `aria-label`, `alt`, `title` et `placeholder` interdisent les textes littéraux hors fichiers de tests.

**Conséquences.**

- Les textes saisis par les restaurateurs restent dans une langue principale (`restaurants.primary_locale`), qui fixe leur `lang` et leur sens de lecture à l’écran ; les tables de traductions facultatives existent, sans écriture ouverte ([database.md](database.md)).
- Les liens d'alternative par langue (`hreflang`) sont posés depuis la phase 24, avec le nom de domaine « www.voiresto.com » (question 23, [rendering-strategy.md](rendering-strategy.md), section 2.6).
- Limite connue : avec un layout racine en segment dynamique, Next.js 16.4 rend la page « introuvable » localisée côté navigateur (statut 404 correct, contenu affiché après le chargement de JavaScript). C'est le cas décrit dans sa documentation, qui propose l'option expérimentale `global-not-found` ; à réévaluer à la traduction complète.
- Le sélecteur de langue conserve le chemin de la page mais pas encore les paramètres de requête (par exemple ceux de la recherche) : à traiter avec le moteur de recherche (phase 8).

## 6. Risques techniques connus

| Risque | Effet | Parade |
| --- | --- | --- |
| SaaSPay : documentation introuvable | Phase 9 bloquée | Interface générique ; question ouverte 11 |
| Cache Components et `force-dynamic` | Incompatibilité confirmée en phase 2 (le build échoue) | Fonctionnalité désactivée |
| Serwist et Turbopack | PWA instable | Essai technique en phase 11 |
| Service d'e-mail intégré de Supabase très limité | Codes de vérification non reçus | SMTP dédié avant tout test public |
| Tâches planifiées à une exécution par jour (plan gratuit) | Notifications tardives | Visibilité contrôlée à la requête ; plan adapté |
| Licence des données géographiques | Blocage juridique | Sources vérifiées une à une ([geography-strategy.md](geography-strategy.md)) |
| Région d'hébergement éloignée des utilisateurs (régions disponibles non encore vérifiées) | Latence élevée | Mesure depuis les villes cibles avant le choix (question ouverte 21) |

## 7. Questions ouvertes

Les questions ci-dessous bloquent ou orientent les phases suivantes. L'indication « Impact » donne la première phase du cahier concernée.

**Comptes et accès**

1. Le téléphone est-il obligatoire à l'inscription selon le pays ? Proposition : facultatif par défaut, avec un réglage par pays. Impact : phases 3 et 4.
2. Un administrateur peut-il aussi posséder des restaurants (rôles cumulatifs), ou les comptes d'administration sont-ils strictement séparés ? Proposition : comptes séparés. Impact : phase 3.
3. L'authentification à deux facteurs (code temporaire) est-elle obligatoire pour les administrateurs et les superadministrateurs ? Le cahier ne la prévoit pas ; elle est recommandée. Impact : phase 4.
4. Un nouveau restaurant devient-il visible dès la confirmation du paiement (modération après publication) ou après validation préalable par un administrateur ? Impact : phases 6 et 10.

**Abonnements et prix**

5. Une période d'essai gratuite ou un délai de grâce après l'expiration sont-ils souhaités ? Le cahier prévoit une désactivation à la date d'expiration. Impact : phase 9.
6. Un abonnement dure-t-il un mois calendaire (même jour du mois suivant) ou trente jours ? Le paiement de plusieurs mois à l'avance est-il autorisé ? Le renouvellement est-il toujours manuel ? Impact : phase 9.
7. Quels canaux pour les notifications (e-mail seul, ou aussi SMS ou WhatsApp) et à quels moments (proposition : sept jours, trois jours et un jour avant, puis à l'expiration) ? Impact : phase 9.
8. Quels prix valider pour les devises hors zone CFA (NGN, GHS, GNF, RWF, TZS, KES, UGX, ZMW, MWK, CDF) ? Aucune valeur n'est proposée. Le tarif de 3 000 FCFA s'applique-t-il à l'identique en XOF et en XAF ? Impact : phase 9. **Réponse du propriétaire (22/11/2026) :** même tarif partout, 3 000 FCFA ou son équivalent en monnaie locale arrondi au-dessus (valeur ronde à deux chiffres) ; calcul et taux dans [pricing-currency-policy.md](pricing-currency-policy.md), section 3.1. **Réponse du propriétaire (22/11/2026) :** même tarif partout, 3 000 FCFA ou son équivalent en monnaie locale arrondi au-dessus (valeur ronde à deux chiffres) ; calcul et taux dans [pricing-currency-policy.md](pricing-currency-policy.md), section 3.1.
9. Les prix sont-ils hors taxes ou toutes taxes comprises ? Une facture ou un reçu est-il obligatoire par pays ? Impact : phase 9.
10. Lors d'un changement de tarif, le prix d'un abonnement en cours est-il maintenu jusqu'à son renouvellement ? Proposition : oui. Impact : phase 9.

**Paiements**

11. *(Réponse du 24/11/2026 : « SaaSPay » est « SasPay » (saspay.me) ; contrat et accès au bac à sable encore à fournir.)* Pouvez-vous fournir la documentation, le contrat et l'accès au bac à sable de SaaSPay (API, pays et devises couverts, signature des webhooks, remboursements) ? Sinon, quel autre prestataire étudier ? Impact : phase 9.
12. *(Réponse du 24/11/2026 : pas de remboursement pour l'instant.)* Quelle politique de remboursement (autorisés ou non, délai) ? Impact : phase 9.

**Géographie**

13. Quel pays pilote et quel ordre d'import ? Quel niveau de détail minimal au lancement (par exemple jusqu'à la commune, avec saisie contrôlée du quartier) ? Impact : phase 5.
14. Pour les pays dont la hiérarchie diffère (par exemple l'arrondissement placé sous la commune), acceptez-vous d'afficher les niveaux réels du pays avec leurs libellés locaux, plutôt que six niveaux fixes ? Cela précise la lettre de la partie 4.2 du cahier. Impact : phases 5 et 6.
15. Le quartier est-il un texte libre contrôlé avec suggestions, ou une liste officielle lorsqu'elle existe ? Impact : phase 5.
16. Acceptez-vous les obligations de la licence ODbL (attribution, partage à l'identique de la base dérivée) pour les données issues d'OpenStreetMap, et l'exclusion de GADM (usage commercial interdit sans accord) ? Impact : phase 5.

**Recherche, contenu et vie privée**

17. L'arrondi des coordonnées du visiteur à une grille d'environ cent mètres (cache et vie privée, écart de distance limité) est-il acceptable ? Impact : phase 8. **Réponse (prompt 16, 23/11/2026) :** trois décimales de degré (environ 110 m), par le navigateur puis par le serveur ; la distance affichée est arrondie à la dizaine de mètres ([security.md](security.md), section 25).
18. Quelle profondeur maximale de résultats (proposition : cinquante) et quel rayon maximal pour la recherche ? Impact : phase 8. **Réponse (prompt 16, 23/11/2026, choix délégué par le propriétaire sur la rapidité et la sécurité) :** **cinquante résultats** (cinq pages de dix) et **aucun rayon maximal**, définitivement. *Rapidité* : la recherche par plus proches voisins coûte autant à 5 km qu'à 500 km (4,5 ms à chaud, section 14.2 de [scalability.md](scalability.md)) ; un rayon (`ST_DWithin`) ajouterait un filtre sans rien épargner à l'index. *Sécurité* : la charge est bornée par la profondeur (cinquante), la taille de page (dix), les quotas de requêtes et le curseur signé, non par la distance ; un rayon plafonné ne protégerait pas la base et laisserait un visiteur rural sans aucun résultat (le plus proche restaurant peut être à plusieurs dizaines de kilomètres, et l'interface affiche sa distance). Les cas coûteux (zone large éloignée de la position) sont déjà bornés par les filtres de zone.
19. Comment les restaurants sponsorisés s'insèrent-ils dans un classement strictement géographique (proposition : un emplacement réservé, étiqueté « Sponsorisé ») ? Impact : phases 8 et 10. **Réponse du propriétaire (04/12/2026, prompt 22) :** un seul restaurant sponsorisé, éligible et à moins de 5 km (réglable), en **deuxième place** des résultats « près de moi », marqué « Sponsorisé » ; mise en avant d'un mois, payée ou offerte avec motif ([security.md](security.md), section 31).
20. Combien de photos au maximum par restaurant, et quelle taille maximale avant compression ? Aucune valeur n'est fixée par le cahier. Impact : phase 6. **Réponse (prompt 14, 23/11/2026) :** huit photos au plus par restaurant ; objectif de poids de 200 Kio après préparation dans le navigateur (photo de 1 200 px, miniature de 400 px), limites dures du serveur de 1 Mio (photo) et 256 Kio (miniature) ; types WebP et JPEG ([security.md](security.md), section 23).

**Infrastructure et juridique**

21. Quels plans Vercel et Supabase visez-vous (cadence des tâches planifiées, sauvegardes, durée des sessions) ? Quelle région d'hébergement, compte tenu de la latence depuis les villes cibles ? Impact : phases 2 et 13. **Réponse partielle (prompt 16, 23/11/2026, choix délégué par le propriétaire sur la rapidité et la sécurité) :** région **résolue**, plans **non résolus**. Mesuré depuis le Sénégal (30 appels, [scalability.md](scalability.md), section 14.9) : 120 ms d'aller-retour vers l'Irlande (eu-west-1), 588 ms vers l'Oregon (us-west-2). La production reste en **Irlande** et les fonctions Vercel sont placées à **Dublin (`dub1`)** par `vercel.json`, dans la région de la base ; la préproduction (Oregon) reste telle quelle, mais ne sert pas à valider des budgets de latence. Restent à décider : les plans (cadence des tâches planifiées, sauvegardes, durée des sessions) et la latence depuis les autres villes cibles.
22. Quel service d'envoi d'e-mails (SMTP) pour les codes de vérification et les notifications ? Impact : phase 4. **Réponse (25/11/2026) : Brevo**, choisi par l'assistant sur délégation du propriétaire (comparé à Mailjet, Resend et Amazon SES) ; voir [runbooks/email.md](runbooks/email.md), section 4. À confirmer à l'inscription (validation du compte, domaine d'expéditeur).
23. Quel nom de domaine (pour la limitation des origines autorisées, les balises hreflang et les cookies) ? Impact : phases 2 et 13. **Réponse (02/12/2026) :** « voiresto.com » ; l'adresse officielle est « https://www.voiresto.com » (l'adresse sans « www » y renvoie).
24. Quelle durée de conservation des journaux d'audit et des données personnelles, et quel cadre juridique (lois nationales de protection des données, conditions d'utilisation, politique de confidentialité) ? Impact : phase 3.
25. Des pages légales et de contact sont-elles à prévoir ? Elles ne figurent pas dans le cahier. Impact : phase 11.
26. Pour l'arabe, les chiffres sont-ils latins (0 à 9) ou arabes orientaux ? Proposition : chiffres latins, par lisibilité et cohérence avec les numéros de téléphone. Impact : phase 11.
27. La page des menus est-elle rattachée à chaque restaurant (`/restaurants/[slug]/menus`) ou globale ? Les segments d'URL sont-ils identiques dans toutes les langues (`/fr/search`, `/en/search`) ou traduits (`/fr/recherche`) ? Proposition : page rattachée à chaque restaurant, segments identiques. Impact : phases 7 et 11. **Réponse (prompt 17, 24/11/2026) :** page rattachée à chaque restaurant (`/restaurants/[slug]/menus`) et segments identiques dans toutes les langues, comme proposé ; réalisé en phase 17. La phase 24 les conserve : des chemins traduits casseraient les adresses déjà partagées.
28. Les menus désactivés comptent-ils dans la limite de quinze par catégorie ? Proposition : oui, car ils existent toujours. Impact : phase 7. **Réponse (prompt 15, 23/11/2026) :** oui, tous les menus comptent, actifs ou non ; la limite est vérifiée par le serveur et garantie par la base ([security.md](security.md), section 24).
