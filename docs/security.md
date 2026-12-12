# Sécurité

- **Statut :** conception de la phase 1, à valider. Ce document est le référentiel de sécurité : les phases suivantes l'appliquent et le mettent à jour.
- **Date :** 19 novembre 2026.
- **Sources :** cahier des charges, partie 10 et remarque finale ; CLAUDE.md, section 5.
- **Documents liés :** [architecture.md](architecture.md), [roles-permissions.md](roles-permissions.md), [database.md](database.md), [rendering-strategy.md](rendering-strategy.md).

## 1. Objet et périmètre

Ce document contient le modèle de menaces, les principes de sécurité de la base de données, la gestion des secrets et des sessions, la limitation de débit, la politique d'audit, et la correspondance entre les mesures prévues et les exigences de sécurité du cahier (partie 10), de CLAUDE.md (section 5) et de la liste de contrôle placée à la fin du cahier.

Les valeurs chiffrées (limites, durées) sont des propositions initiales, à valider et à calibrer par les tests de la phase 12. Les fonctionnalités qui dépendent du plan Supabase ou Vercel sont signalées ; leur disponibilité sera vérifiée avant la mise en production.

## 2. Actifs et acteurs

### 2.1. Ce qu'il faut protéger

| Actif | Pourquoi | Sensibilité |
| --- | --- | --- |
| Comptes des restaurateurs (identité, e-mail, téléphone, sessions) | Prise de contrôle d'un compte, vie privée | Élevée |
| Données de paiement et d'abonnement | Fraude financière, confiance | Élevée |
| Clés et secrets (service_role, webhook, cron, SMTP) | Contournement de toute la sécurité | Critique |
| Journal d'audit | Preuve et enquête | Élevée |
| Données publiques des restaurants (nom, numéro, position, menus) | Exactitude, usurpation, spam | Moyenne |
| Disponibilité de la recherche et des pages publiques | Cœur du service | Élevée |
| Réputation de la plateforme | Contenus et messages frauduleux | Moyenne |

### 2.2. Acteurs de menace

| Acteur | Capacité supposée |
| --- | --- |
| Visiteur anonyme malveillant | Envoie des requêtes arbitraires aux pages et API publiques, automatisées ou non |
| Restaurateur malveillant | Possède un compte valide ; cherche à lire, modifier ou usurper les données d'un autre restaurateur, ou à ne pas payer |
| Compte compromis | Un restaurateur légitime dont l'identifiant est volé ou deviné |
| Administrateur compromis ou malveillant | Dispose de permissions limitées ; cherche à les dépasser ou à nuire |
| Robot de collecte | Extrait massivement les restaurants et leurs numéros |
| Attaquant réseau | Observe ou modifie le trafic (réseaux publics, Wi-Fi) |
| Faux prestataire de paiement | Envoie de fausses notifications de succès |
| Source externe compromise | Paquet npm piégé, dépendance vulnérable |

## 3. Frontières de confiance

```mermaid
flowchart LR
  subgraph NF["Zone non fiable"]
    BR["Navigateur, appareil, réseau"]
    EXT["Appelants externes :<br/>prestataire de paiement, robots"]
  end
  subgraph SRV["Zone serveur de confiance"]
    PX["proxy : langue et session"]
    ACT["Actions serveur, routes et pages privées<br/>authentification, validation, autorisation"]
    ADM["admin.ts : clé service_role"]
  end
  subgraph DON["Zone données"]
    RLS["PostgreSQL : RLS, contraintes, fonctions"]
    STO["Storage : politiques"]
    AUTH["Supabase Auth"]
  end
  BR --> PX
  PX --> ACT
  EXT -->|"webhook signé, tâche avec secret"| ACT
  ACT --> RLS
  ACT --> STO
  ACT --> AUTH
  ACT -->|"opérations contrôlées uniquement"| ADM
  ADM --> RLS
```

Règle fondamentale : **tout ce qui traverse la frontière de la zone non fiable est invalide jusqu'à preuve du contraire** (corps de requête, paramètres d'URL, en-têtes, cookies, fichiers, coordonnées, montants, identifiants).

### Chaîne de traitement d'une action serveur

```mermaid
flowchart TD
  A["Requête reçue"] --> B["1. Limitation de débit par adresse IP"]
  B --> C["2. Authentification avec auth.getUser"]
  C --> D["3. Validation Zod stricte"]
  D --> E["4. Autorisation : rôle, permission, propriété"]
  E --> F["5. Exécution : requête paramétrée ou fonction SQL"]
  F --> G["6. Audit si l'opération est sensible"]
  G --> H["7. Réponse minimale, sans détail d'erreur"]
  B -- Refus --> R1["429 générique"]
  C -- Échec --> R2["401 générique"]
  D -- Invalide --> R3["422 : champs invalides, sans détail interne"]
  E -- Refus --> R4["403 ou 404 générique, refus audité"]
```

**Réalisée en phase 9** : cette chaîne est implémentée une seule fois (`src/lib/security/safe-action.ts` pour les actions serveur, `safe-route.ts` pour les routes API, étapes communes dans `pipeline.ts`) et aucune action ne peut s'en dispenser. L'ordre réel est limitation de débit, authentification et droits, validation, propriété de la ressource (qui dépend de l'entrée validée), exécution, audit, conversion de l'erreur. Un refus d'accès à une ressource d'autrui renvoie `404` (indiscernable d'une ressource inexistante) ; un refus lié au rôle renvoie `403`. Les schémas Zod sont stricts : tout champ inconnu est refusé, et un schéma non strict est refusé dès le chargement du module. Détail et règles d'usage : section 21.

## 4. Modèle de menaces

Notation : chaque menace a un identifiant (M1 à M20) repris par les tests ([non-regression-matrix.md](non-regression-matrix.md)).

### M1. Usurpation d'identité entre restaurateurs

**Scénarios.**

- Remplacer l'identifiant d'un restaurant, d'un menu, d'un paiement ou d'une photo par celui d'un autre restaurateur (référence directe non sécurisée d'un objet).
- Ajouter un champ réservé (`owner_id`, `status`, `visible_until`) à une requête de modification.
- Écrire des fichiers dans le dossier de stockage d'un autre restaurant.
- Prendre un compte par une adresse e-mail non vérifiée, par un changement d'adresse sans reconfirmation ou par une récupération de mot de passe abusive.
- Voler ou rejouer une session.

**Mesures.**

- RLS sur chaque table, fondée sur l'identité authentifiée et les relations de propriété ([database.md](database.md), section 8).
- Chaque action serveur revérifie la propriété par une requête, sans se fier à l'identifiant reçu. Un refus renvoie `404`.
- Schémas Zod stricts ; colonnes réservées protégées par déclencheur ; `owner_id` imposé par le serveur.
- Politiques de stockage : le dossier d'écriture doit correspondre à un restaurant appartenant à l'utilisateur.
- Accès à l'espace restaurateur conditionné à la vérification de l'adresse e-mail (code à six chiffres) ; changement d'adresse ou de mot de passe soumis à une ré-authentification récente.
- Réponses uniformes pour la connexion et la récupération du mot de passe (pas d'énumération de comptes) ; limitation de débit ([architecture.md](architecture.md), ADR-007).
- Session : section 8.

**Tests.** pgTAP « restaurateur A contre ressources de B » sur chaque table ; tests d'intégration des actions avec identifiants croisés ; test de parcours de refus.

### M2. Élévation de privilèges

**Scénarios.**

- S'attribuer le rôle d'administrateur par les métadonnées d'inscription ou par une écriture directe dans `user_roles`.
- Appeler directement une fonction SQL à privilèges élevés exposée par l'API.
- Détourner une fonction sans chemin de recherche fixé en créant un objet homonyme.
- Profiter d'une politique RLS trop large (les politiques permissives s'additionnent), d'une table sans RLS ou d'une vue qui contourne la RLS.
- Accéder à une URL d'administration en se fiant au simple masquage d'un lien.
- Obtenir la clé `service_role` (variable publique par erreur, journal, bundle client).
- Administrateur qui dépasse ses permissions ; permission non révoquée.

**Mesures.**

- Les rôles ne viennent que des tables, jamais de `user_metadata` ; écriture réservée au superadministrateur ([roles-permissions.md](roles-permissions.md)).
- Pour chaque fonction : retrait du droit d'exécution accordé par défaut à tous, puis octroi ciblé ; chemin de recherche vide ; vérification de la permission dans la fonction elle-même pour les opérations d'administration.
- Contrôle automatique dans l'intégration continue : toute table du schéma exposé a la RLS activée et forcée ; toute fonction exposée est listée et justifiée ; toute vue exposée est listée et justifiée.
- Garde serveur sur chaque page et action d'administration ; le proxy n'est qu'un complément.
- Clé `service_role` uniquement dans `src/lib/supabase/admin.ts` (`import "server-only"`), jamais dans une variable préfixée `NEXT_PUBLIC_` ; test sur la sortie du build.
- Second facteur recommandé pour l'administration (question ouverte 3) ; permissions réservées ([roles-permissions.md](roles-permissions.md), section 4).
- Au moins deux superadministrateurs ; toute modification de rôle ou de permission est auditée et notifiée.

**Tests.** pgTAP sur chaque matrice de [roles-permissions.md](roles-permissions.md) ; test d'accès direct aux routes d'administration sans droit ; test de recherche de la clé secrète dans le bundle client.

### M3. Fraude au paiement

**Scénarios.**

- Modifier le montant ou la devise dans la requête pour payer moins.
- Forger ou rejouer une notification de succès.
- Activer un abonnement à partir de la page de retour du prestataire, sans notification serveur.
- Utiliser le paiement d'un restaurant pour en activer un autre (référence ou métadonnée falsifiée).
- Deux notifications simultanées qui activent deux fois, ou deux paiements pour la même période.
- Fuite du secret de signature des webhooks.
- Remboursement frauduleux ; prix de tarif modifié de façon malveillante.

**Mesures.**

- Montant et devise calculés par le serveur à partir de `plan_prices` ; le navigateur n'envoie que l'identifiant du restaurant et le moyen de paiement.
- Seule une notification dont la signature est vérifiée (comparaison à temps constant, fenêtre de validité de l'horodatage) peut confirmer un paiement ; les spécificités dépendent du prestataire et seront écrites à partir de sa documentation officielle.
- Le paiement est retrouvé par la référence enregistrée côté serveur ; le restaurant concerné vient de la base, jamais des métadonnées de la notification.
- Montant, devise et référence de la notification comparés à ceux attendus ; toute divergence bloque l'activation et génère une alerte.
- Idempotence à trois niveaux (clé d'idempotence, événement unique, fonction de confirmation sous verrou).
- Une seule tentative en attente par abonnement.
- Absence de prix validé pour une devise : paiement impossible (refus par défaut).
- Seul un superadministrateur crée et valide des tarifs ; remboursements réservés ; tout est audité.
- Secrets de webhook en variables d'environnement, distincts par environnement, rotation documentée.

**Tests.** Notification avec signature invalide, avec horodatage trop ancien, rejouée, avec montant différent, avec devise différente, avec référence d'un autre restaurant, envoyée deux fois en parallèle ; tentative de paiement avec montant forgé ; test du retour du prestataire sans notification.

### M4. Abus de la recherche

**Scénarios.**

- Collecte massive par balayage de coordonnées ou de pages pour extraire tous les restaurants et leurs numéros.
- Requêtes coûteuses : rayon énorme, décalage énorme, terme de recherche très long, jokers de recherche, coordonnées invalides.
- Contournement du cache par des paramètres variés ; empoisonnement du cache.
- Fuite de la position du visiteur dans les URL, les journaux ou le cache.
- Fuite de restaurants inactifs, suspendus ou expirés, ou de colonnes privées.

**Mesures.**

- Validation Zod stricte : latitude et longitude bornées, terme limité en longueur et en caractères, taille de page limitée à dix, décalage plafonné, rayon maximal ; échappement des jokers. **Réalisé en phase 16** : voir la section 25.
- Fonction SQL à colonnes explicites et à filtre d'éligibilité intégré ([architecture.md](architecture.md), ADR-003 et ADR-009).
- Durée maximale d'exécution des requêtes pour le rôle anonyme.
- Limitation de débit à deux niveaux (pare-feu et application), cache du réseau de diffusion, clé de cache normalisée (paramètres connus uniquement, coordonnées arrondies).
- Aucune position précise dans les journaux ni dans l'audit ; les coordonnées du visiteur ne sont pas stockées.
- Pas de CAPTCHA, afin de préserver l'accessibilité pour les personnes qui ne savent pas lire et la légèreté des pages ; un défi du pare-feu pourra être évalué si un abus avéré le justifie. Seule exception, limitée à la page « mot de passe oublié » et déclenchée par des demandes répétées : le défi Cloudflare Turnstile (section 6.3).
- Détection des balayages (nombre de zones distinctes interrogées par adresse IP) à étudier en phase 12.
- Les numéros de téléphone des restaurants éligibles sont publics par conception : l'objectif est de limiter leur extraction massive, non de les masquer.

**Tests.** Valeurs limites (coordonnées hors bornes, décalage excessif, terme trop long), plan d'exécution et durée sous charge, absence de colonne privée dans la réponse, limitation de débit.

### M5. Abus du téléchargement de fichiers

**Scénarios.**

- Exécutable ou script renommé en image ; fichier polyglotte (image valide contenant du code).
- Image SVG contenant du JavaScript (script stocké exécuté à l'affichage).
- Image gigantesque en pixels ou archive de décompression qui épuise la mémoire.
- Métadonnées EXIF contenant la position GPS du propriétaire.
- Nom de fichier manipulé (parcours de répertoires), écrasement du fichier d'un autre.
- Saturation du stockage ou de la bande passante ; contenu illicite ou inapproprié.
- Faux type de contenu à l'affichage (détection de type par le navigateur).

**Mesures.**

- Types autorisés limités (JPEG, PNG, WebP) ; SVG refusé.
- Le type réel est déterminé par la signature du fichier, non par l'extension ni l'en-tête fourni.
- Poids et dimensions maximaux contrôlés côté serveur, en plus des limites du seau ; huit photos au plus par restaurant (garanti par la base, section 23).
- Envoi direct vers Storage par adresse signée émise après contrôle de l'identité, de la propriété et des quotas (les fonctions serveur ont une limite de taille de requête) ; le serveur relit ensuite le fichier avant de l'enregistrer (section 23.2). **Le serveur ne ré-encode pas** les images : aucune bibliothèque de traitement n'est embarquée à l'exécution.
- Compression préalable dans le navigateur, qui retire aussi les métadonnées (position comprise) ; le serveur ne s'y fie pas et **refuse tout fichier qui porte encore une position** (EXIF ou XMP).
- Noms générés par le serveur (identifiants aléatoires), chemins imposés `{restaurant_id}/…`.
- En-tête `X-Content-Type-Options: nosniff` ; images servies depuis l'origine de Storage, distincte du site.
- Limitation de débit et quotas par utilisateur ; signalement et modération par l'administration (`restaurants:moderate`, `menus:moderate`).
- Nettoyage périodique des fichiers orphelins et de la quarantaine.

**Tests.** Envoi d'un exécutable renommé, d'un SVG, d'une image surdimensionnée, d'un fichier à EXIF contenant une position, d'un nom de fichier piégé, dans le dossier d'un autre restaurant ; dépassement de quota.

### M6 à M20. Autres menaces

| Id | Menace | Mesures principales |
| --- | --- | --- |
| M6 | Force brute et bourrage d'identifiants sur la connexion | Limites par compte et par IP, réponses uniformes, limites natives de Supabase Auth, délai croissant |
| M7 | Force brute du code de vérification à six chiffres | Cinq essais par code puis invalidation, durée de validité courte, renvoi limité (un par minute) |
| M8 | Abus de la récupération du mot de passe (envoi massif d’e-mails, énumération) | Cinq tentatives par heure et par adresse e-mail (et vingt par IP), délai minimal entre deux envois, défi Turnstile après des demandes répétées, champ piège, réponse identique dans son contenu et dans sa durée que le compte existe ou non (envoi après la réponse), code à usage unique et à durée limitée (section 6.3) |
| M9 | Injection SQL | Requêtes paramétrées uniquement, fonctions SQL à arguments typés, jamais de SQL construit par concaténation (CLAUDE.md, section 5) |
| M10 | Script intersite (XSS) stocké ou reflété | Aucun HTML saisi par l'utilisateur ; descriptions en texte brut avec mise en forme calculée par l'interface ; échappement par défaut de React ; aucune insertion de HTML brut ; politique de sécurité des contenus (voir section 12) ; liens externes contrôlés |
| M11 | Falsification de requête intersite (CSRF) | Actions serveur Next.js (méthode POST, contrôle de l'origine), cookies `SameSite=Lax`, vérification de l'en-tête d'origine pour toute route modifiant l'état avec cookie, webhooks authentifiés par signature (sans cookie) |
| M12 | Redirection ouverte (paramètre de retour après connexion) | Liste blanche de chemins relatifs, refus de toute adresse absolue |
| M13 | Requête côté serveur vers une adresse fournie (SSRF) | Aucune récupération d'URL fournie par l'utilisateur ; l'adresse d'une publicité est seulement un lien, en HTTPS, validée par l'administration |
| M14 | Fuite de secrets (dépôt, bundle client, journaux) | Section 7 : variables validées, `.env*` ignoré, analyse des secrets, test du bundle, redaction des journaux |
| M15 | Chaîne d'approvisionnement (paquet piégé ou vulnérable) | Section 14 : vérification d'existence et de maintenance, fichier de verrouillage, audit, mises à jour surveillées |
| M16 | Déni de service et « déni de portefeuille » (coûts imprévus) | Cache, limitation de débit, pagination stricte, plafonds de taille, supervision des coûts ; aucune fonctionnalité d'IA dans la première version |
| M17 | Fuite de données personnelles par les journaux | Journalisation structurée à liste blanche de champs, redaction automatique, aucun corps de requête journalisé (section 11) |
| M18 | Mauvaise configuration Supabase (RLS absente, seau public sans politique, schémas exposés) | Contrôles automatiques de l'intégration continue, revue des conseils de sécurité de Supabase avant chaque mise en production |
| M19 | Contenu privé servi par le cache (page publique contenant des données de l'utilisateur) ou par le service worker | Les pages publiques ne lisent jamais les cookies ni l'identité ; pas de mise en cache des pages authentifiées ; en-têtes `Cache-Control` explicites ([rendering-strategy.md](rendering-strategy.md)) |
| M20 | Administrateur ou superadministrateur compromis | Permissions explicites, second facteur recommandé, ré-authentification pour les actions sensibles, journal d'audit immuable, alertes sur les opérations à risque |

## 5. Principes de sécurité de la base de données (RLS)

Le détail est dans [database.md](database.md), section 8 ; les principes sont :

1. RLS activée et forcée sur chaque table exposée dès sa création ; sans politique, l'accès est refusé.
2. Politiques explicites par rôle et par opération, avec clause de contrôle sur l'écriture.
3. Propriété vérifiée en base à partir de l'identité authentifiée, jamais d'une valeur du client.
4. Lecture publique par vues et fonctions dédiées, jamais par la table de base ([architecture.md](architecture.md), ADR-009).
5. Fonctions à privilèges élevés : chemin de recherche fixé, droits d'exécution restreints, arguments validés.
6. Journaux, paiements et transactions en ajout seul.
7. Les rôles ne sont pas lus dans les métadonnées modifiables par l'utilisateur.
8. Tous les accès sont testés avec pgTAP, autorisés et interdits, par rôle.

### 5.1. Politiques RLS réalisées (phase 8)

Le principe est « refusé par défaut » : sans privilège ET sans politique pour un rôle, l'accès est refusé. Chaque accès franchit quatre barrières, dans cet ordre :

1. **Privilège (`GRANT`)** : explicite, par table ou par colonne. Aucun privilège par défaut n'existe pour `anon` ni `authenticated` (phase 6). Une colonne que le client ne doit jamais écrire n'a aucun `GRANT`.
2. **Politique RLS** : choisit les lignes visibles ou modifiables, par rôle (`anon`, `authenticated`) et par opération. Aucune politique ne vise `PUBLIC`, aucune politique d'écriture n'est « toujours vraie ».
3. **Déclencheur de contrôle** : là où seule une permission précise autorise un changement de colonne (statut d'un restaurant, état d'un compte, statut d'un abonnement), un déclencheur ajoute le contrôle fin que ni un `GRANT` ni une politique ne savent exprimer. Les colonnes réservées au serveur (phase 7) restent gardées de la même façon.
4. **Surface publique** : le visiteur ne lit jamais une table de restaurants ; il lit quatre vues et le stockage, qui appliquent le critère d'éligibilité.

Le rôle serveur (`service_role`, clé secrète) contourne la RLS : il n'a donc pas de politique. Il n'est jamais nécessaire pour l'opération d'un utilisateur ordinaire.

#### Fonctions d'aide

Elles vivent dans le schéma `private` (non exposé par l'API), sont `SECURITY DEFINER` avec un `search_path` vide, et n'ont **jamais** `EXECUTE` pour `PUBLIC`. Les autorisations viennent des seules tables `user_roles`, `role_permissions` et `user_permissions`, jamais du jeton de session ni de `user_metadata` (menace M2). Un compte suspendu (`profiles.is_active = false`) n'a plus aucun rôle ni aucune permission, dès la requête suivante.

| Fonction | Sens | `EXECUTE` |
| --- | --- | --- |
| `has_role(role)` | L'appelant détient ce rôle (compte actif) | `authenticated` |
| `has_permission(code)` | Permission détenue d'office par un rôle, ou accordée individuellement **à un administrateur** | `authenticated` |
| `has_any_permission(codes)` | Au moins une des permissions | `authenticated` |
| `is_admin()` | Administrateur ou superadministrateur actif ; ne donne **aucun** droit en soi | `authenticated` |
| `is_restaurant_owner(restaurant_id)` | Propriétaire (`restaurants.owner_id`) | `authenticated` |
| `can_edit_restaurant(restaurant_id)` | Propriétaire actif d'un restaurant ni suspendu ni archivé | `authenticated` |
| `is_payment_owner(payment_id)` | Propriétaire du restaurant du paiement | `authenticated` |
| `is_active_account()` | Profil actif | `authenticated` |
| `admin_session_ok()` | La session peut exercer un rôle d'administration (second facteur, section 29) ; employée par `has_role` et `has_permission` | aucun (interne) |
| `user_has_role(user_id, role)` | Rôle d'un autre compte (contrôle de la suspension d'un superadministrateur) | `authenticated` |
| `is_restaurant_eligible(restaurant_id)` | Restaurant visible du public : actif, abonnement actif et non échu | `anon`, `authenticated` |
| `storage_restaurant_id(chemin)` | Restaurant désigné par le premier dossier d'un chemin ; nul si le chemin est mal formé | `anon`, `authenticated` |

#### Identités testées

Chaque ligne de la matrice de [roles-permissions.md](roles-permissions.md) est vérifiée pour sept identités : le visiteur, le propriétaire, un autre restaurateur, un administrateur sans permission, un administrateur détenant **uniquement** la permission requise, un administrateur détenant **toutes les autres** permissions non réservées, et le superadministrateur. Les deux administrateurs « à permission unique » et « toutes sauf une » sont créés pour chaque permission non réservée du catalogue : le moindre privilège est prouvé permission par permission.

#### Politiques

| Table | Opération | Rôle de l'API | Règle | Politique |
| --- | --- | --- | --- | --- |
| `storage.objects` | Lire | authenticated | Images éligibles ; images de ses restaurants, tous statuts ; images que `restaurants:read_all` ou `restaurants:moderate` (photos), `menus:read_all` ou `menus:moderate` (menus) ouvrent | `storage_photos_select_authenticated` |
| `storage.objects` | Lire | anon | Images des restaurants éligibles (seaux `restaurant-photos` et `menu-photos`) | `storage_photos_select_public` |
| `storage.objects` | Créer | authenticated | Dossier d'un restaurant que l'appelant peut modifier, nom imposé `{uuid}/{uuid}.webp`, `.jpg` ou `.png` | `storage_photos_insert_owner` |
| `storage.objects` | Supprimer | authenticated | Restaurant que l'appelant peut modifier, ou `restaurants:moderate` (photos) ou `menus:moderate` (menus) | `storage_photos_delete_owner_or_moderator` |
| `storage.objects` | Lire | anon, authenticated | Seau `ad-images` : image d’une publicité que l’appelant peut lire (pour un visiteur : active et dans sa période) | `storage_ads_select_live` |
| `storage.objects` | Lire | authenticated | Seau `ad-images` : toutes les images, avec `ads:manage` | `storage_ads_select_manager` |
| `storage.objects` | Créer | authenticated | Seau `ad-images` : `ads:manage`, nom imposé `{uuid}.webp` ou `.jpg` | `storage_ads_insert_manager` |
| `storage.objects` | Supprimer | authenticated | Seau `ad-images` : `ads:manage` | `storage_ads_delete_manager` |
| `administrative_regions` | Lire | anon, authenticated | Lecture libre (référentiel sans donnée personnelle) | `administrative_regions_select_public` |
| `administrative_regions` | Créer | authenticated | `geography:manage` | `administrative_regions_insert_geography` |
| `administrative_regions` | Modifier | authenticated | `geography:manage` | `administrative_regions_update_geography` |
| `administrative_regions` | Supprimer | authenticated | `geography:manage` | `administrative_regions_delete_geography` |
| `advertisements` | Lire | anon | Publicités actives dans leur période, colonnes d'affichage seulement | `advertisements_select_active_anon` |
| `advertisements` | Lire | authenticated | Publicités actives dans leur période, ou `ads:manage` | `advertisements_select_active_or_manager` |
| `advertisements` | Créer | authenticated | `ads:manage` | `advertisements_insert_manager` |
| `advertisements` | Modifier | authenticated | `ads:manage` | `advertisements_update_manager` |
| `advertisements` | Supprimer | authenticated | `ads:manage` | `advertisements_delete_manager` |
| `audit_logs` | Lire | authenticated | `audit:read` | `audit_logs_select_auditor` |
| `scheduled_job_runs` | Lire | authenticated | `audit:read` | `scheduled_job_runs_select_auditor` |
| `countries` | Lire | anon, authenticated | Lecture libre (référentiel sans donnée personnelle) | `countries_select_public` |
| `countries` | Créer | authenticated | `geography:manage` | `countries_insert_geography` |
| `countries` | Modifier | authenticated | `geography:manage` | `countries_update_geography` |
| `country_admin_levels` | Lire | anon, authenticated | Lecture libre (référentiel sans donnée personnelle) | `country_admin_levels_select_public` |
| `country_admin_levels` | Créer | authenticated | `geography:manage` | `country_admin_levels_insert_geography` |
| `country_admin_levels` | Modifier | authenticated | `geography:manage` | `country_admin_levels_update_geography` |
| `country_admin_levels` | Supprimer | authenticated | `geography:manage` | `country_admin_levels_delete_geography` |
| `country_payment_methods` | Lire | anon, authenticated | Lecture libre (référentiel sans donnée personnelle) | `country_payment_methods_select_public` |
| `country_payment_methods` | Créer | authenticated | `pricing:manage` (réservée), depuis la phase 22 | `country_payment_methods_insert_geography` |
| `country_payment_methods` | Modifier | authenticated | `pricing:manage` (réservée), depuis la phase 22 | `country_payment_methods_update_geography` |
| `country_payment_methods` | Supprimer | authenticated | `pricing:manage` (réservée), depuis la phase 22 | `country_payment_methods_delete_geography` |
| `currencies` | Lire | anon, authenticated | Lecture libre (référentiel sans donnée personnelle) | `currencies_select_public` |
| `currencies` | Créer | authenticated | `geography:manage` | `currencies_insert_geography` |
| `currencies` | Modifier | authenticated | `geography:manage` | `currencies_update_geography` |
| `menu_categories` | Lire | authenticated | Propriétaire du restaurant, `menus:read_all` ou `menus:moderate` | `menu_categories_select_own_or_admin` |
| `menu_categories` | Modifier | authenticated | Restaurant modifiable par l'appelant, ou `menus:moderate` ; colonnes `start_time`, `end_time`, `is_active` | `menu_categories_update_owner_or_moderator` |
| `notifications` | Lire | authenticated | `user_id` = identité authentifiée | `notifications_select_own` |
| `notifications` | Modifier | authenticated | Ses notifications ; seule la colonne `read_at` | `notifications_update_own` |
| `payment_transactions` | Lire | authenticated | Propriétaire du paiement ou `payments:read_all` ; charge utile exclue | `payment_transactions_select_own_or_admin` |
| `payments` | Lire | authenticated | Propriétaire du restaurant ou `payments:read_all` | `payments_select_own_or_admin` |
| `permissions` | Lire | authenticated | Permissions que l'appelant détient | `permissions_select_held` |
| `platform_settings` | Lire | authenticated | Paramètre ordinaire : `settings:manage` ; paramètre sensible : `settings:manage_sensitive` (réservée) | `platform_settings_select_manager` |
| `platform_settings` | Créer | authenticated | Paramètre ordinaire : `settings:manage` ; paramètre sensible : `settings:manage_sensitive` (réservée) | `platform_settings_insert_manager` |
| `platform_settings` | Modifier | authenticated | Paramètre ordinaire : `settings:manage` ; paramètre sensible : `settings:manage_sensitive` (réservée) | `platform_settings_update_manager` |
| `platform_settings` | Supprimer | authenticated | Paramètre ordinaire : `settings:manage` ; paramètre sensible : `settings:manage_sensitive` (réservée) | `platform_settings_delete_manager` |
| `pricing_plans` | Lire | anon | Versions actives | `pricing_plans_select_active_anon` |
| `pricing_plans` | Lire | authenticated | Versions actives, ou `pricing:manage` (réservée) | `pricing_plans_select_active_or_manager` |
| `pricing_plans` | Créer | authenticated | `pricing:manage` (réservée) | `pricing_plans_insert_manager` |
| `pricing_plans` | Modifier | authenticated | `pricing:manage` (réservée) ; colonnes `is_active`, `effective_to` | `pricing_plans_update_manager` |
| `profiles` | Lire | authenticated | Son profil, `users:read` ou `users:suspend` | `profiles_select_own_or_admin` |
| `profiles` | Modifier | authenticated | Son profil (compte actif) ou `users:suspend` ; le déclencheur réserve nom, téléphone et langue au titulaire, et l'état du compte à `users:suspend` | `profiles_update_own_or_suspend` |
| `refunds` | Lire | authenticated | Propriétaire du paiement ou `payments:read_all` | `refunds_select_own_or_admin` |
| `restaurant_drafts` | Lire | authenticated | Son propre brouillon (compte actif) | `restaurant_drafts_select_own` |
| `restaurant_drafts` | Créer | authenticated | `owner_id` = identité, compte actif, rôle restaurateur ; colonnes `owner_id`, `step`, `data` | `restaurant_drafts_insert_own` |
| `restaurant_drafts` | Modifier | authenticated | Son propre brouillon (compte actif) ; colonnes `step` et `data` (jamais le propriétaire) | `restaurant_drafts_update_own` |
| `restaurant_drafts` | Supprimer | authenticated | Son propre brouillon | `restaurant_drafts_delete_own` |
| `restaurant_menus` | Lire | authenticated | Propriétaire du restaurant, `menus:read_all` ou `menus:moderate` | `restaurant_menus_select_own_or_admin` |
| `restaurant_menus` | Créer | authenticated | Restaurant modifiable par l'appelant (quinze menus au plus par catégorie : déclencheur ; photo et miniature en colonnes de création) | `restaurant_menus_insert_owner` |
| `restaurant_menus` | Modifier | authenticated | Restaurant modifiable par l'appelant, ou `menus:moderate` | `restaurant_menus_update_owner_or_moderator` |
| `restaurant_menus` | Supprimer | authenticated | Restaurant modifiable par l'appelant, ou `menus:moderate` | `restaurant_menus_delete_owner_or_moderator` |
| `menu_translations` | Lire | authenticated | Propriétaire du restaurant du plat, `menus:read_all` ou `menus:moderate` ; aucune écriture pour un client | `menu_translations_select_own_or_admin` |
| `restaurant_translations` | Lire | authenticated | Propriétaire du restaurant, `restaurants:read_all` ou `restaurants:moderate` ; aucune écriture pour un client | `restaurant_translations_select_own_or_admin` |
| `restaurant_photos` | Lire | authenticated | Propriétaire du restaurant, `restaurants:read_all` ou `restaurants:moderate` | `restaurant_photos_select_own_or_admin` |
| `restaurant_photos` | Créer | aucun | Aucune politique (supprimée par la migration `20261210120000`, constat F7) : la photo est enregistrée par le serveur seul, par une fonction réservée à la clé de service (huit photos au plus : déclencheur) | aucune |
| `restaurant_photos` | Modifier | authenticated | Restaurant modifiable par l'appelant, ou `restaurants:moderate` ; colonnes `position`, `is_primary`, `alt_text` | `restaurant_photos_update_owner_or_moderator` |
| `restaurant_photos` | Supprimer | authenticated | Restaurant modifiable par l'appelant, ou `restaurants:moderate` | `restaurant_photos_delete_owner_or_moderator` |
| `restaurants` | Lire | authenticated | Propriétaire, ou l'une des permissions `restaurants:read_all`, `moderate`, `activate`, `suspend`, `deactivate`, `delete` | `restaurants_select_own_or_admin` |
| `restaurants` | Créer | authenticated | `owner_id` = identité, compte actif, rôle restaurateur ; brouillon seulement (déclencheur) | `restaurants_insert_own` |
| `restaurants` | Modifier | authenticated | Propriétaire d'un restaurant ni suspendu ni archivé, ou l'une des cinq permissions d'écriture `restaurants:*` ; le déclencheur contrôle le statut (une permission par transition) et le contenu (`restaurants:moderate`) | `restaurants_update_owner_or_admin` |
| `role_permissions` | Lire | authenticated | Rôle superadministrateur | `role_permissions_select_superadmin` |
| `sponsored_restaurants` | Lire | authenticated | Propriétaire du restaurant ou `ads:manage` | `sponsored_restaurants_select_own_or_admin` |
| `subscriptions` | Lire | authenticated | Propriétaire du restaurant, `subscriptions:read_all` ou `subscriptions:manage` | `subscriptions_select_own_or_admin` |
| `subscriptions` | Modifier | authenticated | `subscriptions:manage` ; le déclencheur limite aux colonnes `status` (actif, suspendu, annulé, expiré) et `expires_at` | `subscriptions_update_manager` |
| `user_permissions` | Lire | authenticated | Les siennes, ou `permissions:grant` (réservée) | `user_permissions_select_own_or_grantor` |
| `user_permissions` | Créer | authenticated | `permissions:grant` (réservée) ; une permission réservée n'est jamais accordée (déclencheur) | `user_permissions_insert_grantor` |
| `user_permissions` | Supprimer | authenticated | `permissions:grant` (réservée) | `user_permissions_delete_grantor` |
| `user_roles` | Lire | authenticated | Ses rôles, `users:read` ou `roles:manage` | `user_roles_select_own_or_admin` |
| `user_roles` | Créer | authenticated | `roles:manage` (réservée) ; le rôle `visitor` n'est attribué à personne | `user_roles_insert_roles_manage` |
| `user_roles` | Supprimer | authenticated | `roles:manage` (réservée) ; le dernier superadministrateur est protégé (déclencheur) | `user_roles_delete_roles_manage` |
| `webhook_events` | Lire | authenticated | `webhooks:read` (réservée) | `webhook_events_select_webhooks_read` |

Les tables sans aucune politique d'écriture ne sont écrites que par le serveur : `payments`, `payment_transactions`, `refunds`, `webhook_events`, `sponsored_restaurants`, `audit_logs`, `permissions` et `role_permissions` (modifiées par migration seulement). Des politiques d'écriture existent pour les autres tables, mais certaines opérations restent réservées au serveur : création et suppression des profils, des abonnements, des notifications et des catégories de menu, suppression d'un restaurant, d'un pays ou d'une devise, d'un tarif.

#### Privilèges de colonnes

| Table | Colonnes ouvertes à l'écriture | Colonnes jamais ouvertes |
| --- | --- | --- |
| `restaurants` | Création : identité, localisation, contact, `primary_locale`, `owner_id` (imposé par la politique). Modification : les mêmes sans `owner_id`, plus `status` (contrôlé par permission) | `is_publicly_visible`, `published_at`, `archived_at`, dates de modération, `location` |
| `profiles` | `full_name`, `phone`, `preferred_locale`, `is_active` (contrôlé par permission) | `id`, `email`, dates |
| `restaurant_photos` | Création : aucune (le serveur seul enregistre la photo, constat F7). Modification : `position`, `is_primary`, `alt_text` | Chemin, type, dimensions, poids (fichier immuable) |
| `restaurant_menus` | Création et modification des champs de contenu, `category_id` | `restaurant_id` à la modification ; `photo_path` et `thumbnail_path` (posés ou retirés par le serveur seul, constat F7) |
| `menu_categories` | `start_time`, `end_time`, `is_active` | `restaurant_id`, `kind` ; création et suppression |
| `subscriptions` | `status`, `expires_at` (administrateur autorisé) | Montant, devise, dates de paiement, références, `restaurant_id` |
| `user_roles`, `user_permissions` | Création : identifiant de l'utilisateur et rôle ou permission. Pas de modification | `granted_by` (posé par la base à partir de l'identité) |
| `notifications` | `read_at` | Tout le reste ; création et suppression |
| `advertisements` | Contenu et statut | `created_by` (posé par la base) |
| `pricing_plans` | Création ; modification de `is_active` et `effective_to` | Montant, devise, durée, début : une version ne change jamais |
| `platform_settings` | `value`, `description`, `is_sensitive` | `updated_by` (posé par la base), `key` |
| `payment_transactions` | Aucune écriture ; lecture sans `payload` | `payload` (charge utile brute : permission réservée `webhooks:read`) |

Conséquence pour les clients : un `select *` échoue sur `payment_transactions` (colonne `payload` sans privilège) et, pour le visiteur, sur `advertisements`. Les requêtes listent leurs colonnes, ce qui est de toute façon la règle (légèreté sur réseau faible).

#### Surface publique de lecture

Quatre vues exposées par l'API, en `security_invoker` : `public_restaurants`, `public_restaurant_photos`, `public_menu_categories`, `public_restaurant_menus`. Chacune relit une vue du schéma non exposé `private.visible_*`, qui lit les tables avec les droits de son propriétaire et ne garde que les colonnes publiques et les restaurants **éligibles** : restaurant `active`, `is_publicly_visible`, et abonnement `active` dont `expires_at` est postérieur à l'instant courant (si la tâche planifiée a du retard, un restaurant échu n'est jamais servi). Ni propriétaire, ni statut, ni donnée de modération, ni e-mail n'y figurent. Cette construction en deux couches remplace la vue « `SECURITY DEFINER` » de l'ADR-009 : l'analyseur de Supabase signale toute vue exposée qui n'est pas en `security_invoker` (erreur), et les quatre vues n'en déclenchent aucune.

#### Stockage

Seaux `restaurant-photos` et `menu-photos`, **privés**, créés par la migration `20261119230600` (rien à créer à la main dans un nouvel environnement). Limites au niveau du seau : 5 Mio par fichier, types `image/jpeg`, `image/png` et `image/webp` (SVG refusé). Chemin imposé `{restaurant_id}/{uuid}.{webp|jpg|png}` : la politique d'envoi refuse tout autre nom, sous-dossier ou extension, et le dossier doit être celui d'un restaurant que l'appelant peut modifier. Aucune politique de modification : un fichier est immuable, y compris contre l'écrasement. La lecture publique passe par les politiques (adresses signées ou en-tête d'autorisation), jamais par une adresse publique permanente : un restaurant suspendu ou échu perd ses images publiques sans action supplémentaire. Contrepartie : pas de mise en cache publique par adresse stable ; la mise en cache se fera par adresses signées à durée limitée.

#### Contrôles automatiques

| Fichier | Contenu |
| --- | --- |
| `supabase/tests/database/13-authz-helpers.test.sql` | Fonctions d'aide, suspension immédiate, permission individuelle sans effet hors administrateur, droits d'exécution |
| `14` à `18`, `20`, `21` (`rls-*.test.sql`) | Matrice table × opération × sept identités : profils et rôles, restaurants et vues publiques, menus, abonnements, paiements, administration, audit et notifications |
| `19-rls-storage.test.sql` | Stockage : lecture, envoi, noms refusés, suppression, configuration des seaux |
| `22-rls-posture.test.sql` | Listes figées de ce que chaque rôle peut lire et écrire, colonnes jamais ouvertes, vues, fonctions |
| `23-advisors.test.sql` | Règles des analyseurs de Supabase reproduites en local |
| `tests/supabase/rls-api.test.ts` | Les mêmes garanties par l'API réelle : jetons de connexion, PostgREST et Storage (types, poids, chemins) |
| `scripts/db-lint.mjs` | `supabase db lint` : aucun avertissement sur les schémas `public` et `private` |

#### Décisions d'interprétation et limites

1. **Statut d'un restaurant.** Le restaurateur ne le modifie jamais (prompt 08), contrairement à la matrice de la phase 1 (retrait volontaire, réactivation). Ces opérations passeront par des fonctions serveur dédiées lors de la construction de l'espace restaurateur. Un administrateur change le statut avec la permission de la transition (`activate`, `suspend`, `deactivate`, `delete`).
2. **Écrire implique voir.** Une écriture ciblée par `WHERE` exige que la ligne soit lisible (règle de PostgreSQL) : les permissions d'écriture d'une famille (`restaurants:moderate`, `menus:moderate`, `subscriptions:manage`, `users:suspend`) ouvrent donc aussi la lecture des lignes concernées.
3. **Restaurant suspendu ou archivé : lecture seule pour son propriétaire.** Il ne peut plus remanier la fiche, les photos ni les menus, ni envoyer de fichier ; la modération ne se contourne pas.
4. **Une permission individuelle ne compte que pour un administrateur.** Oubliée sur un compte qui n'est plus administrateur, elle est sans effet. Un compte suspendu n'a plus aucune permission.
5. **Refus silencieux ou erreur.** Une modification ou une suppression qui vise une ligne invisible ne produit aucune erreur : zéro ligne affectée. Une colonne sans privilège, une création refusée par une politique ou un contrôle d'un déclencheur produisent l'erreur `42501`. Pour une permission réservée inconnue du demandeur, le déclencheur de la phase 6 répond `23514` avant la politique : l'accès est refusé dans les deux cas.
6. **Journal d'audit.** Les écritures d'administration faites directement par l'API (statut, rôles, permissions, suspension) ne sont pas journalisées par la base : l'action serveur qui les porte doit écrire dans `audit_logs` (CLAUDE.md, section 5). Un déclencheur d'audit automatique est une amélioration à décider en phase d'administration.
7. **Paramètres de la plateforme.** Un administrateur détenant `settings:manage` gère les paramètres ordinaires ; les paramètres sensibles exigent la permission réservée `settings:manage_sensitive`, donc le superadministrateur (lecture, création, modification et suppression).
8. **Performance.** Les politiques des tables enfants appellent `is_restaurant_owner(restaurant_id)` ligne par ligne ; les requêtes sont toujours filtrées par restaurant. Si une requête sans filtre devenait nécessaire à grande échelle, la forme `restaurant_id in (select id from restaurants where owner_id = ...)` pourra la remplacer.
9. **Analyseurs de Supabase.** Les analyseurs officiels (« advisors ») tournent sur un projet hébergé. Leurs règles sont reproduites en local (`23-advisors.test.sql`) ; à la création de la préproduction, les lancer une fois (Database, Advisors) et corriger toute alerte de niveau erreur.
10. **Suppression directe dans le stockage.** Supabase refuse un `DELETE` SQL direct sur `storage.objects` ; l'API Storage supprime avec le rôle de l'appelant, donc les politiques s'appliquent. Les tests SQL lèvent cette protection pour vérifier les politiques elles-mêmes, et le test par l'API vérifie la suppression réelle.


## 6. Authentification

- Service de connexion reconnu : Supabase Auth, aucune authentification maison.
- Principale : adresse e-mail et mot de passe. Un mot de passe est contrôlé côté serveur : 8 caractères au moins dont une lettre (A à Z) et un chiffre (0 à 9), 72 octets au plus, ni un seul caractère répété, ni un mot de passe courant (règle du prompt 10, qui remplace celle de la phase 9 : 10 caractères sans exigence de lettre ni de chiffre). La même règle est réglée dans Supabase Auth (`minimum_password_length = 8` et `password_requirements = "letters_digits"`).
- Vérification de l'e-mail par un code à six chiffres, avec expiration courte, nombre d'essais limité, renvoi limité et vérification effective côté serveur.
- Récupération du mot de passe (phase 12, section 6.3) : **code à six chiffres** à usage unique et à durée limitée (dix minutes), cinq tentatives par heure et par adresse e-mail, contrôle complémentaire par adresse IP, délai minimal entre deux envois, champ piège, défi Cloudflare Turnstile après des demandes répétées, réponse identique que le compte existe ou non ; à la réussite, toutes les autres sessions sont révoquées, un e-mail de notification est envoyé et l’événement est consigné dans `audit_logs`. Changement depuis « Mon profil » : mot de passe actuel exigé, limite par compte, autres sessions révoquées.
- Les messages d'erreur sont explicites pour l'utilisateur sur les erreurs de saisie (champ manquant, format) mais ne révèlent jamais si un compte existe.
- Côté serveur, l'identité est établie par `auth.getUser()` (jamais par `getSession()` seul), qui interroge le service d'authentification.
- Un service d'envoi d'e-mails dédié (SMTP) est obligatoire avant toute ouverture : le service intégré de Supabase est limité à très peu de messages par heure et n’est destiné qu’aux essais.

### 6.1. Inscription et vérification de l’adresse e-mail (phase 10)

Parcours : `/{langue}/signup` (action `signUpAction`), puis `/{langue}/verify-email` (actions `verifyEmailAction` et `resendCodeAction`), puis `/{langue}/dashboard`. Code dans `src/features/auth`.

- **Validation : le serveur fait référence.** Le schéma Zod `schemas/sign-up.ts` est strict : tout champ inconnu, dont `role`, est refusé. Le navigateur applique les mêmes règles pour le confort (`services/client-rules.ts`, sans Zod ; les règles de mot de passe et de téléphone sont dans `src/lib/validation/password-rules.ts` et `phone-rules.ts`, partagées avec le serveur) ; un test compare les deux sur une même table de cas.
- **Profil et rôle créés dans la même transaction que le compte.** La gâchette `private.handle_new_user` (migration `20261120090000_handle_new_user.sql`) s’exécute après chaque insertion dans `auth.users` : `SECURITY DEFINER`, `search_path` vide, aucun `EXECUTE` pour `PUBLIC`, `anon` ni `authenticated`. Elle **revalide** le nom (texte de 1 à 120 caractères, sans caractère de contrôle), le téléphone (facultatif, E.164) et l’adresse e-mail, crée le profil puis le rôle **`restaurateur` écrit en dur** : un rôle présent dans `raw_user_meta_data` ou `raw_app_meta_data` est ignoré. Toute erreur annule l’inscription entière (aucun compte sans profil ni sans rôle) ; ses messages ne contiennent aucune donnée personnelle (le détail d’une violation de contrainte de PostgreSQL reproduirait nom et e-mail dans les journaux de la base). Tests : `supabase/tests/database/24-signup-trigger.test.sql`.
- **Vérification en cours : un cookie signé.** `nearesto_pending_verification` contient l’adresse e-mail et l’heure du dernier envoi, signés par HMAC-SHA256 (`SECURITY_HMAC_KEY`, préfixe de domaine), `httpOnly`, `SameSite=Lax`, `Secure` hors local, 24 heures. L’adresse à vérifier **ne vient jamais du navigateur** : on ne peut ni deviner le code d’une adresse qui n’est pas la sienne, ni en faire renvoyer un. Le cookie permet de reprendre la vérification après fermeture de la page, de dire « code expiré » plutôt que « code incorrect » (le service d’authentification répond la même erreur `otp_expired` dans les deux cas) et d’imposer le délai de 60 secondes avant un renvoi.
- **Limites** (toutes en repli fermé, voir la section 9) :

  | Action | Par adresse IP | Par adresse e-mail (toutes IP) |
  | --- | --- | --- |
  | Inscription | 10 par heure | 5 par heure |
  | Vérification du code | 30 par 10 minutes | **5 essais par 10 minutes** : le sixième est refusé même avec le bon code |
  | Renvoi du code | 10 par heure | 1 par minute, **et délai de 60 secondes imposé par le serveur** depuis l’heure d’envoi du cookie |

- **Aucune révélation de l’existence d’un compte.** Pour une adresse déjà vérifiée, le service répond comme pour une nouvelle inscription, sans erreur ni session : il faut pour cela que la confirmation de l'adresse **et** celle du téléphone soient exigées (« Confirm email » et « Confirm phone »), même si l'inscription par téléphone reste fermée. Sans cela, un appel direct au service, avec la clé publique, répond `user_already_exists` (constat F4 de la campagne d'attaque ; l'action traite encore ce code comme une réussite). Même résultat, même cookie, même page de vérification. Le renvoi d’un code pour une adresse inconnue ou déjà vérifiée ne produit ni erreur ni message. La page de vérification propose à tous la connexion et « mot de passe oublié » (voie de récupération). **Limite connue** : un compte non vérifié qui recommence reçoit un nouveau code, mais le service conserve le mot de passe et les métadonnées de la **première** tentative ; en cas d’oubli, « mot de passe oublié ». Tests : `tests/supabase/auth-hardening.test.ts`, `tests/security/auth-config.test.ts`.
- **Pas de donnée personnelle dans les journaux ni l’audit.** Les erreurs du service d’authentification sont réduites à leur statut et leur code avant d’être journalisées (leur message peut citer l’adresse). L’audit reçoit `user.signup_requested` et `user.email_verified` (identifiant du compte pour la seconde, adresse IP condensée, rien de personnel). Tests : `src/features/auth/__tests__/actions.test.ts` (contrôle des journaux après chaque test) et `tests/e2e/auth-logs.spec.ts` (journal du vrai serveur et table `audit_logs`).
- **Téléphone avec indicatif.** Le champ est une liste déroulante de pays (indicatif) puis le numéro. La liste est **lue dans la table `countries`** au chargement de la page, avec un client Supabase public sans cookie (`src/lib/supabase/public.ts`, politique `select` de `anon`) : la page reste statique et est régénérée toutes les heures (`revalidate = 3600`). Tous les pays de la table sont proposés (ouverts ou non au lancement : le téléphone d’un restaurateur peut être celui de n’importe quel pays), triés par nom dans la langue de la page ; aucun indicatif n’est écrit dans le code. Le navigateur envoie un numéro **complet** (« + », indicatif, numéro) : le schéma du serveur, la gâchette et la table `profiles` sont inchangés (E.164). Un numéro tapé déjà au format international (« + » ou « 00 ») est accepté sans choisir de pays. La lecture est **mise en cache** par le cache de données de Next.js (`unstable_cache`, clé `auth-dial-codes`, une heure, étiquette `countries` pour une invalidation à la demande ; aucune dépendance ajoutée, la fonction est fournie par `next`) : l’action d’inscription pose un cookie, donc Next.js refait le rendu de la page d’inscription **dans la requête de l’action** ; sans cache, ce rendu relisait la table et une lecture lente faisait échouer l’inscription alors que le compte était créé (défaut constaté le 20/11/2026). Avec le cache, après une première lecture réussie, ni ce rendu ni la régénération horaire ne dépendent plus de la base (une entrée périmée est servie pendant qu’une lecture neuve se fait en arrière-plan, et une lecture en échec n’est jamais mémorisée ; une ligne inattendue est refusée avant d’entrer dans le cache). La lecture est abandonnée après 5 secondes à l’exécution (une page ne reste jamais suspendue à la base) et après 30 secondes à la construction, où personne n’attend : sur un poste chargé, les cinq lectures d’un build ont dépassé 5 secondes et les pages ont été construites sans liste (constaté le 20/11/2026). Si la lecture des pays échoue (base injoignable, délai dépassé, ligne inattendue) et qu’aucune entrée n’est en cache, l’incident est journalisé (`dial_codes_unavailable`), puis : à la construction (intégration continue sans base), en développement et dans les tests, la liste est vide et le champ se replie sur un numéro libre tapé avec son « + » ; **en production, à l’exécution, l’erreur est relancée** : la régénération horaire échoue, Next.js continue de servir la page précédente (complète) et retente à la requête suivante. Sans cela, une lecture ratée au moment de la régénération publiait une liste vide pour tous les visiteurs pendant une heure (défaut constaté le 20/11/2026 en relançant les parcours sur un poste chargé : un serveur de longue durée servait la page sans liste). L’inscription ne dépend jamais de cette lecture : le champ libre reste utilisable. Tests : `list-dial-codes.test.ts`, `client-phone-rules.test.ts`, `PhoneInput.test.tsx`, `SignUpForm.test.tsx` et un parcours Playwright qui choisit le Sénégal et vérifie le profil.
- **Un seul envoi.** Verrou posé de façon synchrone contre le double clic ; bouton d’envoi inactif tant que la page n’est pas hydratée (`useIsHydrated`) et `method="post"` : un envoi natif du navigateur ne placerait jamais le mot de passe dans l’adresse. Perte de connexion : message clair, saisie conservée.
- **Tests de parcours.** Chaque test Playwright a sa propre adresse IP : le serveur de test (`scripts/e2e-server.mjs`) lit `x-vercel-forwarded-for` quand `E2E_TRUST_IP_HEADER=1` **et** `APP_ENV=local` (`src/lib/security/client-ip.ts`) ; en préproduction et en production la variable est sans effet. Sans cela, tous les tests partageraient l’adresse « unknown » et épuiseraient la limite d’inscriptions par heure.

### 6.2. Connexion, déconnexion et profil (phase 11)

Parcours : `/{langue}/login` (action `signInAction`), `/{langue}/dashboard` (tableau de bord), `/{langue}/dashboard/profile` (« Mon profil », action `updateProfileAction`) et la déconnexion (`signOutAction`). Code : `src/features/auth` (connexion, déconnexion), `src/features/profile` (profil) et `src/lib/security` (session, adresse de retour, garde de page).

- **Connexion par le serveur.** `signInAction` (enveloppée par `safeAction`, accès public déclaré) appelle `signInWithPassword` avec le client Supabase du serveur : les cookies de session sont posés par le serveur, jamais par le navigateur. Le schéma Zod `schemas/sign-in.ts` est strict : e-mail, mot de passe (1 à 256 caractères : la règle de solidité ne s’applique qu’à la création d’un mot de passe, et un ancien mot de passe doit pouvoir servir), langue, adresse de retour facultative (200 caractères au plus) ; tout autre champ est refusé. Issues normales de l’action : `signed_in`, `invalid_credentials`, `email_not_confirmed`, `suspended`. Une panne du service d’authentification est une erreur générique, sans détail.
- **Force brute** (en repli fermé, section 9). Cinq tentatives par 15 minutes et par couple « adresse e-mail + adresse IP » (règle `login`, clé condensée par HMAC), plus 30 tentatives par 15 minutes par adresse IP seule, tous comptes confondus (règle `loginByIp`, large pour les réseaux mobiles partagés). **La sixième tentative du couple est refusée même avec le bon mot de passe**, avec le temps d’attente restant (« Trop de tentatives. Réessayez dans N min. »). Les tentatives réussies comptent aussi : le décompte ne dépend pas de la réponse, que l’attaquant ne doit pas pouvoir lire avant de décider d’insister. C’est plus strict que la ligne « 5 échecs » de l’ADR-007 (décision de la phase 11). Conséquence : un utilisateur qui se connecte six fois en 15 minutes depuis la même adresse doit attendre. Le blocage est éprouvé dans un vrai navigateur ; le déblocage après 15 minutes l’est par un test à horloge simulée (un parcours ne peut pas attendre 15 minutes).
- **Aucune révélation de l’existence d’un compte.** Adresse inconnue et mot de passe incorrect donnent la même issue (`invalid_credentials`), le même message et le même décompte de tentatives ; l’adresse saisie est conservée dans le champ, le mot de passe est vidé. **Limite connue :** la durée de réponse n’est pas égalisée entre les deux cas, et l’écart éventuel du service d’authentification n’a pas été mesuré ; il sera examiné avec les essais d’attaque de la phase 12. La limite de 30 tentatives par adresse IP et par 15 minutes borne déjà le débit d’une énumération d’adresses.
- **Adresse e-mail pas encore vérifiée.** Le service répond `email_not_confirmed` **seulement avec le bon mot de passe** (vérifié sur la pile locale le 21/11/2026 : un mauvais mot de passe sur un compte non vérifié, comme un compte inconnu, donne `invalid_credentials`). L’action écrit alors le cookie signé de la vérification en cours (l’adresse ne vient jamais du navigateur ; l’heure d’envoi est reculée pour que le renvoi du code soit proposé tout de suite) et la page ouvre la vérification, avec un message adapté (`auth.verify.introFromLogin`).
- **Compte suspendu.** Mot de passe correct mais profil inactif : la connexion est refusée, aucune session ne reste ouverte (cookies retirés, aucun suivi d’activité) et la page affiche un message dédié. Un compte suspendu **pendant** sa session est refusé à la requête suivante par la garde `requireUser` (test de parcours).
- **Adresse de retour : liste blanche, jamais de redirection ouverte.** `resolveReturnTo` (`src/lib/security/return-to.ts`) n’accepte qu’un chemin interne : il commence par `/`, ne contient que `A-Z a-z 0-9 . _ ~ / -` (donc ni `:`, ni `\`, ni `%`, ni `?`, ni `#`, ni espace), compte 200 caractères au plus, n’a aucun segment vide, `.` ou `..` (donc ni `//` ni remontée d’arborescence), commence par une langue connue puis par un espace privé connu (`dashboard`, `admin`), et ses autres segments sont sobres. Tout le reste donne le tableau de bord de la langue. La destination est calculée par le serveur et renvoyée dans le résultat de l’action : le navigateur la suit par une navigation complète, sans jamais recopier une adresse reçue. La même fonction valide le chemin que le proxy et les gardes placent dans `returnTo`. Tests : `return-to.test.ts` (liste d’attaques), `sign-in-actions.test.ts` et six adresses piégées dans un vrai navigateur (`//evil.example/fr/dashboard`, `https://evil.example`, `javascript:alert(1)`, `/fr/dashboard/../login`, `/\evil.example`, `http://localhost:3100@evil.example/`) : aucune n’emmène ailleurs que sur le tableau de bord.
- **Protection des espaces privés, en trois couches.** (1) Le proxy (`src/proxy.ts`) : sans cookie de session, redirection immédiate vers `/{langue}/login?returnTo=…` sans appel réseau ; avec un cookie, `auth.getUser()`, rafraîchissement des cookies, politique d’expiration (section 8), `Cache-Control: private, no-store` et CSP à nonce. (2) Le gabarit `(dashboard)/layout.tsx` appelle `requireUserOrRedirect` (`src/lib/security/page-guard.ts`) : la garde `requireUser` s’exécute à chaque rendu privé, et toute `UnauthenticatedError` devient une redirection vers la connexion ; une erreur de droit (compte suspendu) remonte à la page d’erreur au lieu de boucler. (3) Chaque action serveur et chaque route déclare son accès (`safeAction`, `safeRoute`). Le proxy n’est qu’un complément : le retirer ne donnerait accès à rien.
- **Pages de connexion et d’inscription.** Un visiteur qui a une session valable (service d’authentification **et** politique d’expiration) est renvoyé vers son tableau de bord. Un visiteur anonyme n’est pas touché : les deux pages restent statiques (aucun cookie posé, aucun appel réseau dans le proxy, test de parcours) et ne sont pas `force-dynamic`. Elles traversent le proxy (une invocation légère par requête) : c’est le prix de la redirection d’un visiteur déjà connecté.
- **Déconnexion.** `signOutAction` (accès public déclaré : on doit toujours pouvoir se déconnecter, même avec une session expirée) révoque la session de **ce** navigateur auprès du service (portée locale : le jeton de rafraîchissement ne sert plus), puis supprime les cookies de Supabase et le suivi d’activité, **même si le service est injoignable** (l’incident est journalisé, `sign_out_revocation_failed`). Les autres appareils du titulaire restent connectés (la déconnexion de toutes les sessions est réservée au changement de mot de passe, section 8). Après la réponse, le navigateur charge la page de connexion par une **navigation complète** : le cache de navigation du navigateur est vidé et le bouton « retour » n’affiche plus de page privée (celles-ci sont aussi servies sans cache).
- **« Mon profil ».** `updateProfileAction` (accès `user`) : nom, téléphone (facultatif, avec indicatif comme à l’inscription, envoyé complet en E.164) et langue préférée. Le schéma Zod (`src/features/profile/schemas/profile.ts`) est strict et réutilise les règles partagées avec l’inscription (`src/lib/validation/profile-fields.ts` : une seule définition) ; tout champ `id`, `userId`, `email`, `isActive` ou `role` est refusé. **Un utilisateur ne modifie que son propre profil, vérifié deux fois :** par le serveur (l’identifiant visé est celui de la session, jamais une valeur du navigateur) et par la base (politique RLS `profiles_update_own_or_suspend`, privilèges de colonnes limités au nom, au téléphone, à la langue et à l’état, gâchette `profiles_guard_client_update`). L’écriture passe par le client de l’utilisateur, jamais par la clé de service ; si la base ne modifie aucune ligne (compte suspendu), la réponse est « introuvable ». L’adresse e-mail est affichée en lecture seule : son changement n’est pas proposé dans cette phase, et exigera une ré-authentification récente (section 8).
- **Audit et journaux.** Entrées de `audit_logs` (section 10) : `user.signed_in` (acteur, rôle le plus élevé, adresse IP condensée), `user.signed_out`, `user.login_failed_repeatedly` et `profile.update`. Les échecs répétés ne sont consignés **qu’une fois** par fenêtre et par couple (au dernier échec autorisé : les tentatives bloquées n’ajoutent rien, un attaquant qui insiste ne remplit pas la table) et le compte visé n’y est désigné que par une **empreinte HMAC** de son adresse (`subjectHash`, préfixe de domaine `login-subject:`), jamais par l’adresse. Aucune adresse e-mail, aucun mot de passe, aucun nom ni téléphone dans les journaux ni dans l’audit.
- **Tests.** Unitaires : `sign-in-schema.test.ts`, `sign-in-actions.test.ts` (limites, issues, audit, journaux), `return-to.test.ts`, `session-activity.test.ts`, `page-guard.test.ts`, `guards.test.ts`, `proxy.test.ts` et `proxy-sessions.test.ts`, formulaires (`LoginForm`, `SignOutButton`, `ProfileForm`), schéma et action du profil. Base de données : `supabase/tests/database/25-profile-self-service.test.sql` (19 assertions) et `tests/supabase/profile-self-service.test.ts` (15 tests avec de vrais jetons). Parcours Playwright : `tests/e2e/auth-login.spec.ts` (connexion, blocage, espaces privés, adresse de retour, déconnexion, expiration, parcours complet), `tests/e2e/profile.spec.ts` (profil, requête rejouée avec l’identifiant d’un autre compte), `tests/e2e/auth-logs.spec.ts` (journaux et audit), accessibilité et console dans `auth-a11y.spec.ts` et `csp-console.spec.ts`.

### 6.3. Récupération et modification du mot de passe (phase 12)

Parcours : `/{langue}/forgot-password` (action `requestPasswordResetAction`), puis `/{langue}/reset-password` (actions `verifyResetCodeAction` puis `resetPasswordAction`) ; depuis « Mon profil », `changePasswordAction`. Code : `src/features/auth` (actions, schémas `schemas/password-reset.ts`, services, composants), `src/lib/security` (`signed-value.ts`, `turnstile.ts`) et `src/components/ui/TurnstileChallenge.tsx`.

- **Choix : un code à six chiffres, pas un lien.** Raisons : (1) **cohérence** avec l’inscription : même modèle d’e-mail Supabase (`{{ .Token }}`, `supabase/templates/recovery.html`, rédigé sans lien depuis la phase 9), mêmes durées (six chiffres, dix minutes), même champ (`OtpInput`), mêmes protections et mêmes tests ; (2) **aucune adresse de redirection** : `resetPasswordForEmail` est appelé sans `redirectTo`, donc aucune URL n’est construite, ni à partir d’une entrée de l’utilisateur ni autrement (la règle « `NEXT_PUBLIC_SITE_URL` contre une liste blanche » ne s’applique qu’à un lien ; elle s’appliquerait, avec `additional_redirect_urls`, le jour où un lien serait ajouté) ; (3) les **analyseurs de liens** des messageries (anti-hameçonnage) ouvrent les liens à usage unique et les consomment avant le destinataire : avec un lien, « déjà utilisé » apparaîtrait à tort ; (4) l’utilisateur saisit le code **sur notre page**, dont il voit l’adresse, au lieu de cliquer sur un lien. Inconvénients assumés : six chiffres à saisir (champ à remplissage automatique `one-time-code` et collage accepté) et un code qui se saisit dans le navigateur qui a fait la demande (cookie signé). La force brute (un million de combinaisons) est bornée par **cinq essais par dix minutes et par adresse** : au plus 5 chances sur 1 000 000 par fenêtre, dans un code valable dix minutes (menace M7).
- **Deux temps, sur une seule page.** (1) Le code est vérifié (`verifyOtp`, type `recovery`, côté serveur) ; (2) le nouveau mot de passe est choisi (`updateUser`). Séparer les deux évite de perdre un code valable sur une faute de saisie : « trop faible » ou « identique à l’ancien » se corrigent sans redemander de code. Chaque étape ne s’ouvre qu’après la précédente ; la page décide de l’étape d’après les cookies signés (`services/reset-view.ts`) : recharger la page reprend là où l’on en était, et **sans demande en cours la page n’ouvre aucun formulaire** (« Demande introuvable »).
- **Deux cookies signés** (`password-reset-state.ts`, HMAC-SHA256 par `SECURITY_HMAC_KEY`, préfixe de domaine propre à chaque cookie, `httpOnly`, `SameSite=Lax`, `Secure` hors local) : `nearesto_pending_reset` (adresse et heure de la demande, une heure : posé à **chaque** demande, que le compte existe ou non) et `nearesto_reset_verified` (identifiant du compte, heure de la vérification et jetons de la session du code, **dix minutes** : posé seulement après un code valable, retiré à la réussite). L’adresse à vérifier **ne vient jamais du navigateur** après la demande, et un champ `email` ou `userId` dans l’entrée est refusé par le schéma strict.
- **Aucune session dans le navigateur avant le choix du mot de passe.** Un code valable ouvre une session auprès du service d’authentification (c’est ce qui permet `updateUser`), mais ses jetons restent dans le cookie signé `nearesto_reset_verified` : le navigateur n’a **aucun cookie de session de Supabase** et aucun suivi d’activité (section 8). Pourquoi : une session sans suivi d’activité est fermée par le proxy dès qu’une page privée est demandée, **y compris par le simple préchargement d’un lien de l’en-tête** (`/dashboard`), ce qui fermait la session dont l’étape suivante avait besoin (défaut constaté en test de parcours le 21/11/2026, corrigé). Le choix du mot de passe rejoue ces jetons sur un client Supabase **éphémère** (le service vérifie que la session existe toujours et appartient au compte du cookie), change le mot de passe, révoque les autres sessions, **puis seulement** ouvre la session du navigateur et son suivi d’activité (le navigateur est alors connecté : une étape de moins pour l’utilisateur). Conséquences voulues : (1) un échec (« mot de passe trop faible ») ne laisse rien dans le navigateur que le proxy pourrait fermer ; (2) une réinitialisation abandonnée ne laisse aucune session utilisable dans le navigateur (le cookie vaut dix minutes) ; (3) un utilisateur **connecté** n’a pas ce cookie : il ne peut changer son mot de passe par cette page ni sans code ni sans connaître l’ancien (voir « Mon profil » ci-dessous). Le cookie porte des jetons : il est signé, `httpOnly`, limité à 3 800 caractères et jamais journalisé.
- **Aucune révélation de l’existence d’un compte.** La réponse à la demande est la même, dans son contenu **et dans sa durée**, que le compte existe ou non : (a) le service d’authentification ne répond ni erreur ni message distinct (vérifié sur la pile locale le 21/11/2026) ; (b) le cookie signé est posé dans tous les cas, donc la page de saisie du code s’ouvre dans tous les cas avec la même phrase (« si un compte existe… », adresse partiellement masquée) ; (c) **mesure du 21/11/2026** : l’appel au service dure en médiane 36 ms pour un compte existant (envoi de l’e-mail) contre 7 ms pour un compte inconnu, un écart de 1 à 5 qu’on lit à distance ; l’appel est donc fait **après** la réponse (`after` de Next.js, client Supabase éphémère sans cookie) et ses erreurs ne sont que journalisées ; (d) l’erreur `over_email_send_rate_limit` du service (second envoi trop proche), qui ne se produit que pour un compte existant, n’est jamais montrée. Le compte suspendu n’est révélé qu’à qui détient un code valable. **Limite assumée** : un envoi qui échoue (panne du service) reste invisible pour l’utilisateur ; l’échec est journalisé (`password_reset_email_not_sent`, à superviser) et une erreur passagère (5xx, délai dépassé) est retentée une fois.
- **Limites** (toutes en repli fermé, section 9) :

  | Action | Par adresse IP | Par adresse e-mail (toutes IP) |
  | --- | --- | --- |
  | Demande d’un code | 20 par heure (arrière-plan, tous comptes confondus) | **5 tentatives par heure** : la sixième est refusée avec le temps d’attente ; **délai minimal entre deux envois** de 60 secondes (réglable, `PASSWORD_RESET_MIN_INTERVAL_SECONDS`) |
  | Vérification du code | 30 par 10 minutes (partagées avec le choix du mot de passe) | **5 essais par 10 minutes** : le sixième est refusé même avec le bon code |
  | Changement depuis « Mon profil » | 60 écritures par minute (règle générale) | **5 essais par 15 minutes et par compte** (chaque essai contrôle le mot de passe actuel) |

  **Toute soumission du formulaire de demande compte parmi les cinq tentatives**, y compris celle que le serveur renvoie vers le défi et celle refusée « trop tôt » : un robot ne gagne rien à faire refuser ses demandes. Effet pour l’utilisateur : **trois codes par heure** par le parcours normal (deux sans défi, un avec) ; la sixième tentative de l’heure est bloquée, sans défi inutile.
- **Défi Cloudflare Turnstile, seulement après des demandes répétées.** À partir de la **troisième tentative de l’heure** pour une adresse, ou de la sixième pour une adresse IP (cinq demandes de l’heure consommées, quelles que soient les adresses visées : la signature d’un robot qui fait envoyer des codes à beaucoup de boîtes), le serveur répond « défi requis » avec la clé du widget ; le navigateur charge **alors seulement** le script de Cloudflare (chargement différé : `TurnstileChallenge`, rendu explicite), puis renvoie la demande **tout seul** avec le jeton. Le serveur **valide le jeton auprès de Cloudflare** (`siteverify`, `src/lib/security/turnstile.ts`) ; un jeton faux, expiré ou déjà utilisé donne un nouveau défi ; Cloudflare injoignable ou clé secrète refusée donne une erreur générique, **jamais un laissez-passer**. **Écart avec la phrase « Supabase Auth prend en charge Turnstile » du prompt :** la protection CAPTCHA de Supabase est un interrupteur du **projet** (documentation Supabase, « Auth CAPTCHA » : elle protège ses formulaires de connexion, d’inscription et de réinitialisation) ; la documentation ne décrit aucun déclenchement conditionnel par demande, et le jeton se transmet dans les options de chaque appel (`captchaToken`). Or le défi ne doit apparaître qu’après des demandes répétées, pour ne pas alourdir le parcours normal. Le défi est donc décidé et validé par l’application, et la protection CAPTCHA de Supabase reste désactivée. **Écart avec M4** (« pas de CAPTCHA ») : le prompt 12 prévoit expressément ce défi, limité à cette page, après des demandes répétées ; la recherche publique n’en a toujours pas. Les clés (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) sont facultatives et vont ensemble ; **sans elles, aucun défi n’est exigé** et un avertissement est journalisé hors du poste local (`turnstile_not_configured`) : les limites de débit restent actives. **Politique de contenu** : la page `forgot-password` a sa propre CSP statique qui autorise `https://challenges.cloudflare.com` pour `script-src` et `frame-src` (documentation Cloudflare, « Content Security Policy »), et aucune autre page ne l’autorise (une seule CSP par page : la règle des pages publiques l’exclut).
- **Champ piège (« honeypot »).** Un champ `website` invisible (hors écran, `aria-hidden`, hors de l’ordre de tabulation, sans saisie automatique) que seul un robot remplit. Rempli : **réponse uniforme** (même réponse, même page, même cookie), **aucun e-mail**, aucune tentative de l’adresse consommée (un robot ne peut pas user les tentatives d’une victime), événement `password_reset_honeypot` journalisé sans adresse ni valeur. La limite de 20 demandes par heure et par adresse IP s’applique toujours.
- **Après la réussite du choix du mot de passe :** toutes les **autres** sessions du compte sont révoquées (`signOut` de portée `others`, retenté trois fois, `revoke-sessions.ts` ; le service local le fait déjà de lui-même quand le mot de passe change, vérifié le 21/11/2026, mais l’application ne dépend pas de ce comportement d’une version) ; un jeton d’une session révoquée est refusé tout de suite par `auth.getUser()` (« Session from session_id claim in JWT does not exist »), pas à son expiration. Un échec persistant de la révocation est journalisé (`session_revocation_failed`, niveau erreur, à superviser) sans annuler le changement. Le suivi d’activité s’ouvre pour ce navigateur ; le cookie « code vérifié » est retiré (usage unique).
- **E-mail de notification.** Envoyé par le service d’authentification lui-même à chaque changement de mot de passe, **réinitialisation comme « Mon profil »** (`[auth.email.notification.password_changed]` de `supabase/config.toml`, modèle `supabase/templates/password_changed_notification.html`, objet « Votre mot de passe Voiresto a été modifié » ; vérifié sur la pile locale). Aucun envoi depuis l’application. **À activer aussi dans le tableau de bord de chaque projet hébergé** (Authentication, Email, « Security notifications », voir [runbooks/email.md](runbooks/email.md)) : sans cela, l’écran de confirmation promettrait un message qui ne partirait pas.
- **Code à usage unique et durée limitée.** Le code vaut dix minutes (`otp_expiry = 600`) et est consommé par la vérification (réutilisé, il répond `otp_expired`, comme un code faux ou expiré : le service ne distingue pas). L’application distingue « expiré » grâce à l’heure de la demande (cookie signé) ; « déjà utilisé » ne se distingue pas de « incorrect » : le message dit « incorrect ou déjà utilisé ». Messages traduits dans les cinq langues : code expiré, incorrect ou déjà utilisé, mot de passe trop faible, identique à l’ancien, trop de tentatives (avec le temps d’attente), compte suspendu, demande introuvable.
- **Compte dont l’adresse n’était pas vérifiée.** La récupération fonctionne et **confirme l’adresse** (le service la confirme à la vérification du code : vérifié le 21/11/2026) : celui qui lit le code prouve qu’il lit la boîte.
- **Modification depuis « Mon profil »** (`changePasswordAction`, accès `user`). Le mot de passe **actuel** est exigé : contrôlé par une connexion avec un client Supabase **éphémère** (`src/lib/supabase/stateless.ts` : aucun cookie, aucune session partagée), dont la session est révoquée aussitôt ; l’adresse est celle du compte lue auprès du service, jamais celle du navigateur. Cinq essais par quinze minutes et par compte (le sixième est refusé même avec le bon mot de passe). Mot de passe actuel faux : erreur de champ (`currentPassword`), **refus consigné** dans l’audit (`user.password_change_failed`, résultat `denied`). Nouveau mot de passe : mêmes règles qu’à l’inscription, **différent de l’ancien** (refusé par le schéma avant tout appel), confirmé. Réussite : les autres sessions sont révoquées, la session courante reste ouverte, les trois champs sont vidés, l’e-mail de notification part. Le réglage `require_current_password` de Supabase n’est pas utilisé : il exempte les sessions ouvertes par un code, et le contrôle de l’application ne dépend pas d’un réglage du projet.
- **Audit et journaux.** `audit_logs` : `user.password_reset_requested` (anonyme, adresse IP condensée), `user.password_reset` (compte concerné), `user.password_changed` (acteur et ressource) et `user.password_change_failed` (refus). **Jamais** d’adresse e-mail, de mot de passe, de code ni de jeton : ni dans l’audit ni dans les journaux du serveur (les erreurs du service sont réduites à leur statut et à leur code). Événements journalisés : `password_reset_honeypot`, `password_reset_email_not_sent`, `password_reset_email_failed`, `turnstile_not_configured`, `session_revocation_failed`, `password_check_session_not_revoked`.
- **Limites connues.** (1) Qui lit la boîte e-mail d’un utilisateur peut réinitialiser son mot de passe : c’est inhérent à toute récupération par e-mail. (2) La limite par adresse permet à un tiers d'**épuiser les cinq tentatives** d’une victime pendant une heure (gêne, sans accès) : même compromis que l’inscription ; le code déjà reçu reste valable dix minutes. (3) Les clés Turnstile n’ont été éprouvées qu’avec les **clés de test publiées par Cloudflare** et un faux service de validation ; il faut créer un widget réel et renseigner les deux clés dans chaque environnement ([runbooks/environments.md](runbooks/environments.md)). (4) Les modèles d’e-mail sont en français uniquement (un modèle par type et par projet chez Supabase).
- **Tests.** Unitaires : `password-reset-schema.test.ts`, `password-reset-state.test.ts`, `signed-value.test.ts`, `turnstile.test.ts`, `password-reset-rate-limit.test.ts`, `request-password-reset.test.ts`, `reset-password-actions.test.ts`, `change-password.test.ts`, `password-errors.test.ts`, `reset-view.test.ts`, `headers-challenge.test.ts`, `password-reset-env.test.ts` et les composants (`ForgotPasswordForm`, `ResetPasswordFlow`, `ChangePasswordForm`, `TurnstileChallenge`). Parcours Playwright : `tests/e2e/auth-password-reset.spec.ts` et `tests/e2e/profile-password.spec.ts` (réponses indiscernables, champ piège, délai minimal, défi, sixième tentative bloquée, cycle complet, code à usage unique, code expiré, cinq essais de code, sessions révoquées, notification, audit, journaux, en-têtes, accessibilité).

## 7. Gestion des secrets

### 7.1. Inventaire

| Secret | Usage | Visibilité |
| --- | --- | --- |
| Clé `service_role` (ou clé secrète équivalente selon le modèle de clés Supabase en vigueur) | Opérations d'administration, webhooks, tâches planifiées | Serveur uniquement, `src/lib/supabase/admin.ts` |
| `CRON_SECRET` | Authentifier les appels des tâches planifiées | Serveur uniquement |
| Secret(s) de webhook du prestataire de paiement | Vérifier les signatures | Serveur uniquement |
| Clés privées d'API de paiement | Créer des sessions de paiement | Serveur uniquement |
| Identifiants SMTP | Envoi des codes de vérification (Supabase Auth, réglés dans le tableau de bord Supabase) **et** des e-mails de notification de l’application (`SMTP_USER` et `SMTP_PASSWORD`, phase 19) | Serveur et Supabase Auth |
| Clé de condensation (HMAC) | Condensés d'IP et clés de limitation | Serveur uniquement |
| Mot de passe de base de données | Migrations, outils | Poste du développeur et CI, jamais dans l'application |
| URL de Supabase et clé publique (`anon` ou clé publiable) | Appels depuis le serveur et, si nécessaire, le navigateur | Publique par conception ; sa sécurité repose sur la RLS |

### 7.2. Règles

- Aucun secret dans le code, les commentaires, les jeux de données ou les tests ; seul `.env.example` (noms de variables, sans valeur réelle) est versionné ; `.env*` est dans `.gitignore`.
- Toutes les variables sont validées au démarrage par un schéma Zod (`src/lib/env`) distinguant variables serveur et variables client ; l'application ne démarre pas, et le build échoue, si une variable est absente ou invalide.
- Les variables secrètes n'ont jamais le préfixe `NEXT_PUBLIC_` ; un contrôle automatique le vérifie.
- Un jeu de variables distinct par environnement ; les secrets de production sont saisis directement dans Vercel, jamais dans le dépôt. **Une seule exception, décidée par le propriétaire (phase 31, le 10/12/2026 puis le 11/12/2026 pour les photos) :** les accès de la sauvegarde nocturne sont saisis dans GitHub, deux pour la base (limités et révocables) et deux pour les photos (clé S3 à accès complet) (section 17.2).
- Test automatique : la sortie du build ne contient ni la clé `service_role`, ni aucun nom de variable secrète.
- Analyse des secrets oubliés : protection native de GitHub contre la publication de secrets (« Secret scanning » et « Push protection » activés le 11/12/2026) et analyse complémentaire dans l'intégration continue ; analyse de l'historique complet avant la mise en ligne.
- Rotation : en cas de soupçon de fuite, immédiatement ; sinon selon un calendrier défini dans le guide d'exploitation (phase 13).
- Aucun secret dans les journaux (section 11).
- **Mise en œuvre (phase 5).** Variables validées par Zod au démarrage (`src/lib/env`, vérifiées par `next.config.ts`) ; clé `service_role` confinée à `src/lib/supabase/admin.ts`, avec import de `server-only` et règle ESLint qui interdit son import (et celui de `env/server.ts`) depuis `components/` et depuis tout fichier « use client » ; test qui scanne le bundle client après le build ; garde-fou `scripts/assert-safe-env.mjs` appelé par tous les scripts de test ; analyse de l'historique complet par `npm run scan:secrets` (intégration continue comprise). Détail et mode d'emploi : [runbooks/environments.md](runbooks/environments.md).

## 8. Gestion des sessions

Politique réalisée en phase 11. Code : `src/lib/security/session-activity.ts` (règles pures et cookie signé), `session-cookie.ts` (lecture, pose et suppression des cookies), `guards.ts` (`requireUser`) et `src/proxy.ts`. La connexion elle-même est décrite à la section 6.2.

### 8.1. Ce que permet l’offre Supabase (vérifié le 21/11/2026)

Source : page « User sessions » de la documentation de Supabase, consultée le 21/11/2026.

| Réglage de Supabase | Disponibilité | Conséquence pour Nearesto |
| --- | --- | --- |
| Durée du jeton d’accès (`jwt_expiry`) | Tous les plans ; une heure par défaut | Retenu : **900 secondes** (3 600 jusqu'au prompt 29) |
| Jeton de rafraîchissement à usage unique (rotation) | Tous les plans | Retenu : rotation activée, tolérance de réutilisation de 10 secondes |
| Durée de vie maximale d’une session (« Time-box ») | **Plan Pro et supérieurs**, réglage du **projet entier** | Indisponible au plan gratuit ; identique pour tous les rôles |
| Inactivité maximale (« Inactivity timeout ») | **Plan Pro et supérieurs**, réglage du **projet entier** | Idem : ne permet pas 7 jours pour un restaurateur et 30 minutes pour un administrateur |
| Une seule session par utilisateur | Plan Pro et supérieurs | Non retenu |

Décision : l’inactivité maximale et la durée absolue demandées (7 jours pour un restaurateur, 30 minutes pour un administrateur, durée absolue réglable) sont appliquées **par l’application**, donc indépendantes du plan et propres à chaque rôle. Les réglages de Supabase restent un renfort possible (8.5) : `timebox` et `inactivity_timeout` restent en commentaire dans `supabase/config.toml`.

### 8.2. Politique appliquée

| Élément | Valeur | Où |
| --- | --- | --- |
| Jeton d’accès | **15 minutes**, renouvelé par le proxy à chaque requête privée. La déconnexion ne l'annule pas pour la lecture et l'écriture des données : un jeton volé reste utilisable 15 minutes au plus (constat F5) | Supabase Auth (`jwt_expiry`), `src/proxy.ts` |
| Jeton de rafraîchissement | À usage unique, avec rotation | Supabase Auth |
| Inactivité maximale d’un restaurateur | **7 jours** | `RESTAURATEUR_IDLE_SECONDS` |
| Inactivité maximale d’un administrateur ou d’un superadministrateur | **30 minutes** | `ADMIN_IDLE_SECONDS` |
| Durée absolue maximale | **30 jours par défaut**, réglable de 1 à 365 jours par `SESSION_MAX_AGE_DAYS` ; comptée depuis la connexion, jamais prolongée par l’activité | `sessionMaxAgeSeconds`, variable validée au démarrage |
| Cookies de session | `httpOnly`, `SameSite=Lax`, `Secure` hors local, chemin `/` | 8.3 |

**Mécanisme.** À l’ouverture d’une session (connexion, ou vérification de l’adresse e-mail), le serveur pose le cookie signé `nearesto_session_activity` : identifiant du compte, heure d’ouverture, heure de la dernière activité et limite d’inactivité du rôle le plus strict **au moment de la connexion**, signés par HMAC-SHA256 (`SECURITY_HMAC_KEY`, préfixe de domaine `session-activity:`, comparaison en temps constant). Sont refusés : une signature fausse, une heure future de plus d’une minute, une dernière activité antérieure à l’ouverture, une clé vide. À chaque requête d’un espace privé, `evaluateSession` rend un verdict :

| Motif de refus | Cas |
| --- | --- |
| `missing` | Cookie absent, illisible ou falsifié (allonger à la main la limite d’inactivité casse la signature) |
| `wrong_user` | Cookie d’un autre compte que celui de la session |
| `idle` | Dernière activité plus ancienne que la limite d’inactivité |
| `max_age` | Session ouverte depuis plus que la durée absolue |
| `role_changed` | La limite d’inactivité des rôles ACTUELS (lus en base) diffère de celle fixée à la connexion (promotion ou rétrogradation) : une reconnexion est exigée, pour que la limite de 30 minutes d’un administrateur s’applique à partir d’une authentification fraîche |

**Deux contrôles complémentaires.** (1) Le proxy, qui n’a pas accès à la base et ne connaît donc pas les rôles, applique la limite inscrite dans le cookie à la connexion et ferme la session avant tout rendu. (2) La garde `requireUser`, qui lit les rôles actuels, refuse la requête par `SessionExpiredError` (sous-classe de `UnauthenticatedError`, avec le motif) : elle seule détecte `role_changed`. La dernière activité est une **fenêtre glissante** renouvelée au plus une fois par minute, **dans la réponse seulement** : elle n’est jamais transmise au rendu de la même requête, pour que la garde juge l’activité telle qu’elle était au début de la requête.

**Expiration.** Le proxy ferme la session (`signOut` local, suppression des cookies de Supabase et d’activité), puis redirige vers `/{langue}/login?returnTo=…&reason=expired` ; la page de connexion affiche « Votre session a expiré » et, après la reconnexion, renvoie vers la page demandée. Tout refus de la garde d’une page privée ajoute aussi `reason=expired` ; le proxy, voyant arriver sur `/login?reason=expired` un visiteur qui a encore une session, **ferme cette session** au lieu de le renvoyer vers son tableau de bord. Sans cette règle, un refus que le proxy ne peut pas prévoir (changement de rôle, lecture refusée) produisait une boucle de redirections entre `/login` et `/dashboard` (défaut constaté par un parcours le 21/11/2026, corrigé et couvert par `proxy-sessions.test.ts` et par le parcours « promu administrateur »). Une adresse venue d’un autre site (`Sec-Fetch-Site: cross-site`) n’a pas cet effet : un lien piégé ne déconnecte personne.

### 8.3. Cookies de session : `httpOnly`

Décision de la phase 11, qui lève l’incertitude du constat de la phase 5 (`@supabase/ssr` 0.12.7 laisse `httpOnly: false` par défaut pour que le client du navigateur puisse lire le cookie) : les cookies de session de Supabase sont posés avec `httpOnly: true`, `SameSite=Lax` et `Secure` dès que `APP_ENV` n’est pas `local` (client serveur `src/lib/supabase/server.ts` et proxy) ; le cookie d’activité suit les mêmes règles.

- **Prix de la décision.** Toute l’authentification passe par des actions serveur : le client Supabase du navigateur (`src/lib/supabase/client.ts`) ne doit **jamais** servir à s’authentifier ni à lire la session (il ne verrait d’ailleurs aucune session). Si le temps réel devenait nécessaire, une action serveur devrait fournir au navigateur un jeton dédié, de courte durée : il n’est pas utilisé en première version (ADR-006).
- **Bénéfice.** Un script injecté dans une page ne peut plus lire le jeton de session (la politique de sécurité des contenus de la section 12 et l’absence de HTML brut réduisent déjà ce risque ; ceci est une couche de plus). Test de parcours : les cookies de session sont `httpOnly` et `SameSite=Lax`, et `document.cookie` n’en montre aucun.
- Les cookies de Supabase sont éventuellement découpés (`sb-<projet>-auth-token`, puis `.0`, `.1`...) : la déconnexion et le proxy les suppriment d’après leur forme.

### 8.4. Autres règles

- Le proxy rafraîchit la session, applique la politique d’expiration et redirige les visiteurs sans session ; il n’autorise rien et n’est jamais l’unique protection d’une route.
- Chaque requête privée appelle `auth.getUser()` (jamais `getSession()` seul) : ce coût réseau supplémentaire est accepté, car il ne concerne que les espaces privés, à trafic faible comparé aux pages publiques. `requireUser` est mémorisée pour la durée d’un rendu (`cache` de React) : le gabarit et la page ne paient l’appel qu’une fois.
- Les pages privées sont servies avec `Cache-Control: private, no-store` : aucune donnée personnelle dans un cache partagé, et aucune page privée ne réapparaît par le bouton « retour » après une déconnexion.
- Déconnexion explicite avec révocation du jeton : section 6.2. **Réalisé en phase 12 :** à la réussite d’une réinitialisation ou d’un changement de mot de passe, toutes les autres sessions du compte sont révoquées (section 6.3) ; le changement depuis « Mon profil » exige le mot de passe actuel. **Reste à réaliser avec les actions sensibles :** la ré-authentification récente pour le changement d’e-mail et les opérations d’administration critiques.

### 8.5. Limites connues

- **Un jeton de rafraîchissement volé contourne la politique de l’application.** L’inactivité et la durée absolue sont suivies dans un cookie qui accompagne la session du navigateur : quelqu’un qui aurait copié le jeton de rafraîchissement et l’utiliserait directement auprès du service d’authentification n’y serait pas soumis. La rotation des jetons détecte l’usage d’un même jeton par deux clients, pas un vol discret suivi d’une utilisation exclusive. La protection complète exige les réglages « Time-box » et « Inactivity timeout » de Supabase, **réservés au plan Pro** et communs à tous les rôles (la limite de 30 minutes des administrateurs resterait appliquée par l’application). À reprendre au choix du plan de production (question ouverte 21).
- **L’activité n’est renouvelée que par les requêtes des espaces privés.** Consulter des pages publiques pendant sept jours sans ouvrir son tableau de bord laisse expirer la session d’un restaurateur ; c’est sans conséquence (une reconnexion suffit).
- **Un administrateur promu ou rétrogradé doit se reconnecter** (`role_changed`).
- **Un navigateur qui n’envoie pas l’en-tête `Sec-Fetch-Site`** pourrait être déconnecté par un lien piégé vers `/login?reason=expired` : une déconnexion forcée, sans aucune autre conséquence.
- Aucune liste des sessions ouvertes ni déconnexion à distance dans cette phase.

## 9. Limitation de débit

La stratégie complète, avec les valeurs initiales et le comportement en cas d'indisponibilité, est décrite dans [architecture.md](architecture.md), ADR-007 : pare-feu de Vercel en périphérie, limiteur applicatif à stockage Upstash Redis, limites natives de Supabase Auth. Les actions couvertes sont la connexion, la récupération du mot de passe, la vérification et le renvoi du code, l'inscription, la recherche publique et le téléversement de fichiers.

**Réalisation (phase 9, `src/lib/security/rate-limit.ts`).**

- **Interface `RateLimiter`** à une seule méthode (`consume`) et deux implémentations : Upstash Redis en préproduction et en production (`rate-limit-upstash.ts`, fenêtre glissante partagée entre les instances) ; mémoire en local et en test (`MemoryRateLimiter`, horloge injectable). Le choix suit `APP_ENV` (`services.ts`).
- **Clé composée** `règle | route | identifiant | adresse IP`, où l'identifiant (e-mail de la saisie ou identifiant d'utilisateur) et l'adresse sont **condensés par HMAC-SHA256** avec `SECURITY_HMAC_KEY` : ni le magasin de limitation, ni les journaux ne contiennent d'e-mail ni d'adresse IP en clair.
- **Adresse IP** : lue UNIQUEMENT dans les en-têtes posés par Vercel (`x-vercel-forwarded-for`, puis `x-real-ip`), et seulement quand le code s'exécute sur Vercel (`VERCEL=1`). `x-forwarded-for`, `forwarded`, `x-client-ip`, `cf-connecting-ip` et `true-client-ip` sont ignorés : un client pourrait les falsifier pour changer d'adresse à chaque requête ou usurper celle d'une victime. Hors Vercel, l'adresse vaut « unknown » (une clé partagée, sans danger en développement). Cette garantie suppose que l'application n'est joignable que par Vercel.
- **Repli si le magasin est indisponible ou lent** (délai de 1,5 s, jamais attendu davantage) : mode **fermé** pour les routes d'authentification, de téléversement et d'écriture (la requête est refusée, 429, `Retry-After` de 30 s) ; mode **ouvert** pour la lecture publique (acceptée, protégée par le cache et le pare-feu). Dans les deux modes l'incident est journalisé (`rate_limit_store_unavailable`, adresse condensée) : une panne du limiteur se supervise.
- **Règles** (`RATE_LIMIT_RULES`) : celles de l'ADR-007 (connexion 5 par 15 minutes, mot de passe oublié 5 par heure, code 5 essais par 10 minutes, renvoi 1 par minute, inscription 10 par heure, téléversement 20 par heure, recherche 60 par minute), plus deux règles génériques d’écriture ; **phase 16** : `searchPages` (pages suivantes de la recherche, 30 par dix minutes, mode ouvert). Calibrées en phase 12 : voir l’ajout ci-dessous.
- **Ajouts de la phase 10 : limites par adresse e-mail.** `safeAction` applique une règle par adresse IP (clé : règle, route, IP condensée). L’inscription, la vérification et le renvoi ajoutent, dans leur traitement, une limite **par adresse e-mail, quelle que soit l’IP** (`enforceEmailRateLimit` : clé composée de la règle, de la route et de l’e-mail condensé, l’adresse IP étant remplacée par une valeur fixe) : cinq inscriptions par heure (`signupByEmail`), cinq essais de code par 10 minutes (`verifyCode`), un renvoi par minute (`resendCode`). Les règles par IP de la vérification (`verifyCodeByIp`, 30 par 10 minutes) et du renvoi (`resendCodeByIp`, 10 par heure) sont plus larges : réseaux mobiles partagés.
- **Ajouts de la phase 11 : la connexion.** `signInAction` applique, par `safeAction`, la règle par adresse IP seule `loginByIp` (30 tentatives par 15 minutes, tous comptes confondus : réseaux mobiles partagés), puis, dans son traitement, la règle `login` par **couple** adresse e-mail + adresse IP condensés par HMAC (5 tentatives par 15 minutes ; `enforceEmailAndIpRateLimit`, qui rend aussi le nombre de tentatives restantes pour l’audit). Le sixième essai du couple est refusé même avec le bon mot de passe, avec le temps d’attente restant, et les tentatives réussies comptent aussi (section 6.2). Repli fermé dans les deux cas. `signOutAction` et `updateProfileAction` utilisent la règle générique d’écriture (`write`).
- **Ajouts de la phase 12 : la récupération du mot de passe.** `requestPasswordResetAction` : règle par adresse IP `passwordResetByIp` (20 par heure, par `safeAction`), puis, dans son traitement, **cinq tentatives par heure et par adresse e-mail** (`passwordReset`, `enforceEmailRateLimit`, qui rend les tentatives restantes : elles décident du défi à partir de la troisième), un **seuil par adresse IP** qui ne bloque jamais (`passwordResetChallengeByIp`, cinq par heure, `checkIpRateLimit` : au-delà, le défi est exigé) et un **délai minimal entre deux envois** (`passwordResetInterval`, une demande par fenêtre de 60 secondes, fenêtre réglée par `PASSWORD_RESET_MIN_INTERVAL_SECONDS`, consommée seulement quand le code part). La vérification du code (`resetCode`, 5 essais par 10 minutes et par adresse, comme `verifyCode` avec un compteur distinct) et le choix du mot de passe partagent `resetCodeByIp` (30 par 10 minutes par IP). Le changement depuis « Mon profil » ajoute `passwordChange` (5 essais par 15 minutes et **par compte**, `enforceUserRateLimit`) à la règle générale d’écriture. Repli fermé partout ; le seuil par IP, en repli, répond « refusé » (le défi est exigé, jamais un laissez-passer).
- Le délai propre à `@upstash/ratelimit` n'est pas utilisé : il accepterait la requête en silence en cas de lenteur, ce qui contredirait le mode fermé.

## 10. Politique d'audit

### 10.1. Événements journalisés dans `audit_logs`

| Domaine | Événements |
| --- | --- |
| Identité | Inscription demandée (`user.signup_requested`), adresse e-mail vérifiée (`user.email_verified`), connexion réussie de tout compte (`user.signed_in`, le rôle le plus élevé est consigné), déconnexion (`user.signed_out`), échecs de connexion répétés (`user.login_failed_repeatedly`, le compte visé n’est désigné que par une empreinte), modification du profil (`profile.update`), demande de code de récupération (`user.password_reset_requested`, anonyme), mot de passe réinitialisé (`user.password_reset`), mot de passe changé depuis le profil (`user.password_changed`), changement refusé pour mot de passe actuel incorrect (`user.password_change_failed`, résultat `denied`), changement d’e-mail, suppression ou anonymisation d'un compte |
| Droits | Attribution ou retrait d'un rôle, octroi ou retrait d'une permission, création d'un administrateur |
| Administration (phase 20) | `role.grant`, `role.revoke`, `permission.grant`, `permission.revoke`, `user.suspend`, `user.reactivate` (par la base) ; `admin.user_status`, `admin.user_role`, `admin.user_permissions` (par l'action, refus compris) ; `user.mfa_enrolled`, `user.mfa_verified`, `user.mfa_refused`, `user.mfa_reset` |
| Restaurants | Création (`restaurant.create`), modification (`restaurant.update`), archivage par le propriétaire (`restaurant.archive`), suppression définitive par le superadministrateur (`restaurant.delete`), suppression d'une photo (`restaurant_photo.delete`), changement de statut (activation, désactivation, suspension), modification des champs sensibles (téléphone, coordonnées, propriétaire : noms des champs seulement), modération |
| Abonnements | Création, prolongation, suspension, annulation, modification manuelle |
| Paiements | Initiation, confirmation, échec, divergence de montant ou de devise, signature invalide, remboursement |
| Tarifs et paramètres | Création et validation d'un tarif, modification d'un paramètre |
| Sécurité | Refus d'autorisation sur une ressource sensible, accès refusé à l'administration, usage de la clé `service_role` hors parcours attendu |
| Exploitation | Exécution et échec d'une tâche planifiée, rotation de secret (saisie manuelle) |

Ne sont pas journalisés : la consultation des pages publiques et les modifications ordinaires de contenu (description, ajout et ordre des photos, menus), pour éviter le bruit et le stockage inutile.

### 10.2. Propriétés exigées

- **Ajout seul :** aucun rôle ne peut modifier ni supprimer une ligne (privilèges retirés et déclencheur de blocage) ; les purges se font uniquement par suppression de partitions anciennes, par procédure d'exploitation.
- **Atomicité :** pour les fonctions SQL sensibles, l'écriture d'audit se fait dans la même transaction que l'opération ; pour les actions applicatives, l'audit est écrit avant la réponse et le refus est lui aussi enregistré.
- **Contenu minimal :** horodatage, acteur, rôle, action, ressource, résultat, identifiant de requête, adresse IP condensée par HMAC et métadonnées à clés autorisées. Jamais d'e-mail, de téléphone, de position précise, de mot de passe ni de jeton.
- **Lecture :** réservée (`audit:read`), jamais d'écriture depuis l'interface.
- **Conservation :** durée à fixer (question ouverte 24). Proposition : douze mois en ligne, puis archivage chiffré.
- **Supervision :** alertes sur les motifs suspects (échecs de signature, divergences de paiement, pics de refus, créations d'administrateurs).
- **Réalisation (phase 9, `src/lib/security/audit.ts`).** `auditLog()` écrit dans `audit_logs` avec la clé de service (aucun client n'y a accès) ; l'entrée est validée (action au format « ressource.verbe », uuid, résultat, empreinte d'adresse de 64 caractères hexadécimaux) ; les états avant et après passent par l'expurgation (jamais d'e-mail, de téléphone, de position précise, de mot de passe ni de jeton) et sont bornés à 32 Ko ; un échec d'écriture est réessayé une fois puis journalisé (`audit_write_failed`, niveau erreur, à superviser), jamais avalé. `safeAction` et `safeRoute` écrivent l'audit des actions déclarées sensibles, **y compris les refus** (`denied`) et les erreurs internes (`error`), et seulement pour des actions déclarées : les entrées invalides et les limites atteintes n'y figurent pas (bruit). Les écritures d'administration faites directement par l'API (phase 8) ne sont pas journalisées par la base : l'action serveur qui les porte doit les déclarer.

## 11. Journalisation applicative

- Journaux structurés par `src/lib/security/logger`, avec niveaux et identifiant de requête.
- Liste blanche de champs ; redaction automatique de toute clé sensible (e-mail, téléphone, mot de passe, jeton, cookie, en-tête d'autorisation, latitude, longitude).
- Aucun corps de requête ni de réponse n'est journalisé.
- Les erreurs détaillées (traces, messages internes) restent dans les journaux du serveur. Le client reçoit un message générique avec une référence de corrélation que l'utilisateur peut communiquer au support.
- **Réalisation (phase 9).** `src/lib/security/logger.ts` écrit une ligne JSON par événement (niveaux `debug`, `info`, `warn`, `error` ; `LOG_LEVEL` optionnel) ; tous les champs passent par `redact` (`redact.ts`), qui expurge par NOM de champ (e-mail, téléphone, mot de passe, jeton, cookie, autorisation, clé d'API, adresse IP, latitude, longitude...) et par FORME de la valeur dans les textes libres (e-mails, jetons JWT et Bearer, clés d'API, numéros de téléphone, couples de coordonnées). Les identifiants de corrélation (`errorId`, `requestId`, `digest`) restent lisibles. Une règle ESLint (`no-console`) interdit tout `console.*` dans `src/` ; le logger est la seule exception (une ligne `console.info` ou `console.error` déjà expurgée, compatible avec tous les environnements d'exécution de Next.js).
- **Corrélation des erreurs.** `src/instrumentation.ts` (`onRequestError`) journalise toute erreur serveur non gérée avec l'empreinte (`digest`) que Next.js attache à l'erreur, dans le champ `errorId` ; la page d'erreur (`src/app/[locale]/error.tsx`, et `global-error.tsx` en dernier recours) affiche la même valeur, traduite, sans aucun détail technique. Pour les actions et les routes, `errorId` est généré par `safeAction` et `safeRoute` (`err_` suivi de 12 caractères hexadécimaux) et écrit avec l'erreur d'origine.

## 12. En-têtes, politique de contenu, origines croisées et CSRF

**Réalisés en phase 9** (`src/lib/security/headers.ts`, `next.config.ts`, `src/proxy.ts`). Vérifiés de bout en bout par `tests/e2e/security-headers.spec.ts` et `tests/e2e/csp-console.spec.ts` (aucune erreur de console ni violation de la CSP sur les pages existantes).

| Mesure | Réalisation |
| --- | --- |
| HTTPS | `Strict-Transport-Security: max-age=31536000; includeSubDomains` sur toutes les réponses ; le préchargement ne se demandera qu'après validation du domaine |
| CSP des pages publiques | En-tête statique de `next.config.ts`, **sans nonce** : voir le compromis ci-dessous. **Exception : la page `forgot-password`** a sa propre CSP statique, qui autorise en plus `https://challenges.cloudflare.com` pour `script-src` et `frame-src` (défi Turnstile, section 6.3) ; la règle des pages publiques l’exclut (une seule CSP par page) et aucune autre page n’autorise Cloudflare |
| CSP des espaces privés | Posée par le proxy avec un **nonce par requête** : `script-src 'self' 'nonce-…' 'strict-dynamic'`, `style-src 'self' 'nonce-…'` |
| CSP des routes API | `default-src 'none'; frame-ancestors 'none'` |
| Directives communes | `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, `frame-src 'none'` ; images, polices et connexions limitées à notre origine et à celle de Supabase (API, stockage, temps réel) ; **jamais `'unsafe-eval'`** ; `upgrade-insecure-requests` seulement pour un site en HTTPS |
| Anti-encadrement | `frame-ancestors 'none'` et `X-Frame-Options: DENY` |
| Type de contenu | `X-Content-Type-Options: nosniff` |
| Référent | `Referrer-Policy: strict-origin-when-cross-origin` |
| Permissions du navigateur | `Permissions-Policy` : `geolocation=(self)` (notre origine seulement) ; caméra, micro, paiement, USB et capteurs coupés |
| Isolation | `Cross-Origin-Opener-Policy: same-origin` |
| CORS | **Aucune ouverture.** Les routes API sont same-origin et n'envoient aucun en-tête CORS ; une pré-requête venue d'une autre origine est refusée (403). Si une route devait répondre à une autre origine, `corsHeadersFor()` (`cors.ts`) n'autorise QUE l'origine de `NEXT_PUBLIC_SITE_URL` : jamais de joker, jamais la valeur reçue recopiée, jamais d'identifiants partagés. Les webhooks sont des appels de serveur à serveur : pas de CORS |
| CSRF | Voir ci-dessous |

### 12.1. Compromis nonce et rendu statique (documentation de Next.js 16.4.6, « Content Security Policy »)

La documentation de la version installée est formelle : un nonce est généré à chaque requête et Next.js ne l'applique qu'au **rendu côté serveur**. L'utiliser « force le rendu dynamique », désactive la génération statique (SSG) et l'ISR, empêche la mise en cache par le réseau de diffusion, et le rendu partiel (PPR) y est incompatible. Nos pages publiques doivent rester statiques ou en ISR ([rendering-strategy.md](rendering-strategy.md)). D'où l'arbitrage :

- **Pages publiques** : pas de nonce. Next.js place dans chaque page des scripts en ligne (amorçage de l'hydratation, données du rendu serveur) dont le contenu change à chaque page : ils ne peuvent être ni énumérés ni condensés à la construction. `script-src` doit donc autoriser `'unsafe-inline'`. Le risque résiduel (un script en ligne injecté) est contenu par `default-src 'self'` (aucun script venu d'une autre origine, aucun `eval`), par l'absence totale de HTML saisi par l'utilisateur (descriptions en texte brut) et par l'échappement par défaut de React. Le moyen sans compromis de la documentation, l'intégrité des sous-ressources (`experimental.sri`), est expérimental : non retenu.
- **Espaces privés** (tableau de bord, administration) : dynamiques de toute façon (`force-dynamic`, données de l'utilisateur) ; le proxy génère un nonce par requête et applique une politique stricte sans `'unsafe-inline'` pour les scripts ni les styles (seuls les attributs `style="…"` de React sont autorisés, par `style-src-attr`). **Toute page de ces espaces doit être dynamique** : une page statique n'aurait pas de nonce et ses scripts seraient bloqués.
- **Une seule CSP par réponse** : deux en-têtes CSP se cumulent et se contredisent. La règle publique de `next.config.ts` exclut donc les espaces privés et les routes API (un test le vérifie).
- Les espaces privés reconnus sont `/{langue}/dashboard` et `/{langue}/admin` (liste `PRIVATE_SEGMENTS`) ; les pages d'authentification s'y ajouteront avec la phase d'authentification.
- `'unsafe-eval'` n'est jamais autorisé, développement compris : la CSP du serveur de développement est la même que celle de la production. Conséquence mesurée : React affiche dans la console du serveur de développement un avertissement « eval() is not supported in this environment » (il s'en sert, en développement seulement, pour reconstituer les piles d'appels). Il est sans effet sur le fonctionnement ; la documentation de Next.js 16.4.6 précise que React n'utilise jamais `eval` en production.

### 12.2. CSRF et origine des requêtes

- **Actions serveur** : Next.js compare l'en-tête `Origin` à l'hôte de l'application (`x-forwarded-host` ou `host`) et refuse un écart ; une requête sans `Origin` passe avec un avertissement, ce que la documentation indique. `safeAction` ajoute le refus d'une requête que le navigateur déclare `Sec-Fetch-Site: cross-site`. `serverActions.allowedOrigins` ne sera renseigné que si un domaine intermédiaire l'exige.
- **Routes API modifiantes** (POST, PUT, PATCH, DELETE) : le proxy refuse toute requête dont `Origin` n'est ni notre domaine (`NEXT_PUBLIC_SITE_URL`) ni l'origine de la requête elle-même (prévisualisations) ; `Origin: null`, un autre schéma, un autre port et un sous-domaine sont refusés ; sans `Origin`, seule une déclaration `Sec-Fetch-Site: same-origin` ou `none` passe. Un `Origin` étranger ne se rattrape jamais par un `Sec-Fetch-Site` flatteur. `safeRoute` refait le contrôle et **exige le type de contenu attendu** (`application/json` par défaut, 415 sinon), borne le corps (413) et refuse un JSON illisible (422).
- **Exemptés** : `/api/webhooks/*` et `/api/cron/*`, appels de serveur à serveur authentifiés par signature ou par secret.


## 13. Fichiers

La politique de téléversement est décrite en M5 ; les seaux, chemins et politiques de stockage sont dans [database.md](database.md), section 9, et [roles-permissions.md](roles-permissions.md), section 5.6.

## 14. Dépendances et chaîne d'approvisionnement

Règle de CLAUDE.md, section 2 : aucune nouvelle dépendance sans justification écrite, vérification de son existence réelle (`npm view`), contrôle de sa maintenance et de son poids. Mesures complémentaires :

- Fichier `package-lock.json` versionné ; installation reproductible par `npm ci` dans l'intégration continue.
- Interdiction de `--force` et de `--legacy-peer-deps`, sauf conflit précis documenté.
- `npm audit` dans l'intégration continue, bloquant au niveau « élevé » ; correction des dépendances à risque avant la mise en ligne. **Réalisé au prompt 28** (l'étape manquait).
- Mises à jour de sécurité surveillées par le mécanisme natif de GitHub (alertes et mises à jour automatiques).
- Contrôle des paquets au nom proche d'un paquet connu (usurpation de nom), des scripts d'installation et des licences.
- Un script d'outillage vérifie chaque dépendance directe au registre npm (existence, âge, téléchargements, éditeur, empreinte) et la provenance de tout le verrou : `scripts/verify-dependencies.mjs`, exécuté par l'intégration continue (`npm run check:dependencies`). Les éditeurs reconnus sont dans `scripts/dependency-publishers.json` : un nouvel éditeur se relit avant d'être enregistré (`--record`).
- Les versions exactes sont arrêtées en phase 2 ; aucune version n'est supposée dans ce document.

## 15. Correspondance avec la liste de contrôle du cahier (partie 10)

| Exigence du cahier | Mesure | Détail |
| --- | --- | --- |
| 10.1 RLS sur toutes les tables exposées | RLS activée et forcée, contrôle automatique | Section 5 ; [database.md](database.md) §8 |
| 10.1 Politiques précises par opération | Politiques par rôle et opération, testées | [roles-permissions.md](roles-permissions.md) §5 |
| 10.1 Restaurateur : ses données privées, ses restaurants, ses suppressions autorisées | Propriété par `owner_id` et clés étrangères | M1 |
| 10.1 Pas d'accès aux paiements d'un autre | Politiques sur `payments` et `payment_transactions` | M1, M3 |
| 10.1 Visiteurs : informations publiques des restaurants éligibles | Vues et fonctions publiques | ADR-009 |
| 10.1 Administrateurs selon leurs permissions | Permissions explicites | [roles-permissions.md](roles-permissions.md) |
| 10.1 Propriété vérifiée par l'identité et les relations | Identité de session, jamais valeur du client | Section 3, M1 |
| 10.2 Validation côté serveur de toutes les données | Zod strict dans la chaîne de traitement | Section 3 |
| 10.2 Autorisations sur chaque opération | Garde dans `safe-action`, RLS | Section 3 |
| 10.2 Formats des e-mails et numéros | Schémas Zod ; format international contrôlé en base | [database.md](database.md) §4 |
| 10.2 Coordonnées GPS | Bornes et emprise du pays, côté serveur et en base | [database.md](database.md) §4.5 |
| 10.2 Taille et format des images | Contrôles serveur, seau, ré-encodage | M5 |
| 10.2 Accès non autorisés empêchés | Autorisation à chaque niveau | Sections 3 et 5 |
| 10.2 API protégées contre les abus | Limitation de débit à trois niveaux | ADR-007, M4 |
| 10.3 Routes privées après authentification | Gardes serveur sur chaque page, action et route | Section 3 |
| 10.3 Permissions côté serveur, pas seulement par middleware | Double contrôle | ADR-001, ADR-008 |
| 10.3 Quatre rôles | Rôles et permissions | [roles-permissions.md](roles-permissions.md) |
| 10.3 Middleware en complément | Le proxy ne fait que la langue, la session, l’expiration et la redirection des visiteurs sans session ; chaque page, action et route refait ses propres contrôles | ADR-001, section 6.2 |
| 10.4 Aucun secret exposé (Supabase, paiement, webhooks, administration, configuration) | Variables validées, séparation serveur et client, test du bundle | Section 7 |
| 10.4 Clé `service_role` serveur uniquement | `admin.ts` avec `server-only` | Section 7 |
| 10.5 Limitation de débit, force brute | ADR-007, M6 à M8 | Section 9 |
| 10.5 CSRF | Actions serveur, SameSite, contrôle d'origine | M11 |
| 10.5 Injections SQL | Requêtes paramétrées | M9 |
| 10.5 XSS | Texte brut, échappement, CSP | M10, section 12 |
| 10.5 Vérification des webhooks | Signature, horodatage, événement unique | M3, ADR-004 |
| 10.5 Journalisation des opérations sensibles | `audit_logs` en ajout seul | Section 10 |
| 10.5 Gestion sécurisée des sessions | Sessions Supabase, expiration par inactivité et durée absolue (phase 11), cookies `httpOnly` ; ré-authentification à venir avec les actions sensibles | Section 8 |
| 10.5 Sauvegardes régulières et procédure de restauration | Sauvegardes de Supabase (selon le plan) et essai de restauration documenté | Section 17 |

## 16. Correspondance avec CLAUDE.md, section 5

| Règle de CLAUDE.md | Mesure | Détail |
| --- | --- | --- |
| Aucun secret dans le code, variables validées au démarrage, `.env*` ignoré, seul `.env.example` versionné | Schéma Zod des variables, contrôles automatiques | Section 7 |
| `service_role` uniquement dans `src/lib/supabase/admin.ts` (`server-only`), pour les webhooks, tâches planifiées et administration après contrôle | Une seule porte, usage audité | Sections 3 et 7 |
| RLS dès la création ; sans politique, refus | Migrations qui activent la RLS ; contrôle automatique | Section 5 |
| Données du navigateur non fiables ; Zod, identité et autorisation sur chaque action, route et page privée ; le middleware n'est qu'un complément | Chaîne de traitement unique | Section 3 |
| `auth.getUser()` et jamais `getSession()` seul | Garde commune | Sections 6 et 8 |
| Requêtes paramétrées uniquement | Fonctions SQL à arguments typés, client Supabase | M9 |
| Prix et montants calculés côté serveur | `plan_prices` et fonction de création de paiement | M3 ; [pricing-currency-policy.md](pricing-currency-policy.md) |
| Aucune erreur détaillée au client ; aucune donnée personnelle dans les journaux | Messages génériques, redaction | Section 11 |
| Opérations sensibles dans `audit_logs` | Politique d'audit | Section 10 |

## 17. Correspondance avec la liste de contrôle finale du cahier

| Consigne du cahier | Mesure ou statut |
| --- | --- |
| Sortir les clés secrètes du code | Section 7 |
| Ajouter `.env` à `.gitignore` | Section 7 ; test dans la phase 2 |
| Ne pas laisser la base ouverte | RLS, schéma `private`, contrôles de l'intégration continue |
| Chaque utilisateur ne voit que ses données | M1 |
| Vérifier les autorisations côté serveur | Section 3 |
| Protéger les pages d'administration | M2, garde serveur |
| Service de connexion reconnu | Supabase Auth |
| Limiter les tentatives de connexion | ADR-007 |
| Faire expirer les sessions | Section 8 |
| Vérifier chaque saisie côté serveur | Zod strict |
| Requêtes paramétrées | M9 |
| Contrôler le type et la taille des fichiers | M5 |
| Ajouter les en-têtes de sécurité | Section 12 |
| Limiter le CORS au domaine | Section 12 |
| Calculer les prix côté serveur | M3 |
| Vérifier la signature des webhooks | M3, ADR-004 |
| Plafonner les dépenses liées à l'IA | Non applicable : aucune fonctionnalité d'IA dans la première version. Tout ajout futur exigera un plafond de dépense et une limitation de débit préalables |
| Cacher les erreurs détaillées | Section 11 |
| Aucune donnée personnelle dans les journaux | Section 11 |
| Vérifier que chaque paquet existe réellement | Section 14 |
| Séparer la base de test et la base de production | Projets Supabase distincts ([architecture.md](architecture.md) §4) |
| Rechercher les secrets oubliés avant la mise en ligne | Section 7 |
| Corriger les dépendances à risque | Section 14 |
| Vérifier les dix principales vulnérabilités de l'OWASP | Section 18 |
| Lancer de nouveaux agents qui n'ont jamais vu le code et attaquent l'application | Section 19 |
| Forcer le HTTPS | Section 12 |
| Sauvegardes automatiques de la base de données | Section 17.1 |
| Vérifier que tout fonctionne avant la mise en ligne | Liste de contrôle de la phase 13 et [non-regression-matrix.md](non-regression-matrix.md) |

### 17.1. Sauvegardes et restauration

Exigence : sauvegardes régulières et procédure de restauration éprouvée.

**Constat du 10/12/2026 (phase 31).** La production n'a **aucune sauvegarde automatique de Supabase** : le plan gratuit n'en offre pas (`supabase backups list` répond une liste vide, restauration à la minute désactivée). Le plan Pro en ajoute sept par jour ; la restauration à la minute est une option payante. La seule copie hors de Supabase est donc celle ci-dessous.

**Mesure : une sauvegarde nocturne indépendante, chiffrée, hors de Supabase.**

- Le workflow GitHub « Sauvegarde » (`.github/workflows/backup.yml`) s'exécute deux fois par jour, à 01 h 47 et 13 h 47 UTC (lancement manuel possible), **sur la branche `main` du dépôt d'origine seulement** (jamais sur un fork), avec des droits minimaux et sans jamais être interrompu en cours de route.
- L'export (structure, données de `public`, `auth` et `storage`, liste des migrations appliquées) est fait par un rôle de base **en lecture seule**. Les sessions et les jetons éphémères en sont exclus. Un manifeste donne l'empreinte et le nombre de lignes de chaque table.
- Le tout est **chiffré** avec `age` (clé publique seulement sur l'exécuteur). **La clé privée n'est jamais dans GitHub, dans Vercel ni dans le dépôt** : elle est gardée hors ligne par le propriétaire, en deux exemplaires.
- Le fichier chiffré est déposé dans un **dépôt GitHub privé distinct** ; le workflow relit chez GitHub sa taille et son empreinte et échoue au moindre écart. La rotation (7 jours, 4 semaines, 12 mois ; au plus 10 suppressions par exécution) n'a lieu qu'après cette vérification.
- Le dépôt du code est public : les journaux du workflow ne contiennent **que des totaux** (jamais un nom de table, une valeur ou une adresse), et toute sortie d'un programme passe par un filtre qui masque mots de passe, jetons et clés.
- **Restauration** : `scripts/backup/restore.mjs`, sur une cible vierge, en une seule transaction (tout ou rien), avec comparaison des comptages au manifeste. Une cible de production est **refusée** sans `--allow-production` **et** `--confirm-target` identique à sa référence ; une adresse « locale » qui cite la référence de production est refusée aussi.
- **Photos** (décision du propriétaire du 11/12/2026) : les compartiments du stockage sont copiés par le protocole S3, chiffrés avec la même clé publique dans un fichier séparé `photos-<horodatage>.tar.age` joint à la release de la base du même jour (même rotation). Le manifeste donne l'empreinte de chaque fichier ; la copie échoue si les comptages diffèrent de ceux du stockage. La restauration (`scripts/backup/restore-photos.mjs`) applique les mêmes gardes de cible que celle de la base, refuse tout fichier absent du manifeste ou dont l'empreinte diffère, n'envoie rien en dehors de `objects/` et **ne supprime jamais un fichier du stockage**. L'accès demandé est l'exception n° 3 (section 17.2).
- **Objectifs retenus** (validés par le propriétaire le 11/12/2026) : perte de données acceptable de 24 heures, remise en service en 4 heures. **Mesure du 11/12/2026** : sauvegarde en service (première exécution réelle réussie, journal public vérifié sans secret) ; **restauration réelle réussie sur la préproduction hébergée** (74 secondes, comptages identiques, connexion et recherche vérifiées). Les deux objectifs sont donc tenus par les mesures ; ils se revoient si l'activité change.

Procédure, essais datés et limites : [runbooks/restauration.md](runbooks/restauration.md). **Photos en service depuis le 11/12/2026** (clé d'accès S3 saisie par le propriétaire, interrupteur `BACKUP_STORAGE_ENDPOINT` renseigné, première exécution réussie sur la production) ; la restauration des photos a été essayée avec succès sur un stockage hébergé (préproduction, 11/12/2026, runbook, section 9). Tests : `tests/backup/cycle.test.ts` (cycle complet sur la base locale), `tests/backup/photos-cycle.test.ts` (cycle des photos sur le stockage local), `tests/backup/photos-flow.test.ts`, `scripts/__tests__/backup-*.test.ts`, `tests/security/backup-workflow.test.ts`.

### 17.2. Exception documentée : les accès de sauvegarde dans GitHub

La règle de la section 7.2 veut que les secrets de production ne soient saisis que dans Vercel. **Décision du propriétaire du 10/12/2026** : la sauvegarde nocturne doit tourner ailleurs que chez Supabase et Vercel ; deux accès **limités et révocables** sont donc saisis dans GitHub, **par le propriétaire lui-même** (jamais collés dans une conversation, jamais affichés par l'assistant).

| Accès | Où | Ce qu'il permet | Ce qu'il ne permet pas | Révocation |
| --- | --- | --- | --- | --- |
| `BACKUP_DB_URL` (secret) | Secrets du dépôt | Lire les tables à sauvegarder, avec un rôle **dédié en lecture seule** | Écrire, migrer, créer ou supprimer quoi que ce soit ; se connecter avec le rôle « postgres » ; lire la clé de service | Supprimer le rôle ou changer son mot de passe |
| `BACKUP_REPO_TOKEN` (secret) | Secrets du dépôt | Écrire des fichiers (« Contents ») dans le **seul** dépôt privé des copies, expiration d'un an | Toucher au dépôt du code, aux autres dépôts, aux paramètres du compte | Révoquer le jeton dans GitHub |

**Exception n° 3, décidée par le propriétaire le 11/12/2026 (« il faut les sauvegarder »), pour les photos :**

| Accès | Où | Ce qu'il permet | Ce qu'il ne permet pas | Révocation |
| --- | --- | --- | --- | --- |
| `BACKUP_STORAGE_ACCESS_KEY_ID` et `BACKUP_STORAGE_SECRET_ACCESS_KEY` (secrets) | Secrets du dépôt | Accès S3 **complet** au stockage de production : lire, écrire **et supprimer** dans **tous** les compartiments, en ignorant la sécurité par ligne. Supabase ne propose ni clé en lecture seule ni clé limitée à un compartiment | Rien d'autre que le stockage : ni la base, ni les comptes, ni la clé de service | Console Supabase, Storage, S3 connection : supprimer la clé |

Ce que le propriétaire a accepté, en connaissance de cause : une fuite de cette clé permettrait de **supprimer ou remplacer les photos de tous les restaurants** (pas de lire la base). Mesures qui bornent ce risque : (1) la clé n'est donnée qu'à **une seule** étape du workflow (« Copie et chiffrement des photos ») et seulement si l'interrupteur est renseigné ; (2) elle passe par l'environnement du processus, jamais par la ligne de commande, et toute sortie est expurgée ; (3) les scripts n'emploient **jamais** `--delete` ni de suppression (figé par un test) ; (4) la restauration refuse la production sans double confirmation ; (5) mêmes protections du workflow que pour les deux premiers accès (depuis `main` seulement, jamais sur un fork) ; (6) la clé est révocable en un geste. Une clé plus étroite (jeton de session limité à la lecture, avec une politique de lecture du stockage) a été étudiée et **écartée** : elle demande un compte de service et une rotation fréquente, pour une sécurité que le propriétaire n'a pas jugée nécessaire à ce stade. **À revoir** si Supabase propose un jour des clés S3 limitées.

Variables (pas des secrets) : `BACKUP_REPO` (dépôt privé des copies), `BACKUP_AGE_RECIPIENT` (clé **publique** de chiffrement), `BACKUP_STORAGE_ENDPOINT` (adresse S3 du projet : **vide = photos non sauvegardées**, c'est l'interrupteur) et `BACKUP_STORAGE_REGION`.

Garde-fous, **figés par un test** (`tests/security/backup-workflow.test.ts`) : exactement ces quatre secrets et aucun autre ; ils ne sont donnés qu'aux étapes qui en ont besoin (les deux du stockage à une seule), jamais à tout le job ; le workflow ne se déclenche que par planification ou à la main (jamais sur une demande de fusion ou un fork), ne tourne que depuis `main`, n'affiche aucune valeur (pas de `set -x`, pas d'écho) ; les actions sont épinglées par empreinte de commit ; aucune étape ne continue après un échec. Même si le jeton fuitait, les copies restent illisibles sans la clé privée, qui n'est pas dans GitHub.

**Risque résiduel assumé :** quiconque prendrait le contrôle du compte GitHub du propriétaire pourrait lire la chaîne de connexion en lecture seule en modifiant le workflow (la protection de `main` exige une demande de fusion et trois contrôles, mais un propriétaire peut toujours modifier ses règles). La conséquence est la **lecture** de la base, sans écriture. Contre-mesures : double authentification du compte GitHub, rôle limité aux seules tables nécessaires, changement du mot de passe du rôle en cas de doute.

Toute nouvelle exception à la règle exige une décision écrite du propriétaire et une ligne dans cette section.

## 18. Correspondance avec l'OWASP Top 10

Édition 2025, vérifiée le 5 décembre 2026 sur <https://top10.owasp.org/2025/>. Les contrôles, les tests et les points à surveiller, catégorie par catégorie, sont dans [security/audit-interne.md](security/audit-interne.md), point 12.

| Catégorie | Mesures |
| --- | --- |
| A01 Contrôle d'accès défaillant (SSRF comprise) | RLS, double contrôle, propriété vérifiée en base (M1, M2) |
| A02 Mauvaise configuration de sécurité | Contrôles automatiques, en-têtes, séparation des environnements (M18) |
| A03 Défaillances de la chaîne d'approvisionnement | Section 14 |
| A04 Défaillances cryptographiques | HTTPS et HSTS, mots de passe gérés par Supabase Auth, secrets hors du code, condensés HMAC |
| A05 Injection | Requêtes paramétrées, Zod, absence de HTML saisi (M9, M10) |
| A06 Conception non sécurisée | Modèle de menaces, refus par défaut, idempotence des paiements |
| A07 Défaillances d'authentification | Supabase Auth, second facteur, limites de tentatives, expiration des sessions (sections 6, 8 et 9) |
| A08 Défauts d'intégrité des logiciels et des données | Signature des webhooks, valeurs signées par le serveur, audit en ajout seul |
| A09 Défaillances de journalisation et d'alerte | Sections 10 et 11 ; **alertes par e-mail** sur les erreurs graves, les échecs de paiement et de tâche planifiée et les pics de refus, sans donnée personnelle ; route de santé et sonde externe (phase 31, [runbooks/supervision.md](runbooks/supervision.md)) |
| A10 Mauvaise gestion des situations exceptionnelles | Refus par défaut, délais bornés, erreurs génériques (sections 9 et 11) |

## 19. Plan de tests de sécurité

1. **Tests automatisés en continu :** pgTAP (RLS, fonctions, contraintes), tests d'intégration des gardes, tests de signature des webhooks, tests de téléversement, tests des en-têtes de réponse (`tests/security`).
2. **Contrôles de l'intégration continue :** RLS présente sur chaque table, inventaire des fonctions et des vues exposées, analyse des secrets, audit des dépendances, absence de secret dans le bundle.
3. **Attaque par des agents indépendants (phase 12) :** des sessions neuves, qui n'ont jamais vu le code ni ce modèle de menaces, reçoivent uniquement l'adresse de l'environnement de préproduction et des comptes de test, et ont pour mission de trouver des failles. Ils agissent sur la préproduction seulement, jamais sur la production, sans action destructrice, et leurs définitions résident dans `.claude/agents/`. Chaque faille est rapportée avec une explication en termes simples, une preuve de reproduction et une correction proposée ; chaque correction reçoit un test de non-régression.
4. **Revue avant le lancement :** OWASP Top 10, essai de restauration, analyse de l'historique du dépôt, vérification des variables d'environnement de production.

## 20. Limites et hypothèses

- Certaines protections dépendent du plan Supabase et Vercel (durées de session, sauvegardes, règles de pare-feu) : à confirmer avant la phase 13.
- **Sessions (phase 11).** L’inactivité maximale et la durée absolue sont appliquées par l’application, car les réglages équivalents de Supabase exigent le plan Pro et valent pour tout le projet ; un jeton de rafraîchissement volé contourne la politique de l’application tant que ces réglages ne sont pas activés (section 8.5).
- La sécurité du prestataire de paiement ne peut pas être décrite avant l'obtention de sa documentation (question ouverte 11).
- Les valeurs de limitation et de durée sont des propositions à calibrer.
- Aucun test d'intrusion réel n'a été réalisé à ce stade : ce document décrit une conception, pas un résultat.


## 21. Briques de sécurité de l'application (phase 9)

Toutes les fonctionnalités suivantes DOIVENT les utiliser, sans exception. Code dans `src/lib/security/` et `src/lib/validation/`, tests colocalisés dans `__tests__`.

| Brique | Fichier | Rôle |
| --- | --- | --- |
| Gardes | `guards.ts`, `identity.ts` | `requireUser()`, `requireRole(rôle)`, `requirePermission(code)`, `requireRestaurantOwnership(id)` : authentification par `auth.getUser()`, rôles, permissions et propriété lus dans la base avec le client de l'utilisateur (RLS). Erreurs typées : `UnauthenticatedError` (401), `ForbiddenError` (403), `NotFoundError` (404) |
| Action serveur | `safe-action.ts` | `safeAction({ name, access, rateLimit, schema, audit?, handler })` : enveloppe obligatoire de toute action serveur |
| Route API | `safe-route.ts` | `safeRoute({ name, method, access, rateLimit, schema, handler })` : même chaîne, plus origine, type de contenu et taille du corps |
| Limitation de débit | `rate-limit.ts`, `rate-limit-upstash.ts`, `client-ip.ts`, `hash.ts` | Section 9 |
| Audit | `audit.ts` | `auditLog()`, section 10 |
| Journal | `logger.ts`, `redact.ts` | Section 11 |
| Erreurs | `errors.ts` | Codes stables et traduisibles (`errors.codes` dans `src/messages`), identifiant de corrélation |
| En-têtes, CSP, CSRF, CORS | `headers.ts`, `csrf.ts`, `cors.ts`, `src/proxy.ts` | Section 12 |
| Validation | `src/lib/validation/` | E-mail, téléphone, coordonnées, identifiants, mot de passe, fichiers image |
| Session | `session-activity.ts`, `session-cookie.ts` | Politique d’expiration (inactivité selon le rôle, durée absolue), cookie d’activité signé, cookies de session `httpOnly` : section 8 |
| Adresse de retour | `return-to.ts` | `resolveReturnTo` : liste blanche contre la redirection ouverte (section 6.2) |
| Garde de page | `page-guard.ts` | `requireUserOrRedirect(langue)` : garde d’une page ou d’un gabarit privé, redirection vers la connexion avec l’adresse de retour (section 6.2) |
| Valeur signée | `signed-value.ts` | `encodeSigned` / `decodeSigned` : charge utile JSON signée par HMAC avec préfixe de domaine, validée par un schéma strict (cookies de la réinitialisation du mot de passe, section 6.3) |
| Défi Turnstile | `turnstile.ts` | `verifyTurnstileToken` : validation du jeton auprès de Cloudflare (`siteverify`), jamais un laissez-passer sur une panne ; adresse de validation remplaçable par un faux service **uniquement** en local pour les tests de parcours |

### 21.1. Règles d'usage

1. **Chaque page privée, action serveur et route API appelle une garde ou déclare son droit d'accès** (`access`). Il n'existe pas de valeur par défaut : `{ kind: 'public' }` se déclare explicitement, ce qui le rend visible en revue.
2. **Aucune action serveur n'est écrite sans `safeAction`**, aucune route API modifiante sans `safeRoute` (hors webhooks et tâches planifiées, qui vérifient une signature ou un secret).
3. **Le schéma est strict** (`z.strictObject`) ; les erreurs de validation ne renvoient que des codes par champ (`too_small`, `invalid_format`, `too_short`...), jamais les valeurs reçues.
4. **Aucune erreur détaillée n'atteint le client** : `{ ok: false, error: { code, errorId } }` ; l'erreur d'origine est dans les journaux avec le même `errorId`.
5. **Une action sensible déclare son audit** (`audit: { action, resourceType, resourceId }`), refus compris.
6. **La clé de service n'est jamais utilisée pour l'opération d'un utilisateur ordinaire** : les gardes et `safeAction` utilisent le client de l'utilisateur ; seul `auditLog()` écrit avec la clé de service. **Seule exception documentée (phase 14)** : les transitions de statut d'un restaurant que la base refuse à un client (brouillon vers attente de paiement, archivage), faites par `src/features/restaurants/services/restaurant-status.ts` APRÈS la garde de propriété et avec le statut de départ attendu dans la requête (section 23). **Seconde exception documentée (phase 29, constat F7, décision du 10 décembre 2026)** : l'enregistrement d'une photo (ligne de la photo d'un restaurant, chemin de la photo d'un menu), par `src/features/restaurant-photos/services/photo-registry.ts` seulement, APRÈS la garde de propriété et la relecture des fichiers. Ce sont deux fonctions de la base réservées à `service_role`, qui revérifient elles-mêmes le propriétaire, l'état du restaurant et l'identité du fichier relu (section 23.2). Le propriétaire n'a plus aucun droit d'écrire ces colonnes : c'était le seul moyen de publier un fichier que le serveur n'avait pas relu.
7. **Aucun `console.*`** dans `src/` : le logger expurge.

### 21.2. Gardes : décisions

- `requireUser` refuse aussi un compte suspendu ou sans profil (`ForbiddenError`) et laisse remonter, sans accorder l'accès, une erreur de lecture des autorisations (réponse interne générique).
- `requireUser` applique aussi la politique d’expiration des sessions (section 8) : `SessionExpiredError` (motif `missing`, `wrong_user`, `idle`, `max_age` ou `role_changed`), traitée comme « non authentifié ». Elle est mémorisée pour la durée d’un rendu (`cache` de React).
- `requireRole` compare le rôle EXACT : le superadministrateur n'est pas « administrateur ».
- `requirePermission` reproduit la règle SQL `private.has_permission` : permissions du rôle (superadministrateur, par `role_permissions`) ou permissions accordées individuellement **à un administrateur**. Un test d'intégration (`tests/supabase/guards.test.ts`) confronte ces décisions à la RLS réelle pour huit permissions et cinq identités (restaurateur, deux administrateurs, superadministrateur, administrateur suspendu) : la décision de l'application égale l'effet de la RLS.
- `requireRestaurantOwnership` valide l'identifiant (uuid) avant toute requête, puis vérifie `restaurants.owner_id` : l'inexistant et l'étranger donnent la même réponse « introuvable ».
- La liste TypeScript des permissions (`permissions.ts`) est comparée au catalogue de la migration par un test.

### 21.3. Validation partagée

- **E-mail** : espaces retirés, minuscules, 254 caractères, vérification de forme de Zod.
- **Téléphone** : E.164 (`+`, 7 à 15 chiffres, premier non nul) ou indicatif et numéro national (4 à 14 chiffres, 7 à 15 au total), séparateurs usuels acceptés en saisie, préfixe `00` converti. **Les longueurs par pays ne sont pas dans la base** (elle ne porte que l'indicatif) : aucune n'est inventée ; `phoneNumberSchemaFor(règles)` les applique dès qu'elles seront fournies. Aucune bibliothèque de numéros n'est installée (poids, maintenance) ; si elle le devenait, seule sa version minimale serait utilisée, côté serveur.
- **Coordonnées** : nombre ou chaîne décimale stricte (ni `NaN`, ni infini, ni écriture scientifique, ni chaîne vide convertie en 0), bornes −90 à 90 et −180 à 180, arrondi à 6 décimales, refus du point (0, 0) ; la vérification contre l'emprise du pays se fera côté serveur.
- **Identifiants** : uuid normalisé en minuscules ; slug de 3 à 80 caractères (même règle que la base).
- **Mot de passe** : 8 caractères au moins dont une lettre (A à Z) et un chiffre (0 à 9) (réglé aussi dans Supabase Auth, phase 10), 72 octets au plus (limite du hachage), jamais modifié ; refus d’un caractère répété et des mots de passe courants. Les règles sont dans `password-rules.ts`, sans dépendance, partagé avec le navigateur (validation de confort) ; le schéma Zod du serveur fait référence.
- **Fichiers image** : type RÉEL par signature binaire (JPEG, PNG, WebP) ; SVG, GIF, HTML, exécutables et archives refusés ; un vrai JPEG annoncé comme PNG est refusé ; 5 Mio au plus. Barrière légère : à l'enregistrement, le serveur contrôle en plus les dimensions et refuse un fichier qui porte une position (section 23.2, menace M5).

### 21.4. Limites

- Les pages privées existantes sont le tableau de bord et « Mon profil » (phase 11) : le gabarit `(dashboard)/layout.tsx` appelle `requireUserOrRedirect`, et chaque page privée appelle aussi sa propre garde (directement ou par sa requête, comme `loadDashboardProfile`), car un gabarit n’est pas rendu à chaque navigation à l’intérieur de l’espace ; la règle « chaque page privée appelle une garde » sera vérifiée page par page avec leur construction ; l’administration viendra plus tard. Les en-têtes de ces pages sont testés sur la réponse du proxy.
- Les seules routes d'API de lecture publique sont celles de la géographie (phase 13, section 22) ; `safeRoute` est couvert par des tests unitaires, par le proxy de bout en bout et par les tests de ces routes.
- Le limiteur Upstash est couvert par l'interface et le limiteur en mémoire ; son comportement réel (latence, panne) se mesure en préproduction.

## 22. Lectures publiques de la géographie (phase 13)

Mesures (CLAUDE.md, section 5) pour les listes déroulantes dépendantes et la saisie de la position d'un restaurant :

| Sujet | Mesure | Preuve |
| --- | --- | --- |
| Colonnes lues | Le visiteur ne lit que huit colonnes des subdivisions (privilèges de colonnes) ; les requêtes listent leurs colonnes, jamais « tout » ; la réponse des routes est `{ id, name, levelId }` | pgTAP `26-geography-read-and-import` ; test des lectures (aucune colonne de provenance, de date ni de centre demandée) |
| Écriture | Réservée à la permission `geography:manage` (politiques existantes) ; le visiteur n'a aucun privilège d'écriture, un restaurateur n'en a aucun effet | pgTAP `26` et matrice de `20-rls-admin` |
| Requêtes | Paramétrées uniquement (client Supabase) ; identifiants validés comme uuid avant toute lecture ; aucun SQL assemblé | Tests des routes et des lectures |
| Limitation de débit | 120 lectures par minute et par adresse IP (`public.geography`, mode ouvert : une panne du limiteur ne bloque pas la saisie) ; réponse 429 avec `Retry-After` | Tests des routes et test de parcours |
| Entrées non fiables | La chaîne géographique est **revérifiée par le serveur** à partir de l'état courant de la base : pays, parent, niveau, niveaux obligatoires ; une localité saisie à la main est du texte brut (2 à 120 caractères, ni `<` ni `>` ni caractère de contrôle), échappé à l'affichage et signalé à la modération | Tests de la chaîne, des schémas et de l'action ; test de parcours avec identifiant falsifié |
| Position GPS | Bornes, point (0, 0) refusé, plausibilité par rapport à l'emprise du pays (avertissement) ; la position du restaurant n'est jamais écrite dans les journaux | Tests de l'action (journaux) |
| Scripts d'import | Aucune clé de service : ils n'appellent pas la base ; hôtes de téléchargement autorisés en liste fermée, https seulement, taille et délai bornés, empreinte SHA-256 contrôlée | Tests de `scripts/geo` |
| Page de contrôle | N'existe qu'en environnement local (`APP_ENV=local`), ailleurs « introuvable » ; privée (compte connecté) ; action protégée par `safeAction` | Test de parcours |
| Bundle du navigateur | Les règles de saisie du navigateur n'importent pas Zod ; parité avec les schémas du serveur vérifiée par un test | Test de parité |

Limite connue : les réponses publiques sont mises en cache par le réseau de diffusion pendant une heure ; une correction de données est visible après ce délai (ou après invalidation par étiquette côté serveur).

## 23. Gestion des restaurants et des photos (phase 14)

Code : `src/features/restaurants/` et `src/features/restaurant-photos/` ; pages minces sous `(dashboard)/dashboard/restaurants/`. Tests : [non-regression-matrix.md](non-regression-matrix.md), NR-T116 à NR-T126.

### 23.1. Création, modification, statuts

- **Toute entrée est revalidée côté serveur** par un schéma strict (`createRestaurantSchema`, `updateRestaurantSchema`) : champs obligatoires du cahier (partie 4.2), indicatif, numéro, coordonnées, texte brut. La chaîne géographique est revérifiée avec l'état courant de la base (`checkGeoChain`, phase 13). **Un champ inconnu est refusé** : `ownerId`, `status`, `isPubliclyVisible`, `slug` envoyés par le navigateur donnent une erreur de validation et ne sont jamais appliqués (la base les refuserait aussi : privilèges de colonnes et déclencheurs).
- **Le propriétaire est l'identité de la session** (`auth.userId`) ; l'identifiant d'URL est généré par le serveur (nom simplifié, suffixe aléatoire, nouvel essai si la base signale un doublon).
- **Création** : écriture avec le client de l'utilisateur (RLS) en statut « brouillon », non visible ; l'abonnement « en attente » est créé par la base. Le serveur passe ensuite le restaurant en « attente de paiement » (fiche complète) ; si ce passage échoue, le brouillon créé est supprimé (aucun doublon à la nouvelle tentative). **Jamais visible avant le paiement** : visible = restaurant actif ET abonnement actif.
- **Modification** : garde de propriété (`access.kind === 'owner'` : « introuvable » pour le restaurant d'un autre, indiscernable d'un restaurant inexistant), puis écriture sous la RLS (aucune ligne modifiée pour un restaurant suspendu ou archivé : « interdit »).
- **Archivage** (suppression logique) : confirmation explicite obligatoire (`confirm: true`), restaurant du propriétaire, ni suspendu ni déjà archivé ; consigné dans `audit_logs`. **Suppression définitive** : superadministrateur seulement (rôle exact), restaurant déjà archivé, refusée si des paiements ou une sponsorisation existent ; consignée.
- **Exception à la règle 6 de la section 21.1** : la base refuse à un client tout changement de statut. Les deux transitions du propriétaire (brouillon vers attente de paiement, archivage) passent par le client administrateur dans `restaurant-status.ts`, après la garde, chacune avec son statut de départ dans la requête (`.eq('status', 'draft')`, `.in('status', [...])`) : aucune autre transition n'est possible par ce chemin.
- **Brouillon de l'assistant** : table `restaurant_drafts` (une ligne par restaurateur, RLS), schéma strict à l'écriture et à la lecture.

### 23.2. Photos

1. **Préparation** (`prepareRestaurantPhotoUploadAction`, limite de débit « envois » : 20 par heure) : identité, propriété, huit photos au plus ; le serveur **génère les noms** (`{restaurant}/{uuid}.{webp|jpg}`, photo et miniature) et obtient du stockage, avec l'identité de l'utilisateur (la RLS du stockage s'applique), une adresse d'envoi à usage unique par fichier, plus un **emplacement signé** (HMAC, domaine `photo-slot:`, 15 minutes, lié au restaurant et aux chemins).
2. **Envoi direct** du navigateur vers Supabase Storage avec ce jeton (aucun fichier ne transite par le serveur de l'application). Le navigateur a d'abord préparé l'image : 1 200 px au plus, miniature de 400 px, WebP (JPEG à défaut), objectif de moins de 200 Kio, métadonnées supprimées par le ré-encodage.
3. **Enregistrement** (`registerRestaurantPhotoAction`) : le serveur vérifie la signature de l'emplacement, puis **relit les fichiers** : taille déclarée par le stockage avant tout téléchargement, **type réel par la signature binaire** (WebP ou JPEG seulement, identique à l'extension du chemin), dimensions lues dans l'en-tête, poids (limite dure : 1 Mio la photo, 256 Kio la miniature). **Tout fichier invalide est supprimé du stockage** et la photo n'est pas enregistrée. Le texte alternatif est le nom du restaurant (mis à jour avec lui). **La ligne de la photo est écrite par le serveur seul** (constat F7) : le propriétaire n'a plus de droit d'insertion sur `restaurant_photos` ; la fonction `register_restaurant_photo` (réservée à la clé de service, appelée par `photo-registry.ts`) revérifie le propriétaire actif et l'état du restaurant (ni suspendu ni archivé), l'**identité du fichier relu** (même nom, même identifiant d'objet du stockage, même poids : un fichier supprimé puis redéposé entre la relecture et l'enregistrement est refusé), fixe la position et la photo principale sous le verrou du restaurant, et la base garde la limite de huit.
4. **Affichage** : seaux privés, adresses signées d'une heure, composant `AppImage` (option `unoptimized` pour ces adresses : leur jeton change à chaque affichage). **Une panne du stockage ne fait pas échouer la page** : la signature des adresses est tolérante (incident journalisé sans chemin ni adresse, page affichée sans les photos).

**Écarts et limites connus.**

- **Pas de ré-encodage côté serveur** : aucune bibliothèque de traitement d'image n'est embarquée à l'exécution (poids, maintenance). Un client qui contourne l'interface peut donc envoyer une image qui garde des métadonnées **sans position** (appareil, auteur, date). En revanche, une photo qui porte l'endroit où elle a été prise est **refusée et supprimée** : bloc EXIF annonçant une position ou illisible, position écrite en XMP (`hasPositionMetadata`, constat F2 de la campagne d'attaque).
- **Bannières publicitaires** : envoyées par l'administration seule, elles ne passent pas par ce contrôle (le navigateur les ré-encode).
- **Fichiers orphelins** : un client qui obtient une adresse d'envoi et n'appelle pas l'enregistrement laisse un fichier dans son propre dossier. Il n'est **lisible par aucun visiteur ni autre compte** (migration `20261205170000`). Le nettoyage périodique des fichiers non référencés reste à écrire avec les tâches planifiées (ADR-005).
- **Fichier envoyé directement par l'API de stockage** (session volée ou compte du restaurateur lui-même) : refusé hors de son dossier et hors du format de nom par la politique du stockage ; il reste soumis au seau (5 Mio, types JPEG, PNG, WebP déclarés), n'est public qu'une fois enregistré, et compte dans le plafond du restaurant (60 fichiers dans `restaurant-photos`, 240 dans `menu-photos`), qu'une adresse d'envoi obtenue à l'avance ne contourne pas (constat F3 de la campagne d'attaque).
- **Plafond atteint** : l'envoi échoue avec le message d'erreur général ; les fichiers abandonnés se retirent alors depuis la console Supabase.
- **Remplacement d'un fichier enregistré (constat F7, corrigé)** : le propriétaire peut supprimer un de ses fichiers, mais un déclencheur sur `storage.objects` (`private.refuse_registered_file_name`) refuse (23505) de redéposer un fichier sous le nom d'une photo ou d'une miniature enregistrée, y compris par une adresse d'envoi obtenue à l'avance. Il ne peut plus non plus écrire lui-même une ligne de photo pour un fichier qu'il a déposé : le contenu publié est toujours celui que le serveur a relu. **Reste** : une photo dont le fichier a été supprimé garde sa ligne, sans image (aucun danger, la modération ou le propriétaire la supprime).

### 23.3. Tests de sécurité du prompt 14

Appels directs de l'API (`tests/supabase/restaurant-management.test.ts`) : un restaurateur A ne lit, ne modifie, ne supprime et ne téléverse rien dans le restaurant d'un restaurateur B ; exécutable renommé en .jpg, fichier trop lourd, image trop large : rejetés ET supprimés du stockage ; statut, visibilité et propriétaire refusés ; limite de huit photos sous douze insertions simultanées. Politiques : `supabase/tests/database/28-restaurant-management.test.sql`. Parcours : `tests/e2e/restaurants.spec.ts`.

## 24. Gestion des menus (phase 15)

Code : `src/features/menus/`, `src/components/ui/RichDescription.tsx` et `src/lib/utils/rich-text.ts` ; pages minces sous `(dashboard)/dashboard/restaurants/[id]/menus/`. Tests : [non-regression-matrix.md](non-regression-matrix.md), NR-T127 à NR-T134.

### 24.1. Accès et écritures

- **Une seule écriture avec la clé de service, le chemin de la photo** (constat F7, section 23.2) : toutes les autres écritures (horaires, menus, ordre) passent par `safeAction` avec la garde de propriété (`access.kind === 'owner'`) ET par la RLS, avec le client de l'utilisateur. Un restaurant d'un autre est « introuvable » avant toute lecture ; une catégorie ou un menu qui n'appartient pas au restaurant désigné est « introuvable » aussi. Un restaurant suspendu ou archivé reste lisible mais n'est plus modifiable (la RLS ne modifie aucune ligne : « interdit »).
- **Schémas stricts** : le restaurant d'un menu, sa position, les chemins de sa photo ne se décrivent pas dans les schémas, donc le navigateur ne peut pas les envoyer ; le serveur calcule la position (fin de catégorie) et génère les noms de fichiers.
- **Horaires** : « HH:MM » valables, début et fin ensemble, jamais égaux, catégorie active avec horaires ; **une fin antérieure au début signifie le lendemain** (règle du cahier, docs/database.md section 0.4), acceptée et expliquée dans l'interface par un pictogramme (lever de soleil) et le libellé « jusqu'au lendemain ». La base refuse aussi les horaires incohérents (`menu_categories_*_check`).
- **Quinze menus par catégorie** : vérifiés par le serveur (message clair `limit_reached`) ET garantis par la base (déclencheur avec verrou sur la ligne de la catégorie, phase 7). Si deux requêtes simultanées passent la vérification, la base refuse la seizième et l'erreur est la même. Les menus désactivés comptent. Changer un menu de catégorie applique la limite de la nouvelle. Éprouvé sous vingt insertions simultanées par l'API (`tests/supabase/menu-management.test.ts`).
- **Cohérence catégorie et restaurant** : clé étrangère composite `(category_id, restaurant_id)` ; un menu n'est jamais rattaché à la catégorie d'un autre restaurant, y compris avec les droits du serveur.
- **Audit** : suppression d'un menu (`menu.delete`, ressource `menu`).

### 24.2. Description : aucun HTML, aucun CSS

Le restaurateur écrit du texte simple (retours à la ligne, tirets pour une liste, mots en gras entre astérisques). `parseRichText` le convertit en STRUCTURE (blocs et morceaux de texte), `RichDescription` la dessine avec `<p>`, `<br>`, `<ul>`, `<li>` et `<strong>` seulement ; tout texte passe par React, qui l'échappe. Aucun `dangerouslySetInnerHTML`, aucun lien, aucun attribut venant du texte : une balise, un attribut d'événement, du CSS ou un lien `javascript:` s'affichent comme du texte ordinaire. En plus, la base refuse « < » et « > » dans le nom et la description (défense en profondeur) et le serveur refuse le HTML à l'entrée. Tests XSS : `rich-text.test.ts` (17 attaques) et `RichDescription.test.tsx` (aucune balise ni attribut hors de ceux du composant, HTML produit échappé).

### 24.3. Photo d'un menu

Même flux et mêmes contrôles qu'à la section 23.2 (préparation par le serveur avec noms générés, envoi direct par adresse d'envoi à usage unique, emplacement signé HMAC de domaine propre lié au restaurant ET au menu, enregistrement qui relit les fichiers, fichier invalide ou portant une position supprimé, 20 préparations par heure), dans le seau `menu-photos`, avec en plus : **image CARRÉE** (ratio 1:1, rognée au carré dans le navigateur ; le serveur exige largeur égale à la hauteur pour la photo et la miniature) ; photo de 1 200 px au plus, miniature de 400 px. Les anciens fichiers sont supprimés au remplacement ; la suppression du menu supprime ses fichiers. Écart connu : mêmes limites que la section 23.2 (pas de ré-encodage serveur ; fichiers orphelins possibles si l'enregistrement n'est jamais appelé). **Le chemin de la photo est posé, remplacé ou retiré par la fonction `set_menu_photo`** (réservée à la clé de service, appelée par `photo-registry.ts`, constat F7) : le propriétaire n'a plus de droit d'écriture sur `photo_path` ni sur `thumbnail_path`, même pour les effacer ; la fonction revérifie le propriétaire, l'état du restaurant, que le menu appartient au restaurant, et l'identité des deux fichiers relus (photo et miniature ensemble, ou retirées ensemble).

### 24.4. Tests de sécurité du prompt 15

Un restaurateur ne gère pas les menus d'un autre : appels directs de l'API (lecture, modification, suppression, ajout, déplacement vers une catégorie étrangère, fichiers) et pages 404 (`tests/supabase/menu-management.test.ts`, `tests/e2e/menus.spec.ts`) ; politiques : `supabase/tests/database/29-menu-management.test.sql`.


## 25. Recherche publique (phase 16)

Mesures contre la menace M4 (« Abus de la recherche », section 4) pour `GET /api/search`, les deux fonctions SQL de recherche et le client de géolocalisation. Mesures de performance : [scalability.md](scalability.md), section 14.

| Sujet | Mesure | Preuve |
| --- | --- | --- |
| Surface publique | Deux fonctions `search_nearby_restaurants` et `search_restaurants`, **SECURITY INVOKER** (aucune fonction SECURITY DEFINER exposée), `search_path` vide, exécutables par `anon` et `authenticated` seulement, jamais par PUBLIC ; elles lisent deux vues du schéma `private` (ni la table des restaurants, ni le propriétaire, ni le statut) ; les listes fermées des tests 06 et 22 sont mises à jour | pgTAP `30-proximity-search`, `06-privileges`, `22-rls-posture` |
| Colonnes | **Sept**, dans cet ordre : `id`, `slug`, `name`, `thumbnail_path`, `distance_m`, `phone_country_code`, `phone_number`. Le serveur relit les lignes avec un schéma **strict** : une colonne en trop (fuite possible après une modification de la fonction) fait échouer la requête au lieu de partir vers le navigateur | pgTAP (signature) ; tests de la requête ; intégration `proximity-search` |
| Éligibilité | Contrôlée **à chaque requête** : restaurant actif, visible, abonnement actif **et non échu dans le temps**. Chaque statut non éligible est testé un par un (brouillon, en attente de paiement, inactif, suspendu, archivé, abonnement en attente, expiré, suspendu, annulé, en échec, et « actif » mais échu) | pgTAP `30-proximity-search` |
| Plafond de dix | Imposé **quatre fois** : la base ramène toute taille demandée à dix (nulle : dix ; zéro ou négative : un) ; le schéma de la route ramène à dix ; la route découpe la réponse ; le client lit au plus dix résultats par page. Profondeur maximale : cinquante | pgTAP ; tests du schéma, de la route, du client ; parcours |
| Paramètres | Schéma **strict** : un paramètre inconnu est refusé (422) — impossible de fabriquer des adresses uniques pour contourner le cache et frapper la base ; position `lat` et `lng` ensemble, bornes, point (0, 0) refusé ; nom de trois à soixante caractères, sans chevron ni caractère de contrôle ; identifiants de zone en uuid ; une **zone ou une position exigées** (un nom seul est refusé) ; curseur limité à 600 caractères | Tests du schéma et de la route |
| Jokers et injection | Requêtes **paramétrées** uniquement ; les caractères spéciaux de `LIKE` (`%`, `_`, barre oblique inverse) sont neutralisés : « %%% » ne renvoie rien, jamais toute la liste | pgTAP ; tests |
| Curseur | **Signé** par HMAC-SHA256 (préfixe de domaine propre) avec la position (distance ou nom, identifiant), la **profondeur** et les **critères de la recherche** (position arrondie, nom, zone) : impossible de le fabriquer, de l'appliquer à une autre recherche ou de franchir la profondeur maximale ; la distance du curseur n'a pas besoin d'une précision parfaite : **la base relit la distance exacte par l'identifiant** (l'API ne garde que quinze chiffres significatifs), d'où aucun doublon ni omission, même à égalité | Tests du curseur et de la route ; pgTAP (marches complètes) ; intégration (aller-retour JSON) |
| Limitation de débit | Deux compteurs par adresse IP : **toutes** les recherches (`publicSearch`, 60 par minute) et, en plus, les **pages suivantes** (`searchPages`, 30 par dix minutes) contre l'énumération page après page ; mode ouvert (une panne du limiteur ne bloque pas la recherche) ; 429 avec `Retry-After` | Tests de la route ; parcours (429 au-delà, nouvelle recherche toujours possible) |
| Vie privée de la position | Arrondie à **trois décimales** (environ 110 m) par le navigateur **dès la réponse de la géolocalisation**, puis de nouveau par le serveur : la position précise ne figure ni dans l'adresse, ni dans les journaux de la plateforme, ni dans la clé de cache. Le serveur ne l'enregistre pas ; le seul événement journalisé (`search_served`) ne porte ni position ni adresse IP | Tests (journaux, adresses) ; parcours (aucune coordonnée précise dans les requêtes) |
| Mémoire locale | Dernière position **arrondie** avec sa date dans le stockage local du navigateur, valable 24 heures, effaçable (« Oublier ma position ») ; stockage bloqué toléré ; jamais envoyée au serveur autrement que dans une recherche | Tests de la mémoire et du hook ; parcours |
| Demande d'autorisation | **Uniquement après un geste** du visiteur (clic sur le bouton), précision modeste, délai de dix secondes (garde-fou global de 45 secondes) ; refus, indisponibilité, délai dépassé et absence de l'API sont expliqués | Tests de la demande ; parcours (accordée, refusée, indisponible, délai, absente) |
| Localisation approximative | **Solution secondaire**, demandée par le visiteur après un échec de la position : le **serveur** lit les en-têtes géographiques de Vercel (`x-vercel-ip-latitude`, `-longitude`, `-city`, `-country`) et seulement sur Vercel (ou sur le serveur de test local à double verrou) : hors de là, ils sont librement falsifiables et ne sont jamais lus. Coordonnées arrondies à **deux décimales** (environ 1,1 km) ; **jamais de distance** (la route renvoie des distances nulles) ; ville nettoyée et bornée ; réponse `private, no-store` ; sans en-têtes : 404, jamais une position inventée. Le navigateur n'envoie aucune coordonnée dans ce mode | Tests de `client-geo` et de la route ; parcours |
| Cache | `public, s-maxage=30, stale-while-revalidate=60` : un restaurant devenu inéligible reste visible **90 secondes au plus** dans une réponse en cache (la base, elle, contrôle l'éligibilité à chaque requête qui l'atteint) ; aucun cookie dans la réponse ; la clé est l'adresse normalisée (position arrondie, paramètres dans un ordre fixe) | Tests de la route ; parcours |
| Taille de la réponse | Dix restaurants au pire cas : **12 Kio** au plus avant compression (une page typique : environ 6 Kio) | `response-size.test.ts` ; parcours |
| Miniatures | Adresses **signées** d'une heure (seaux privés), demandées en une seule requête ; une panne du stockage ne fait pas échouer la recherche (résultats sans photo) | Tests de la requête |
| Droit d'exécution de la normalisation | `private.search_normalize` est exécutable par `anon`, `authenticated` et `service_role` : PostgreSQL contrôle le droit du rôle qui exécute l'expression, y compris la **maintenance de l'index du nom** à chaque écriture d'un restaurant visible. **Défaut trouvé par la mesure** : sans ce droit, un propriétaire ne pouvait plus renommer son restaurant visible. Fonction pure (texte en entrée, texte en sortie) ; hors de l'API (schéma `private` non exposé) | pgTAP (le propriétaire renomme, le serveur modifie, la recherche suit) ; intégration (`private` injoignable) |
| Durée maximale | Le délai de la requête côté serveur est de 4 secondes ; la limite de durée du rôle `anon` de la base reste celle de Supabase (3 secondes par défaut) | Test de la requête |

Limites connues :

- Les numéros de téléphone des restaurants éligibles sont publics par conception (section 4, M4) : l'objectif est de limiter leur extraction massive. Un balayage par positions distinctes reste possible à raison de dix résultats par requête et de 60 requêtes par minute et par adresse IP ; la détection de ces balayages (zones distinctes par adresse IP) est étudiée en phase 12.
- Les en-têtes géographiques de Vercel : la documentation de Vercel ne dit pas s'ils sont écrasés quand le client en envoie. Ils ne servent qu'à **classer** des résultats pour le visiteur lui-même (aucune distance, aucun droit) : les falsifier ne donne aucun accès.
- Un nom cherché sans position, avec un pays, est classé par ordre alphabétique : il reste plus coûteux que la proximité (voir [scalability.md](scalability.md), section 14).

## 26. Pages publiques d'un restaurant (phase 17)

Mesures pour l'accueil, `/restaurants/[slug]` et `/restaurants/[slug]/menus` (surface lue par tout le monde, sans authentification). Rendu : [rendering-strategy.md](rendering-strategy.md) ; fonctionnalité : `src/features/public-pages`.

| Sujet | Mesure | Preuve |
| --- | --- | --- |
| Données lues | **Quatre vues publiques** seulement (`public_restaurants`, `public_restaurant_photos`, `public_menu_categories`, `public_restaurant_menus`), plus les noms des zones et du pays, avec le client **public** (rôle `anon`, aucun cookie, aucune clé de service). Colonnes listées une à une (jamais `*`) ; **la position précise du restaurant n'est même pas demandée** (la page n'affiche qu'une localisation en texte) | `load-public-restaurant.test.ts` ; `tests/security/public-pages.test.ts` |
| Colonnes des vues | Les quatre vues ont des colonnes **exactes**, vérifiées par pgTAP : ni propriétaire, ni statut, ni visibilité, ni abonnement, ni type de contenu ou poids des photos, ni état d'activation des menus. Une colonne en plus fait échouer le test **et** la lecture (schéma Zod **strict** de chaque ligne) | pgTAP `31-public-pages-views` ; tests de la lecture |
| Éligibilité | Contrôlée par les vues à chaque lecture (restaurant actif, visible, abonnement actif et non échu). Un restaurant **suspendu, expiré, archivé, brouillon ou inexistant** reçoit **la même réponse** : la page `404` de la langue, sans nom, sans statut, sans indice. Un identifiant d'URL qui n'a pas le format des nôtres (3 à 80 caractères : minuscules, chiffres, tirets isolés) répond 404 **sans aucune lecture** de la base | pgTAP ; `public-pages.spec.ts` (restaurants expiré, suspendu, inconnu, invalide) |
| Aucune donnée privée dans le HTML | Le cliché public ne contient que les colonnes des vues. Le HTML et les données de page (`RSC`) de la fiche et des menus sont vérifiés dans le navigateur : ni identifiant ni adresse du propriétaire, ni `owner_id`, ni `is_publicly_visible`, ni abonnement, ni coordonnées précises, ni `"status"` | `public-pages.spec.ts` ; `RestaurantPage.test.tsx` |
| Injection | Le nom, les plats et la description sont affichés par React (échappés) ; la description passe en plus par `RichDescription` (paragraphes, listes, gras ; aucun HTML, CSS ni lien). La base **refuse déjà `<` et `>`** dans le nom d'un restaurant, celui d'un menu et leurs descriptions (contraintes de table). Aucun `dangerouslySetInnerHTML` dans les pages publiques ni dans les composants qu'elles emploient. Testé avec des balises, `onerror`, `javascript:` et la syntaxe de lien | `RestaurantPage.test.tsx` ; `public-pages.spec.ts` ; `tests/security/public-pages.test.ts` |
| Liens externes | Tout `target="_blank"` porte `rel="noopener noreferrer"` (galerie, WhatsApp). Les liens WhatsApp et `tel:` sont construits **chiffre par chiffre** (norme E.164, 7 à 15 chiffres) : aucun texte venant d'une donnée n'entre dans une adresse ; un numéro inutilisable n'affiche **aucun** bouton | `contact.test.ts` ; test de sécurité des sources |
| Pages sans cookie ni état | Aucune lecture de cookie, d'en-tête ni de paramètre de requête ; aucune réponse ne pose de cookie : pages servies par le cache, identiques pour tous | `tests/security/public-pages.test.ts` ; en-têtes vérifiés sur le serveur de production |
| Images | Seaux **privés** : adresses **signées pour 24 heures** (au lieu d'une heure) pour les pages ISR, qui peuvent être servies après leur intervalle de régénération. `expireTime` (6 heures) borne la vie d'une page servie, donc **aucune image n'est servie expirée**. Compromis assumé : les adresses d'images d'un restaurant devenu inéligible restent valables **jusqu'à 24 heures** pour qui les a déjà reçues ; les pages, elles, répondent 404 dès la visite suivante (invalidation immédiate) | `tests/security/public-pages.test.ts` (durées) ; pgTAP |
| Invalidation immédiate | `revalidateTag(étiquette, { expire: 0 })` : aucun contenu périmé n'est servi après une modification, une suspension ou un archivage. L'échec de l'invalidation ne fait jamais échouer l'écriture (la page se régénère de toute façon en dix minutes au plus) et ne journalise aucune donnée | `restaurant-pages.test.ts` ; `public-pages.spec.ts` |
| Langues inconnues | Le gabarit de langue ne ferme plus ses paramètres (`dynamicParams`) : pour Next.js, un seul segment qui les ferme ferme **toute** la route, et les pages de restaurants jamais générées répondraient 404. **Chaque page statique qui ne dépend que de la langue la ferme elle-même** (accueil, recherche, connexion, inscription, mot de passe oublié, design system : une langue inconnue répond 404 sans génération). Pour les routes qui restent ouvertes (les fiches), un premier segment qui n'est ni une langue, ni `api`, ni `_next` est refusé par une **réécriture de `next.config.ts`** (évaluée par le routeur avant tout fichier, sans invoquer le proxy) vers la page « introuvable » dynamique : aucune génération, aucune entrée de cache. Personne ne peut donc remplir le cache avec « /zz/restaurants/x » ou « /zz-1 », « /zz-2 »... Les fichiers (icônes, `robots.txt`) et la racine ne sont pas touchés. L'ajout d'une entrée au matcher du proxy a été **écarté** : il changeait le traitement des requêtes d'action serveur redirigées (constaté par `tests/e2e/profile.spec.ts`) | `unknown-first-segment.test.ts` ; `public-pages.spec.ts` |
| Réponse nulle | Une panne de la lecture publique lève une erreur (page d'erreur générique, jamais de détail) ; elle n'est **pas** mise en cache (`unstable_cache` ne mémorise pas un échec) | `load-public-restaurant.test.ts` |

Limites connues :

- **Remplissage du cache par des identifiants d'URL valables** (« /fr/restaurants/aaa-1 », « -2 »...) : chacun coûte une lecture de la base et une entrée de cache de dix minutes, et les pages servies par le cache ne peuvent pas être limitées par adresse IP côté application. Contre-mesure à poser sur l'hébergement : une règle de débit du pare-feu de Vercel sur `/*/restaurants/*` (dépend du plan, question ouverte 21). Le coût d'une lecture est faible (quatre lectures en parallèle) et l'invalidation par étiquette ne dépend pas du nombre d'entrées.
- **Numéros de téléphone publics par conception** (section 4, M4) : la fiche d'un restaurant les affiche. L'extraction massive est freinée par la recherche (section 25), pas par la fiche.
- **Aucun compteur de consultations** : `generateStaticParams` ne renvoie rien (voir le prompt 21).


## 27. Paiements et abonnements (phase 18)

Mesures pour le paiement de l'abonnement, la route `POST /api/webhooks/payments/[provider]` et la page « Abonnements ». Conception complète : [payments.md](payments.md) ; fonctionnalité : `src/features/subscriptions` ; briques : `src/lib/payments`. **Aucun prestataire de production n'est intégré** (payments.md, section 1) : les mesures sont éprouvées avec le prestataire simulé.

| Sujet | Mesure | Preuve |
| --- | --- | --- |
| Confirmation d'un paiement | **Seul un webhook signé, vérifié et rapproché de la base** confirme un paiement. La page de retour, l'adresse, un paramètre, un cookie ou une action du navigateur ne confirment rien ; la page de retour **lit la base** | `tests/e2e/payments.spec.ts` (« succès » dans l'adresse sans effet, activation sans webhook refusée) |
| Authentification du webhook | Aucune session : la **signature HMAC-SHA256 du corps brut**, comparée **en temps constant**, et l'**horodatage** (fenêtre de 300 s) sont contrôlés AVANT toute lecture du contenu. Signature absente, fausse ou périmée : **401, corps vide**, motif dans les journaux seulement | `provider-contract.test.ts`, `webhook-route.test.ts`, `payments.spec.ts` |
| Rejeu et doublon | Un événement (`provider_code`, `provider_event_id`) n'est traité qu'**une fois** (contrainte d'unicité) ; un second événement de succès pour un paiement déjà confirmé n'a **aucun effet** ; un échec tardif ne défait **jamais** un paiement confirmé | `32-payments-processing.test.sql`, `payments-flow.test.ts`, `payments.spec.ts` |
| Montant | **Aucun montant n'est accepté du navigateur** : le schéma strict de l'action le refuse, et `begin_subscription_payment` relit le prix dans `pricing_plans` (version en vigueur, devise du pays, entier en unité minimale). Le montant d'un événement est comparé à celui de la base : différent, **rien n'est activé** (événement conservé « ignoré », audit `payment.reject`) | `start-payment-action.test.ts`, `payments.spec.ts` (requête d'action modifiée), pgTAP |
| Aucune écriture client | Aucun GRANT d'écriture, RLS forcée, déclencheurs de garde : un restaurateur ne peut ni activer un abonnement, ni créer ou confirmer un paiement, ni fabriquer un événement ; **les deux fonctions de traitement ne sont exécutables que par `service_role`** (ni `anon`, ni `authenticated`, ni `PUBLIC`) | pgTAP 32, 06, 18, 22 ; `payments-flow.test.ts` (API réelle) |
| Clé de service | Utilisée **seulement** dans `payment-records.ts` : démarrage d'un paiement (APRÈS `safeAction` : identité et propriété du restaurant) et traitement du webhook (APRÈS la signature). Exception documentée à la règle 6 de la section 3, comme `markPendingPayment` | revue ; règle ESLint sur `supabase/admin` |
| Lecture de ses paiements | RLS : le propriétaire du restaurant, ou la permission `payments:read_all`. La charge brute des opérations n'est pas lisible par l'API. La page de retour d'un paiement d'autrui répond **le même « introuvable »** qu'une référence inventée | pgTAP 18 et 32 ; `payments.spec.ts` |
| Atomicité | Paiement, journal, abonnement, restaurant et audit changent **dans une seule transaction SQL** ; verrous dans le même ordre partout (abonnement, puis paiement) : pas d'interblocage ni d'état à moitié appliqué | `32-payments-processing.test.sql` |
| Double paiement | Index unique partiel (**une tentative en attente par abonnement**) ; une tentative de plus de 30 minutes est abandonnée par la suivante ; un succès tardif sur une tentative abandonnée est **honoré** (l'argent est reçu) | pgTAP 32 ; `payments.spec.ts` |
| Redirection | L'adresse renvoyée par le prestataire n'est suivie que si elle est en `https` sans identifiant, ou de l'origine du site : jamais `javascript:`, `data:` ni `http:` vers un autre hôte | `start-payment.test.ts` |
| Limitation de débit | Démarrage d'un paiement : 10 par 10 minutes et par utilisateur (mode fermé) ; webhook : 600 par minute et par adresse IP (mode ouvert : un événement n'est pas perdu si le limiteur tombe, la signature protège) ; corps limité à 64 Ko, **lu en flux** (un en-tête de taille menteur ne force pas une lecture sans fin) | `start-payment-action.test.ts`, `webhook-route.test.ts` |
| Données personnelles | Aucune donnée de carte ne transite par nos serveurs. La charge conservée est **expurgée** par l'adaptateur (type, montant, devise : ni téléphone, ni nom, ni e-mail) et validée par un schéma strict. Les journaux ne contiennent ni corps, ni signature, ni secret, ni numéro | `provider-contract.test.ts` ; `payments.spec.ts` (relecture du journal du serveur) |
| Secret du prestataire | Variable d'environnement validée au démarrage, **jamais côté navigateur** (ni préfixe `NEXT_PUBLIC_`), ajoutée à la liste des secrets connus ; scanner de secrets étendu à son nom | `payment-env.test.ts`, `scan-secrets.mjs` |
| Prestataire simulé | **Refusé au démarrage** si `APP_ENV=production` ; la route le traite alors comme un prestataire inconnu (404). Sans prestataire activé, la page affiche « le paiement ouvrira bientôt » et aucun bouton | `payment-env.test.ts`, `registry.test.ts`, `subscription-ui.test.tsx` |
| Environnement de SasPay | `SAASPAY_ENVIRONMENT` vaut `sandbox` par défaut ; la clé doit commencer par `sk_test_` (bac à sable) ou `sk_live_` (production) ; `production` (argent réel) n'est permis que si `APP_ENV=production`, et le bac à sable est **refusé** en production (des paiements simulés y activeraient des abonnements gratuits) ; le secret du webhook ne peut pas être la clé d'API. Les adresses de SasPay sont fixées dans le code | `saaspay-env.test.ts` ; `saaspay.test.ts` |
| Appel à SasPay | Clé d'API en en-tête, **jamais suivie en redirection** (`redirect: error`) ; délai de 15 secondes ; adresse de paiement renvoyée acceptée seulement en https, sans identifiants, sur `saspay.me` ou un sous-domaine ; toute erreur est rendue neutre (ni corps de réponse, ni nom, ni e-mail, ni clé) | `saaspay.test.ts` |
| Identité du restaurateur transmise à SasPay | Décision du propriétaire du 24/11/2026 : son nom et son e-mail, **les siens seulement**, lus dans son profil sous la RLS **avant** de créer la tentative, transmis à SasPay, **jamais** journalisés ni enregistrés dans les tables de paiement ; le restaurateur en est informé avant de choisir comment payer (cinq langues) ; mention à ajouter à la politique de confidentialité avant l'ouverture | `start-payment-identity.test.ts` ; `saaspay-flow.test.ts` ; `pay-panel-identity.test.tsx` |
| Téléphone du payeur | Présent dans les webhooks de SasPay (`msisdn`) : **écarté dès la lecture**, jamais en base (événements, opérations, audit) ni dans les journaux | `saaspay.test.ts` ; `saaspay-webhook.test.ts` ; `saaspay-flow.test.ts` |
| Montant payé | Une activation exige que le montant **demandé** (`amount`) égale le prix de la base ; si le payeur a déboursé **moins** que ce montant, c'est ce plus petit montant qui est annoncé et la base refuse. Fonctionne dans les deux modes de frais (`ADD_ON`, `DEDUCTED`) | `saaspay.test.ts` ; `saaspay-flow.test.ts` |
| Paiement non rapproché | Un webhook sans notre référence n'est **pas perdu** : conservé « ignoré » avec une trace d'audit `payment.reject`, pour un rapprochement à la main | `saaspay-flow.test.ts` |
| Audit | Chaque transition est écrite dans `audit_logs` **dans la même transaction** : `payment.start` (action serveur), `payment.confirm`, `payment.fail`, `payment.cancel`, `payment.abandon`, `payment.reject`, `subscription.activate`, `subscription.extend`, `restaurant.activate`, `refund.confirm`, `refund.fail` | pgTAP 32 ; `payments-flow.test.ts` |

Limites connues :

- **SasPay validé en bac à sable seulement** : la vraie signature (en-têtes d'une livraison reçue), un échec de paiement réel et la couverture du compte de production n'ont pas encore été observés, et **SasPay a facturé les frais au payeur malgré la demande « frais prélevés sur le montant »** (payments.md, sections 1.3 et 17). Aucune activation en production avant ces vérifications.
- **Un paiement reçu pendant une suspension** prolonge la période mais **laisse l'abonnement suspendu** (alerte d'audit `needs_review`) : l'administration décide (prompts 20 et 21).
- **Un remboursement ne raccourcit pas l'abonnement** : décision de gestion à confirmer (payments.md, section 14).
- **Journal financier immuable** : les essais automatiques laissent des lignes de paiement en base locale jusqu'au prochain `supabase db reset`.


## 28. Tâches planifiées et notifications (phase 19)

Mesures pour l'expiration automatique des abonnements, la route `GET /api/cron/expire-subscriptions`, le centre de notifications et l'envoi d'e-mails. Exploitation : [runbooks/cron.md](runbooks/cron.md).

| Mesure | Détail | Preuve |
| --- | --- | --- |
| Authentification de la tâche | `Authorization: Bearer <CRON_SECRET>` (32 caractères au moins), comparé **à temps constant** (empreintes SHA-256 + `timingSafeEqual`) **avant** tout accès à la base. Absent, mal formé, faux, secret dans l'adresse ou dans un autre en-tête : `401` **sans corps**. Secret attendu absent ou trop court : tout est refusé (fermé par défaut) | `cron-auth.test.ts`, `cron-route.test.ts`, `expiration.spec.ts` |
| Méthodes | Seul `GET` est accepté ; `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` **et `HEAD`** répondent `405` (`HEAD` est déclarée : sans cela Next.js la ferait répondre par `GET` et exécuterait la tâche), même avec le bon secret | `cron-route.test.ts`, `expiration.spec.ts` |
| Clé de service limitée | Le client `service_role` n'est créé qu'**après** la vérification du secret ; les six fonctions SQL de la tâche sont exécutables par `service_role` **seulement** (ni `anon`, ni `authenticated`, ni `PUBLIC`) | pgTAP 33 |
| Réponse et journaux | La réponse ne porte que des **compteurs** (jamais d'identifiant, d'adresse, de nom, de secret ni de message d'erreur), `Cache-Control: no-store`. Les journaux : événement, compteurs, **codes** SQLSTATE ; jamais le secret, l'en-tête reçu, une adresse e-mail ou un nom. Un appel refusé n'écrit rien en base (pas d'amplification d'écriture par un attaquant) | `cron-route.test.ts`, `email-delivery.test.ts` |
| Horloge de confiance | L'échéance est comparée à l'**horloge de la base** (`clock_timestamp()`), jamais à une valeur envoyée par un navigateur. **Filet de sécurité** : la recherche et les pages publiques comparent aussi l'échéance à chaque lecture (`expires_at > now()`) : un restaurant échu n'apparaît jamais, même si la tâche a du retard ou a échoué | pgTAP 33 ; `expiration-flow.test.ts` ; `expiration.spec.ts` |
| Concurrence | `FOR UPDATE SKIP LOCKED` (abonnements) et bail de 15 minutes (e-mails) : des exécutions simultanées ne traitent jamais la même ligne ; clés d'unicité sur les notifications ; point de sauvegarde par ligne | pgTAP 33 ; `expiration-flow.test.ts` (4 exécutions simultanées) |
| Notifications : lecture | Un utilisateur ne lit que **les siennes** (RLS `notifications_select_own`) et ne modifie que `read_at` (privilège de colonne + déclencheur `notifications_b_guard_update`, qui protège aussi les quatre colonnes d'envoi) ; le serveur seul les crée et les supprime | pgTAP 33, 21 ; `expiration-flow.test.ts` |
| Notifications : contenu | La charge utile (`payload`) ne porte que des jours et une échéance, **aucune donnée personnelle** ; le nom du restaurant est relu sous la RLS à l'affichage. L'adresse e-mail n'est lue par le serveur que pour l'envoi (fonction `claim_pending_emails`, `service_role`) : jamais copiée dans `notifications`, ni dans un journal, ni dans un code d'erreur | `email-delivery.test.ts`, pgTAP 33 |
| E-mails | Texte seul (aucune balise, aucun risque d'injection) ; sujet sur une ligne (sauts de ligne remplacés, y compris Unicode) ; expéditeur fixé par le code (adresse de `SMTP_FROM`, nom « Voiresto ») ; en-tête `Auto-Submitted`. Hors serveur local, **le chiffrement est exigé** (TLS dès la connexion, ou STARTTLS obligatoire, TLS 1.2 au moins) : sans lui l'envoi échoue plutôt que d'exposer le mot de passe SMTP. Délais de 10 à 20 secondes | `smtp-transport.test.ts`, `email-templates.test.ts`, `email-smtp.test.ts` |
| Variables SMTP | Facultatives ; `SMTP_HOST`, `SMTP_PORT` et `SMTP_FROM` ensemble, `SMTP_USER` et `SMTP_PASSWORD` ensemble ; hôte sans schéma ni chemin ; adresse d'expéditeur seule ; aucun caractère de contrôle dans l'identifiant et le mot de passe (injection de commande SMTP) ; `SMTP_PASSWORD` dans la liste des secrets connus (jamais `NEXT_PUBLIC_`) et dans le scanner de secrets | `smtp-env.test.ts`, `scan-secrets.mjs` |
| Compteur de la cloche | Action serveur `unreadCountAction` : authentifiée, schéma strict (aucun champ), limitée à 30 par minute et par utilisateur (mode ouvert : une panne du limiteur ne casse pas l'en-tête) ; interrogation toutes les minutes, en pause hors ligne et onglet masqué, arrêtée après 5 échecs de suite | `notification-actions.test.ts`, `notification-ui.test.tsx` |
| Audit | `subscription.expire`, `restaurant.deactivate` (acteur : le système, motif `subscription_expired`) et `restaurant.activate` (motif `subscription_renewed`), écrits **dans la même transaction** que le changement | pgTAP 33 ; `expiration-flow.test.ts` |

Limites connues :

- **Détection quotidienne** sur le plan gratuit de Vercel (précision de ±59 minutes) : le retard de passage est couvert par le filet de sécurité à la lecture, mais les **pages en cache** d'un restaurant échu peuvent être servies jusqu'à 10 minutes (invalidées dès le passage de la tâche).
- **Aucune relance de Vercel** après un échec : la reprise est celle du lendemain (ou d'un appel manuel avec le secret, ou du plan Pro).
- **E-mails « au moins une fois »** : si le serveur s'arrête entre l'envoi et la consignation, le message repart à la fin du bail (15 minutes).
- **Un restaurant désactivé volontairement** puis laissé expirer est réactivé par le paiement (le paiement exprime le souhait d'être visible).
- **Pas de Realtime** : le compteur de la cloche est interrogé (ADR-006). La session du navigateur est dans un cookie `httpOnly` que le client temps réel ne verrait pas.
## 29. Espace d'administration (phase 20)

Mesures de `/{langue}/admin` : gabarit et pages, actions serveur, politiques de la base et amorçage. Exploitation : [runbooks/admin-bootstrap.md](runbooks/admin-bootstrap.md). Migration : `20261203100000_admin_space.sql`.

| Mesure | Détail | Preuve |
| --- | --- | --- |
| Garde de chaque page | `requireAdminOrRedirect(langue, permission)` dans le gabarit (sans permission) **et dans chaque page** (avec la sienne) : visiteur vers la connexion ; administrateur à un seul facteur vers `/admin/mfa` ; tout autre refus : « introuvable », sans détail. L'espace est ouvert au rôle `admin` **ou** `superadmin` (`requireAdmin`) : `requireRole`, qui exige un rôle exact, aurait fermé la porte au superadministrateur | `admin-guards.test.ts`, `admin-page-guard.test.ts`, `admin.spec.ts` |
| Garde de chaque action | `safeAction` avec la permission précise : `users:suspend`, `roles:manage`, `permissions:grant`, `users:read` et `audit:read` (recherches). Schémas stricts, limite de débit `admin` (120 par minute, fermée en cas de panne), audit y compris des refus | `mutations.test.ts`, `search.test.ts`, `admin.spec.ts` (requêtes rejouées) |
| Double authentification | Application d'authentification (TOTP) de Supabase Auth. L'application exige le niveau `aal2` pour tout droit d'administration, lu par `auth.getClaims()`. **La base l'exige aussi** : `private.has_role` et `private.has_permission` n'accordent un rôle d'administration que si `private.admin_session_ok()` ; un appel direct à l'API avec le seul mot de passe n'ouvre rien | pgTAP 34 ; `admin.spec.ts` |
| Règle de la base hors hébergement | Sur un projet hébergé (émetteur de jeton en `https`), `aal2` est obligatoire. Sur une pile locale (`http`), un compte d'administration **sans aucune application configurée** garde ses droits (essais) ; dès qu'il en a une, `aal2` est exigé | pgTAP 34 |
| Dispense locale | `ADMIN_MFA_DISABLED=true` n'a d'effet que si `APP_ENV=local` ; ailleurs le démarrage est refusé. Absente : second facteur exigé | `admin-mfa-env.test.ts` |
| Essais du code | Cinq par dix minutes **et par compte** (`auth.second-factor`, fermé en cas de panne), en plus de la limite par adresse. Facteur choisi par le serveur ; le navigateur n'envoie que six chiffres. Journal : `user.mfa_enrolled`, `user.mfa_verified`, `user.mfa_refused`, jamais le code ni la clé | `second-factor.test.ts` |
| Session | 30 minutes d'inactivité et durée absolue (section 8, inchangées) | `admin.spec.ts` (29 puis 31 minutes) |
| Comptes | 20 par page, jamais la liste entière ; colonnes affichées seulement ; permissions individuelles lues pour qui peut les accorder seulement | `queries.test.ts` |
| Recherche et adresse de page | Le texte tapé (nom ou adresse e-mail) **ne va jamais dans l'adresse**, qui finit dans l'historique et les journaux de l'hébergeur : formulaire envoyé au serveur, cookie `httpOnly` de 30 minutes, témoin `s=1` dans l'adresse | `search.test.ts`, `admin.spec.ts` |
| Suspension | `profiles.is_active`, avec le client de l'administrateur (aucune clé de service) : effet dès la requête suivante, connexion refusée. Jamais son propre compte ; un superadministrateur n'est suspendu que par un superadministrateur. Le compte n'est **pas** « banni » dans Supabase Auth : le service répondrait « banni » même à un mauvais mot de passe | `mutations.test.ts`, pgTAP 34, `admin.spec.ts` |
| Rôles et permissions | `roles:manage` et `permissions:grant` sont **réservées** au superadministrateur : nul ne peut s'attribuer un rôle supérieur au sien. La base refuse de retirer le dernier superadministrateur et d'accorder une permission réservée. Retirer le rôle `admin` retire d'abord ses permissions | pgTAP 34, `mutations.test.ts`, `admin.spec.ts` |
| Audit des droits | Déclencheurs de la base : `role.grant`, `role.revoke`, `permission.grant`, `permission.revoke`, `user.suspend`, `user.reactivate`, avec l'état **avant et après**, même pour une écriture directe par l'API | pgTAP 34 |
| Journal consultable | `audit:read`, lecture seule ; ni empreinte d'adresse IP ni identifiant de requête ; noms des auteurs seulement avec `users:read` | `queries.test.ts`, `admin.spec.ts` |
| Clé de service | L'espace d'administration n'en ajoute aucun usage : lectures et écritures passent par la RLS. Seuls l'écriture du journal (`src/lib/security/audit.ts`) et le script local l'emploient | Revue du code |
| Amorçage | `scripts/create-superadmin.mjs`, lancé à la main, jamais exposé par une route ; refus d'une base distante sans confirmation de son hôte ; ne crée aucun compte ; clé jamais affichée | `create-superadmin.test.ts` |
| Journaux de développement | `logging.serverFunctions: false` : « next dev » affichait les arguments des actions serveur, dont le mot de passe et le code à six chiffres | `dev-logging.test.ts` |

Limites connues :

- **Première configuration de confiance** : tant qu'aucune application n'est configurée, qui connaît le mot de passe d'un compte d'administration peut configurer la sienne. La configurer juste après l'attribution du rôle.
- **Mot de passe oublié** : un compte à deux facteurs ne peut pas le changer avec le seul code reçu par e-mail (`insufficient_aal`) ; il faut d'abord réinitialiser le second facteur par le script.
- **Pas de notification** aux autres superadministrateurs lors d'un changement de droits ([roles-permissions.md](roles-permissions.md), section 6) : le journal en garde la trace.
- **Restaurants d'un compte suspendu** : réglé en phase 21 (section 30), ils sont masqués pendant la suspension.
- **Durée absolue** d'une session d'administration : celle de tous les comptes (`SESSION_MAX_AGE_DAYS`, 30 jours par défaut) ; une durée plus courte pour l'administration reste possible.

## 30. Gestion par l'administration (phase 21)

Principe : **toute écriture d'administration passe par une fonction de la base** (migration `20261204100000_admin_management.sql`) qui vérifie la permission, exige le motif et écrit le journal **dans la même transaction**. L'application vérifie la permission avant de l'appeler, la base la revérifie.

| Mesure | Détail | Preuve |
| --- | --- | --- |
| Garde de chaque page | Restaurants, modération, abonnements, paiements, statistiques : la permission précise est vérifiée avant toute lecture ; sinon « introuvable » | `management-access.test.ts`, `admin-management.spec.ts` |
| Garde de chaque action | `safeAction` avec la permission précise, schémas stricts, limite de débit `admin`, audit y compris des refus | `management-access.test.ts`, tests de chaque dossier de `src/features/admin` |
| Garde de la base | Fonctions `admin_*` : porte publique en SECURITY INVOKER, corps privé en SECURITY DEFINER ; `anon` n'a aucun droit d'exécution ; une session à un seul facteur n'a aucune permission | pgTAP 35, 06 et 22 |
| Écritures directes fermées | Le statut d'un restaurant (sauf archivage) et les abonnements ne se modifient plus par une écriture directe, même par un superadministrateur : pas de changement sans motif ni trace | pgTAP 15, 17 et 35 |
| Motif | Obligatoire (5 à 500 caractères, texte simple) pour toute sanction et toute action sur un abonnement ou un paiement ; non demandé pour une approbation | pgTAP 35, `csv-export.test.ts`, `management-controls.test.tsx` |
| Double confirmation | Suspension et désactivation d'un restaurant, rejet d'une fiche, désactivation d'un menu ou d'une catégorie, actions sur un abonnement, remboursement | `management-controls.test.tsx`, `admin-management.spec.ts` |
| Visibilité publique | Recalculée par la base après chaque action ; visible = restaurant actif, abonnement actif **et compte du propriétaire actif**. Les pages publiques sont régénérées aussitôt | pgTAP 35, `user-status-pages.test.ts`, `admin-management.spec.ts` |
| Désactivation administrative | Ni un renouvellement ni un paiement ne la défait ; un restaurant désactivé par l'administration ne se paie pas | pgTAP 35 |
| Modération après publication | Nouveaux restaurants, photos et descriptions sont visibles tout de suite puis vérifiés (décision du 03/12/2026). Un contenu rejeté disparaît du public, fichiers compris ; une description modifiée repasse en vérification | pgTAP 35, `moderation.test.ts`, `admin-management.spec.ts` |
| Remboursement | Permission réservée `payments:refund`. La demande est enregistrée **avant** l'appel au prestataire : jamais deux demandes en cours. Montant calculé par la base (reste dû). Réponse incertaine : la demande reste en attente. La confirmation vient du webhook | `payments.test.ts`, pgTAP 35 |
| Statistiques | Agrégats calculés en base (`admin_statistics`), jamais ligne à ligne ; gardés 60 secondes côté serveur ; un refus n'est jamais gardé | pgTAP 35, `statistics.test.ts` |
| Export CSV | Permission `exports:create` **et** permission de lecture de la liste ; 5 000 lignes au plus ; colonnes limitées ; formules de tableur neutralisées ; trace écrite avant la remise du fichier, sans le texte cherché. Pas d'export des comptes | `csv-export.test.ts`, `actions.test.ts`, pgTAP 35 |
| Données affichées | Pagination de 20 ; aucune charge utile du prestataire ni coordonnée du payeur dans la fiche d'un paiement | `payments.test.ts` |
| Clé de service | Les lectures passent par la RLS et les écritures par les fonctions `admin_*`. Seul usage ajouté : après une action autorisée et appliquée par la base, lire l'identifiant d'adresse du restaurant pour régénérer ses pages publiques | `moderation.test.ts`, revue du code (`services/revalidate.ts`) |
| Contexte restaurateur | Aucune action d'administration n'est réalisable par un restaurateur, même en rejouant la vraie requête | `management-access.test.ts`, `admin-management.spec.ts`, pgTAP 35 |

Limites connues :

- **Remboursement** : seulement si le prestataire le permet (SasPay ne le permet pas), et seulement la totalité du reste dû. Une confirmation arrivée avant l'enregistrement de la référence du remboursement serait ignorée : la demande resterait « en attente ».
- **Adresses de photos déjà signées** : une photo rejetée reste lisible par une adresse signée émise avant le rejet, jusqu'à son échéance.
- **Propriétaire** : il voit qu'un contenu est masqué ou son restaurant bloqué, sans le motif, et ne reçoit pas de notification.
- **Refus au journal** : une action refusée faute de permission est tracée sans auteur ni identifiant de la cible (comportement de `safeAction` depuis la phase 9, non modifié).

## 31. Administration de la plateforme (phase 22)

Principe : les **référentiels** (paramètres, tarifs, moyens de paiement, pays, niveaux, zones, publicités) restent écrits directement par l'API avec le compte de l'administrateur : les politiques RLS décident, et **un déclencheur journalise chaque écriture d'un compte connecté** (ancien et nouvel état). Les **mises en avant**, elles, passent par des fonctions de la base (permission, motif et journal dans la même transaction) ou par le paiement. Migrations : `20261204120000_platform_administration.sql` et `20261204130000_sponsored_restaurants.sql`.

| Mesure | Détail | Preuve |
| --- | --- | --- |
| Permissions | Publicités et mises en avant : `ads:manage`. Géographie : `geography:manage`. Langues : `settings:manage`. Tarifs et moyens de paiement : `pricing:manage` (réservée). Paramètres : `settings:manage_sensitive` (réservée). Page et action vérifient la même permission, la base la revérifie ; sinon « introuvable » | `platform-access.test.ts`, `admin-platform.spec.ts`, pgTAP 36 et 37 |
| Journal | Déclencheurs sur `countries`, `currencies`, `country_admin_levels`, `administrative_regions`, `country_payment_methods`, `pricing_plans`, `advertisements`, `platform_settings` : aucun chemin, ni l'interface ni un appel direct, ne les évite. Les actions de l'application sont journalisées aussi, refus compris | pgTAP 36, `platform-effects.exclusive.spec.ts` |
| Paramètres | Type, bornes et sensibilité imposés par la base : rayon des sponsorisés (1 à 100 km), photos par restaurant (1 à 8), jours de rappel (1 à 3 valeurs distinctes de 1 à 30), langues désactivées (jamais le français). Un visiteur ne lit que les langues désactivées et le nombre de photos (`platform_public_settings`) | pgTAP 36, `settings.test.ts` |
| Tarifs | Une version n'est jamais modifiée : `admin_create_price_version` (SECURITY INVOKER) clôt la précédente et crée la suivante, jamais dans le passé. Les abonnements et les paiements gardent le montant recopié | pgTAP 36, `pricing.test.ts` |
| Adresse d'une publicité | `https` vers un nom de domaine public seulement ; refusés : tout autre protocole (`javascript:`, `data:`, `http:`), identifiant ou mot de passe, adresse IP, nom local. Même règle au formulaire, au serveur et à l'affichage | `target-url.test.ts`, `admin-platform.spec.ts` |
| Image d'une publicité | Seau **privé** `ad-images` ; nom choisi par le serveur ; 512 Kio au plus ; le serveur relit le fichier et vérifie le type réel (WebP ou JPEG, jamais SVG) et le format 3 sur 1 ; un fichier refusé est supprimé. Lecture publique seulement pour une publicité active dans sa période, par adresse signée d'une heure | `advertisements.test.ts`, pgTAP 36 |
| Affichage des publicités | `GET /api/ads` : une publicité au plus, demandée **après** la page ; aucun script tiers, aucun cookie, aucune mesure d'audience ; limite de débit publique ; réponse en cache dans le seul navigateur du visiteur. Étiquette « Publicité », lien `rel="noopener noreferrer sponsored"`. Une panne ne montre rien | `ads-route.test.ts`, `AdBanner.test.tsx`, `platform-effects.exclusive.spec.ts` |
| Classement des sponsorisés | La proximité reste le critère principal : **une seule** place, la **deuxième**, pour un restaurant éligible (visible du public) à moins du rayon ; étiquette « Sponsorisé » ; une mise en avant échue disparaît à la lecture suivante. Calcul entièrement en base (`search_nearby_with_sponsored`) | pgTAP 37, `sponsored-route.test.ts`, `sponsored.test.tsx`, `platform-effects.exclusive.spec.ts` |
| Paiement d'une mise en avant | Même mécanique que l'abonnement : montant et devise relus dans `pricing_plans`, jamais reçus ; webhook signé, idempotent, contrôle du montant, de la devise et de la référence ; un remboursement total retire la mise en avant | pgTAP 37, `sponsorship-payment.test.ts` |
| Mise en avant offerte | `ads:manage`, **motif obligatoire**, auteur et date conservés sur la ligne et au journal ; double confirmation pour arrêter | pgTAP 37, `sponsored.test.ts`, `platform-effects.exclusive.spec.ts` |
| Recherche d'un restaurant à mettre en avant | `admin_find_sponsorship_candidates` : exige `ads:manage`, 3 à 100 caractères, caractères spéciaux neutralisés, ne rend que les restaurants visibles du public (nom, adresse de page) : aucun droit de lecture sur les fiches | pgTAP 37 |
| Géographie | Fermer un pays le retire des listes et des inscriptions ; une zone retirée n'est plus proposée mais reste liée à ses restaurants ; une zone ajoutée à la main porte la source « administration » | `geography.test.ts`, pgTAP 36, `platform-effects.exclusive.spec.ts` |
| Langues | Le français ne se désactive jamais. Une langue désactivée n'est plus proposée et ses adresses renvoient vers le français. En cas de panne de lecture, toutes les langues restent servies | `languages.test.ts`, `Header.test.tsx`, `platform-effects.exclusive.spec.ts` |
| Clé de service | Aucun nouvel usage dans l'administration. Le paiement d'une mise en avant et son expiration réutilisent les chemins serveur du paiement et de la tâche planifiée | revue du code |

Limites connues :

- **Arrêter une mise en avant dont le paiement est en attente** : si le prestataire confirme ensuite ce paiement, la mise en avant démarre quand même (l'argent a été reçu, même règle que pour un abonnement abandonné) ; l'administrateur peut alors l'arrêter de nouveau.
- **Restaurant suspendu ou expiré pendant sa mise en avant** : il n'est plus montré, mais le mois continue de s'écouler (ni report ni remboursement automatique).
- **Fiche d'un paiement (administration)** : la liste et le détail ne disent pas encore si le paiement concerne un abonnement ou une mise en avant.
- **Publicités** : aucune statistique d'affichage ni de clic (choix de vie privée et de légèreté) ; le ciblage par pays s'appuie sur la position approximative donnée par l'hébergeur.
- **Une seule place sponsorisée** : quand plusieurs mises en avant sont éligibles au même endroit, la priorité puis la proximité départagent ; les autres ne sont pas montrées en tête.
- **Place sponsorisée** : seulement pour une recherche « près de moi » à partir d’une position précise ; jamais pour une recherche par nom ou par zone, ni quand la position est déduite de l’adresse IP.
- **Réglages publics** (langues désactivées, nombre de photos) : gardés en cache jusqu'à un changement fait dans l'administration, qui les invalide aussitôt. Une valeur écrite directement dans la base, hors de ces écrans, n'est pas prise en compte toute seule. Si la base ne répond pas au moment de régénérer une page, celle-ci propose toutes les langues jusqu'au changement ou au déploiement suivant.

## 32. Référencement (phase 24)

| Menace | Mesure | Test |
| --- | --- | --- |
| Injection par les données structurées (nom ou description d'un restaurant fermant la balise) | Texte passé en enfant (aucun HTML brut) ; `<`, `>`, `&`, U+2028 et U+2029 écrits en séquences JSON | `src/features/seo/__tests__/json-ld.test.ts`, `tests/e2e/seo.spec.ts` |
| Fuite par le plan de site (restaurant suspendu, expiré, brouillon ; autres colonnes) | Vue privée à deux colonnes sur les seuls restaurants éligibles ; fonction bornée à mille lignes ; lecture validée par un schéma strict | pgTAP 39, `sitemap-robots.test.ts` |
| Adresse privée annoncée aux moteurs | Plan de site et métadonnées construits à partir des seules pages publiques ; `noindex` sur les espaces privés et l'authentification | `sitemap-robots.test.ts`, `tests/e2e/seo.spec.ts` |
| Image d'aperçu utilisée pour lire une autre ressource (SSRF) ou saturer le serveur | L'adresse lue est signée par le serveur, jamais fournie par le visiteur ; source de 2 Mo au plus, 40 millions de pixels au plus, délai de 8 secondes ; sortie de 300 Ko au plus, gardée en cache | `share-image.test.ts` |
| Image d'un restaurant inéligible | Même lecture que sa page : réponse 404 vide | `share-image.test.ts`, `tests/e2e/seo.spec.ts` |

`robots.txt` ne protège rien : chaque espace privé reste contrôlé par ses gardes côté serveur.

## 33. Application installable et mode hors connexion (phase 25)

Détail : [runbooks/pwa.md](runbooks/pwa.md).

| Menace | Mesure | Test |
| --- | --- | --- |
| Donnée privée gardée sur un appareil partagé (tableau de bord, administration, authentification, API, paiement) | Liste blanche : seules les pages publiques de restaurant, les fichiers de l’application et les images publiques sont gardés ; réponses « no-store », « private » ou en échec jamais gardées ; aucune photo affichée par un espace privé | `cache-rules.test.ts`, `tests/e2e/pwa.spec.ts` |
| Consultations visibles après déconnexion | Pages, photos et liste des consultations effacées à la déconnexion réussie | `SignOutPurge.test.tsx`, `recent-store.test.ts`, `pwa.spec.ts` |
| Paiement ou modification partant sans réseau, ou plus tard à l’insu de la personne | Champs et boutons désactivés avec un message ; aucune file d’envoi différé ; seul le serveur confirme | `components.test.tsx`, `pwa.spec.ts` |
| Information périmée prise pour à jour (horaires, prix d’un plat, restaurant suspendu) | Réseau d’abord ; une copie servie le dit, avec sa date ; copies de 30 jours au plus | `pwa.spec.ts` |
| Service worker défectueux qui reste en place | `/sw.js` servi sans cache et vérifié sans le cache HTTP ; nouvelle version proposée ; procédure de retrait documentée | `pwa.spec.ts` |
| Message envoyé au service worker pour lui faire garder une autre adresse | Seules les adresses de restaurant de notre origine et les images de la liste blanche sont acceptées | `cache-rules.test.ts` |

Limite connue : un restaurant suspendu ou expiré reste lisible, **hors connexion seulement** (ou après 4 secondes sans réponse du réseau), sur un appareil qui l’avait consulté, avec la mention « Données enregistrées ».

La politique de sécurité des contenus autorisait déjà `worker-src 'self'` et `manifest-src 'self'` : elle n’a pas été assouplie.

