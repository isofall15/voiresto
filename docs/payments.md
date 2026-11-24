# Paiements et abonnements (phase 18)

Ce document décrit comment un restaurateur paie son abonnement, comment la plateforme le sait, et ce qui a été vérifié (ou non) auprès du prestataire de paiement. Il complète l'ADR-004 de `docs/architecture.md` (principes), `docs/pricing-currency-policy.md` (prix et devises) et `docs/security.md`, section 27 (règles de sécurité).

## 1. État de l'intégration du prestataire (À LIRE EN PREMIER)

**SaaSPay n'est PAS intégré.** Le prestataire de production n'a pas pu être confirmé ni documenté de façon suffisante. Conformément au prompt 18 (« si la documentation est inaccessible ou incomplète, arrête-toi, documente l'état, implémente l'architecture avec un prestataire simulé »), la phase livre :

- l'architecture complète et testée (interface, registre, webhook, machine d'états, parcours du restaurateur) ;
- un **prestataire simulé** (`MockProvider`, code `mock`), utilisable uniquement hors production ;
- **aucun adaptateur de production** : `src/lib/payments/providers/saaspay.ts` n'existe pas, et aucune ligne du code n'imagine l'API d'un prestataire (CLAUDE.md, section 8).

**Conséquence : en production, aucun paiement n'est possible tant qu'un adaptateur n'est pas écrit et activé.** La page « Abonnements » le dit clairement au restaurateur (message « le paiement en ligne ouvrira bientôt ») et aucun bouton de paiement n'est affiché.

### 1.1 Ce qui a été vérifié (24/11/2026)

Recherche de « SaaSPay » sur le web : **aucun site officiel, aucune documentation ni aucun dépôt ne porte ce nom exact.** Le seul service documenté dont le nom approche est **« SasPay »**, avec une orthographe différente (un seul « a » après « S ») :

- site : <https://saspay.me> ;
- documentation : <https://docs.saspay.me> (référence d'API, webhooks, environnement d'essai).

**Rien ne prouve que « SasPay » soit le « SaaSPay » du cahier des charges.** L'identité du prestataire doit être confirmée par le propriétaire (voir 1.3). Les faits ci-dessous sont ceux qui figurent dans la documentation publique de SasPay, relevés tels quels, sans extrapolation :

| Sujet | Ce que dit la documentation |
| --- | --- |
| Authentification | Clé secrète en en-tête `Authorization: Bearer`, préfixes `sk_test_` (essai) et `sk_live_` (production) |
| Adresses de base | `https://api.saspay.me/api/v1` (production) et `https://sandbox-api.saspay.me/api/v1` (essai) |
| Création d'un paiement | `POST /payments/softpay/` (paiement mobile direct) et `POST /checkout-sessions/` (page de paiement hébergée) |
| Vérification d'un paiement | `GET /payments/{id}/verify/` |
| Signature des webhooks | En-tête `X-Webhook-Signature` : HMAC-SHA256, en hexadécimal, de la chaîne `{horodatage}.{corps brut}` ; en-tête `X-Webhook-Timestamp` |
| Rejeu | Fenêtre de 300 secondes autour de l'horodatage |
| Nouvelles tentatives | 5 tentatives, délai de réponse de 15 secondes |
| Adresse du webhook | Configurée uniquement dans le tableau de bord du prestataire |
| Environnement d'essai | Oui (adresse `sandbox-api`) ; numéros de test dont le dernier chiffre décide du résultat : 0 réussite, 1 échec, 2 solde insuffisant, 9 en attente |

### 1.2 Ce qui manque (donc rien n'est supposé)

- l'éditeur du service, sa forme juridique et les pays réellement couverts (le cahier vise Wave, Orange Money, MTN MoMo et les cartes, dans 24 pays) ;
- les moyens de paiement réellement disponibles par pays derrière la documentation (liste exacte, codes de méthode) ;
- **l'existence et le format d'un remboursement** (aucun point d'entrée documenté) ;
- l'unité des montants (unité minimale ou unité entière) et la liste des devises acceptées ;
- les codes HTTP attendus en réponse à un webhook (succès, rejet) ;
- les frais appliqués ;
- les numéros de carte d'essai ;
- la description d'API complète (le fichier OpenAPI publié est tronqué).

### 1.3 Ce que le propriétaire doit faire pour débloquer la production

**Décision du propriétaire du 24/11/2026 (identité)** : « SaaSPay » du cahier des charges est bien **« SasPay » (saspay.me)**. Le point 1 ci-dessous est donc réglé ; restent le contrat ou l'accès à l'environnement d'essai (clé `sk_test_`) et les réponses aux points de 1.2, sans lesquels l'adaptateur de production ne peut pas être écrit ni éprouvé (CLAUDE.md, section 8 : ne jamais inventer l'API d'un prestataire).


1. **Confirmer** que « SaaSPay » du cahier des charges est bien « SasPay » (saspay.me), ou donner le site officiel du prestataire voulu.
2. **Fournir** le contrat ou un accès à l'environnement d'essai, avec les réponses aux points de 1.2 (unité des montants, devises, pays, remboursement, codes de réponse des webhooks).
3. Alors seulement, un adaptateur `providers/saaspay.ts` sera écrit **contre la documentation confirmée**, testé en environnement d'essai, puis activé par la variable `PAYMENT_PROVIDERS` (section 11). Rien d'autre ne change : le reste du code ne connaît que l'interface (section 4).

## 2. Vue d'ensemble

```text
Navigateur                    Serveur Nearesto                         Prestataire
    │  « Payer » (méthode)         │                                        │
    ├────────────────────────────▶ │ 1. action serveur (authentifiée) :     │
    │                              │    prix recalculé depuis pricing_plans │
    │                              │    paiement « pending » (référence     │
    │                              │    interne unique) créé par la base    │
    │                              │ 2. provider.createPayment() ─────────▶ │
    │ ◀── redirection (adresse du prestataire, vérifiée https) ───────────┤
    │  … paiement chez le prestataire …                                     │
    │                              │ ◀── 3. POST /api/webhooks/payments/x ──┤ (signé)
    │                              │    signature, horodatage, idempotence, │
    │                              │    référence + montant attendu,        │
    │                              │    UNE transaction SQL : paiement,     │
    │                              │    abonnement, restaurant, audit       │
    │  page de retour (lit la base, jamais l'adresse) ◀─ actualisation toutes les 3 s
```

Règle centrale : **seul un webhook signé, vérifié et rapproché de la base peut confirmer un paiement.** La page de retour, l'adresse, un paramètre, un cookie ou une action du navigateur ne confirment rien.

## 3. Où est quoi

| Élément | Fichier |
| --- | --- |
| Interface du prestataire, erreurs | `src/lib/payments/provider.ts` |
| Registre (quel prestataire pour quel moyen et quel pays) | `src/lib/payments/registry.ts` |
| Prestataire simulé | `src/lib/payments/providers/mock.ts` |
| Signature HMAC, comparaison en temps constant | `src/lib/payments/signature.ts` |
| Choix du prix, calcul de la période | `src/lib/payments/pricing.ts` |
| Machines d'états (abonnement, paiement) | `src/lib/payments/state-machine.ts` |
| Événement normalisé (schéma strict) | `src/lib/payments/webhook-event.ts` |
| Route du webhook (fine) | `src/app/api/webhooks/payments/[provider]/route.ts` |
| Traitement du webhook | `src/features/subscriptions/services/webhook-route.ts` |
| Démarrage d'un paiement | `src/features/subscriptions/services/start-payment.ts`, `actions/start-payment.ts` |
| Pages (abonnements, retour) | `src/app/[locale]/(dashboard)/dashboard/subscriptions/` |
| Fonctions SQL | migration `20261124120000_payments_processing.sql` |
| Simuler un prestataire en local | `scripts/payments/send-mock-event.mjs` (`npm run payments:mock-event`) |

## 4. Interface d'un prestataire

```ts
interface PaymentProvider {
  readonly code: string;                       // 'mock', plus tard 'saaspay'
  supports(input: { method: PaymentMethod; countryIso2: string; currency: string }): boolean;
  createPayment(input: CreatePaymentInput): Promise<CreatedPayment>;     // { providerReference, redirectUrl }
  verifyWebhook(input: { rawBody: string; headers: Headers; now: Date }): WebhookVerification;
  interpretEvent(rawBody: string): PaymentEvent;                         // événement NORMALISÉ, charge expurgée
  refund?(input: RefundInput): Promise<RefundResult>;                    // seulement si le prestataire le permet
}
```

- **`verifyWebhook`** reçoit le corps BRUT (jamais un JSON déjà relu) : la signature porte sur les octets exacts. Elle vérifie la signature **en temps constant** et l'horodatage (fenêtre de 300 s). Elle ne renvoie jamais de détail : `{ valid: false }`.
- **`interpretEvent`** traduit la notification du prestataire en événement normalisé (`payment.succeeded`, `payment.failed`, `payment.canceled`, `payment.pending`, `refund.succeeded`, `refund.failed`). La charge utile conservée est **expurgée** : aucun numéro de téléphone, aucun nom, aucune donnée de carte.
- **`refund`** est facultatif : un prestataire qui ne rembourse pas ne l'implémente pas, et l'administration (prompt 21) n'offre alors pas le remboursement en ligne.
- Ajouter un prestataire ne modifie **ni la logique d'abonnement, ni le schéma** (`provider_code` est une donnée). Voir la section 12.
- **Aucune donnée de carte ne transite par nos serveurs** : les adaptateurs utilisent la page de paiement hébergée du prestataire.

## 5. Prix et période (calcul côté serveur uniquement)

Règles de `docs/pricing-currency-policy.md`, appliquées sans exception :

- le prix est lu dans `pricing_plans`, pour le produit `restaurant_base`, la **devise du pays du restaurant**, une période d'un mois, une version **active** et **en vigueur** (début ≤ maintenant < fin) ;
- les montants sont des **entiers dans l'unité minimale** de la devise (3 000 FCFA = `3000`, car le franc CFA n'a pas de décimale) ; aucun flottant, aucun taux de change ;
- **le navigateur n'envoie aucun montant** : l'action ne reçoit que l'identifiant du restaurant et le moyen de paiement. La fonction SQL `begin_subscription_payment` relit le prix elle-même, refuse une version de prix qui n'est plus en vigueur (`price_changed`) et ne prend **jamais** de montant en paramètre ;
- sans prix actif pour la devise : aucun paiement (`price_unavailable`) ;
- **période** : un renouvellement avant l'échéance prolonge **depuis la fin de la période en cours** (le restaurateur ne perd aucun jour) ; un paiement après l'expiration (ou le premier paiement) démarre **à la date de confirmation**. La période exacte est fixée **à la confirmation**, sous verrou, pas à la création (`covers_from` / `covers_to` d'un paiement en attente sont indicatifs). L'addition de mois se fait en UTC.

## 6. Parcours du restaurateur

1. **Tableau de bord → « Abonnements »** : une carte par restaurant, avec l'état (pictogramme + texte), la date d'échéance et un bouton **« Payer »** (premier paiement) ou **« Renouveler »** (abonnement déjà actif ou expiré), pictogramme de carte bancaire.
2. **Choix du moyen** : seuls les moyens actifs pour le pays du restaurant (`country_payment_methods.is_active`) **et** gérés par un prestataire activé sont proposés ; gros boutons avec pictogramme.
3. **Création du paiement** (action serveur `startPaymentAction`, `safeAction` + propriété du restaurant) : prix recalculé, paiement `pending` créé avec une **référence interne unique** (`PAY-…`, générée par la base), appel du prestataire, puis redirection vers l'adresse du prestataire. L'adresse est **vérifiée** : `https` sans identifiant, ou même origine que le site, ou **chemin du site** (`/fr/dashboard/...`, jamais `//hôte` ni `\`). Le prestataire simulé ramène le payeur par un chemin, donc sur n'importe quel port local. Seuls un restaurant **en attente de paiement ou actif** et un abonnement **non suspendu** peuvent être payés (la base le refuse sinon).
4. **Page de retour** (`/dashboard/subscriptions/return?ref=PAY-…`) : affiche l'état **lu dans la base** (en attente, confirmé, échoué, annulé), jamais déduit de l'adresse. Tant que le paiement est en attente, la page se rafraîchit toute seule (toutes les 3 secondes, 40 fois au plus), puis propose une vérification manuelle. Le paramètre `ref` ne donne accès qu'au propriétaire du paiement (RLS) ; tout autre visiteur voit « introuvable ».
5. **Historique** : paiements du restaurateur (date, restaurant, montant dans sa devise, état).

Un paiement `pending` de moins de 30 minutes bloque un second paiement pour le même abonnement (index unique partiel : pas de double clic ni de double paiement). Au-delà, il est considéré comme **abandonné** : la tentative suivante le passe à `canceled` (`failure_code = abandoned`) et en crée un nouveau. Si le prestataire confirme tout de même ce paiement abandonné (le restaurateur a payé après coup), **la confirmation est honorée** : l'argent a été reçu.

## 7. Le webhook : `POST /api/webhooks/payments/[provider]`

Ordre des contrôles (chacun refuse AVANT de passer au suivant ; aucune session n'est utilisée : la signature est la seule authentification) :

| # | Contrôle | Si échec |
| --- | --- | --- |
| 1 | Prestataire connu **et activé** | 404 |
| 2 | Limite de débit par adresse IP (condensée) | 429 + `Retry-After` |
| 3 | Taille du corps ≤ 64 Ko | 413 |
| 4 | Signature (HMAC en temps constant) et horodatage (≤ 300 s) | 401, **corps vide**, sans détail |
| 5 | Corps lisible et conforme au schéma strict de l'événement | 400 |
| 6 | Idempotence : l'événement (`provider_code`, `provider_event_id`) a-t-il déjà été traité ? | 200 (aucun effet) |
| 7 | Paiement retrouvé par **référence interne**, même prestataire, même devise, **montant attendu égal** à celui de la base | 200, événement conservé comme « ignoré » + alerte |
| 8 | Une seule transaction SQL : paiement, journal, abonnement, restaurant, audit | 500 : le prestataire réessaie |

**Codes de réponse.** Le prestataire réessaie sur toute réponse non 2xx : on répond donc 2xx dès que l'événement est **conservé** (même ignoré : un rejeu n'y changerait rien) et on répond 5xx seulement si l'événement n'a **pas pu être enregistré** (panne de base). Les codes exacts attendus par SasPay ne sont pas documentés (section 1.2) : ce tableau est celui de Nearesto.

| Code | Cas |
| --- | --- |
| 200 | traité, doublon, ou ignoré (référence inconnue, montant différent, événement sans effet) |
| 400 | corps illisible ou hors schéma, **après** une signature valide |
| 401 | signature absente, fausse ou périmée (aucun détail) |
| 404 | prestataire inconnu ou désactivé |
| 413 | corps trop gros |
| 429 | trop de requêtes |
| 500 / 503 | erreur interne ou base indisponible (le prestataire réessaie) |

**Journalisation.** `webhook_events` conserve l'événement (charge expurgée, état, nombre de tentatives, code d'erreur) ; `payment_transactions` (en ajout seul) conserve chaque opération financière ; `audit_logs` reçoit chaque transition (dans la même transaction SQL). Les journaux d'application ne contiennent que des identifiants techniques (prestataire, type d'événement, code de résultat) : ni corps, ni signature, ni numéro de téléphone.

**Après une confirmation**, le serveur invalide les pages publiques du restaurant (`revalidateRestaurantPagesById`, exigence de la phase 17) : sans cela une fiche devenue visible resterait introuvable jusqu'à dix minutes. Un échec de cette invalidation n'annule rien.

## 8. Idempotence (ADR-004), à trois niveaux

1. **Une référence interne unique par tentative** (`payments.internal_reference`, générée par la base, `PAY-` + 20 caractères hexadécimaux) : c'est la clé que le prestataire nous renvoie.
2. **Un événement n'est traité qu'une fois** : `webhook_events` est unique sur (`provider_code`, `provider_event_id`). Un rejeu, même simultané, attend la fin du premier et ne refait rien.
3. **Aucun effet répété** : la fonction SQL verrouille l'abonnement puis le paiement ; un paiement déjà `succeeded` ne prolonge **jamais** une deuxième fois, même si le prestataire envoie deux événements distincts.

## 9. Machines d'états

### 9.1 Abonnement (`subscription_status`)

Source de vérité : la fonction SQL `private.subscription_next_status(état, événement)`, **reprise à l'identique** dans `src/lib/payments/state-machine.ts` ; un test lit la migration et vérifie que les deux tables sont identiques (pas de dérive). Toute combinaison absente du tableau est **interdite**.

| État de départ | Événement | État d'arrivée |
| --- | --- | --- |
| `pending` | `payment_succeeded` | `active` |
| `pending` | `payment_failed` | `payment_failed` |
| `payment_failed` | `payment_succeeded` | `active` |
| `payment_failed` | `payment_failed` | `payment_failed` |
| `active` | `payment_succeeded` (renouvellement) | `active` |
| `active` | `payment_failed` (un renouvellement raté ne coupe pas la période payée) | `active` |
| `active` | `period_elapsed` (prompt 19) | `expired` |
| `active` | `suspend` (prompts 20-21) | `suspended` |
| `active` | `cancel` | `canceled` |
| `expired` | `payment_succeeded` | `active` |
| `expired` | `payment_failed` | `expired` |
| `expired` | `suspend` | `suspended` |
| `expired` | `cancel` | `canceled` |
| `suspended` | `payment_succeeded` (période prolongée, **statut inchangé**, alerte d'audit) | `suspended` |
| `suspended` | `payment_failed` | `suspended` |
| `suspended` | `reinstate` | `active` |
| `suspended` | `cancel` | `canceled` |
| `canceled` | `payment_succeeded` (nouvelle souscription) | `active` |
| `canceled` | `payment_failed` | `canceled` |

Les événements `period_elapsed`, `suspend`, `reinstate` et `cancel` sont définis ici pour que la table soit complète ; leurs déclencheurs (tâche d'expiration, administration) sont livrés aux prompts 19 à 21. Un restaurateur ne peut démarrer un paiement que pour un abonnement `pending`, `payment_failed`, `active`, `expired` ou `canceled` (jamais `suspended`).

**Visibilité** : un restaurant est visible si son statut est `active` ET son abonnement est `active` (déclencheurs de la phase 7, inchangés). Le premier paiement confirmé fait passer le restaurant `pending_payment` → `active` ; un restaurant `inactive`, `suspended` ou `archived` **ne change jamais de statut** à cause d'un paiement.

### 9.2 Paiement (`payment_status`)

| Départ | Événement | Arrivée |
| --- | --- | --- |
| `pending` | succès | `succeeded` |
| `pending` | échec | `failed` |
| `pending` | annulation / abandon | `canceled` |
| `failed`, `canceled` | succès tardif confirmé par le prestataire | `succeeded` |
| `succeeded` | remboursement partiel | `partially_refunded` |
| `succeeded`, `partially_refunded` | remboursement total | `refunded` |
| `succeeded`, `partially_refunded`, `refunded` | échec, annulation | **ignoré** (un paiement confirmé n'est jamais défait par un événement tardif) |

## 10. Remboursements

**Décision du propriétaire du 24/11/2026 : pas de remboursement pour l'instant.** Conséquences : aucun remboursement n'est lancé depuis Nearesto (le bouton réservé à l'administration prévu au prompt 21 n'est pas à livrer tant que cette décision n'est pas levée) et un remboursement **ne raccourcit jamais** l'abonnement. Le webhook garde seulement la capacité d'**enregistrer** un remboursement qu'un prestataire signalerait (par exemple fait depuis son tableau de bord), pour que la base reste exacte.


- Le webhook sait **enregistrer** un remboursement signalé par le prestataire (`refund.succeeded` : ligne dans `refunds`, opération `refund` dans `payment_transactions`, paiement `refunded` ou `partially_refunded`) et un remboursement échoué (`refund.failed`). La base garantit que le total remboursé ne dépasse jamais le montant payé (`validate_refund`).
- **Un remboursement ne raccourcit pas l'abonnement automatiquement** : c'est une décision de gestion (suspendre, annuler) prise par l'administration. Décision à confirmer par le propriétaire au prompt 21.
- **Initier** un remboursement auprès du prestataire est réservé à l'administration (prompt 21) et seulement si le prestataire le permet (`refund?` de l'interface) ; le prestataire simulé le permet pour les tests.

## 11. Variables d'environnement

| Variable | Rôle |
| --- | --- |
| `PAYMENT_PROVIDERS` | Liste (séparée par des virgules) des prestataires activés. Vide ou absente : **aucun paiement**. Valeur connue : `mock` (refusée si `APP_ENV=production`). |
| `PAYMENT_MOCK_WEBHOOK_SECRET` | Secret partagé du prestataire simulé (32 caractères au moins), exigé si `mock` est activé. **Serveur uniquement**, jamais préfixé `NEXT_PUBLIC_`. |

Le démarrage échoue, avec un message qui cite les noms de variables (jamais leurs valeurs), si `mock` est demandé en production ou sans secret. Un futur adaptateur ajoutera ses propres variables (clé secrète, secret de webhook) de la même façon : validées au démarrage, ajoutées à `SERVER_SECRET_NAMES`, jamais côté navigateur.

## 12. Ajouter un prestataire (marche à suivre)

1. Vérifier la documentation **officielle** (cette page, section 1) et consigner l'état dans ce document ; ne rien déduire de ce qui n'est pas écrit.
2. Créer `src/lib/payments/providers/<code>.ts` qui implémente `PaymentProvider` (jamais de logique d'abonnement dedans).
3. Ajouter le code à la liste connue de `registry.ts`, ses variables au schéma d'environnement et à `SERVER_SECRET_NAMES`.
4. Activer, pour les pays voulus, les lignes de `country_payment_methods` (`is_active`), après contrôle.
5. Tests : signature valide, falsifiée, absente, périmée ; événement doublon ; montant différent ; référence inconnue ; échec ; remboursement si pris en charge. Le même banc de tests (`provider-contract.test.ts`) s'applique à tout adaptateur.
6. Essai complet dans l'environnement d'essai du prestataire **avant** toute activation en production.

## 13. Sécurité : synthèse

| Menace | Parade |
| --- | --- |
| Faux webhook | Signature HMAC en temps constant, horodatage, corps brut ; 401 sans détail |
| Rejeu | Horodatage ≤ 300 s + idempotence par identifiant d'événement |
| Montant falsifié dans le navigateur | Aucun montant en entrée ; prix relu côté base |
| Montant falsifié dans un événement | Le montant attendu vient de `payments`, pas de l'événement : s'ils diffèrent, rien n'est activé |
| Activer sans payer | Aucun chemin d'écriture pour un client (RLS, déclencheurs) ; la fonction de traitement n'est exécutable que par `service_role` |
| Lire les paiements d'autrui | RLS : propriétaire du restaurant ou permission `payments:read_all` |
| Double paiement / double effet | Index unique partiel, verrous, idempotence à trois niveaux |
| Fuite de données | Charges expurgées, journaux sans corps ni numéro, aucune donnée de carte |
| Redirection ouverte | Adresse de redirection du prestataire validée (`https` ; adresse du site en local) |
| Prestataire simulé en production | Variable refusée au démarrage si `APP_ENV=production` ; la route le traite comme inconnu |

## 14. Questions ouvertes pour le propriétaire

1. ~~« SaaSPay » est-il « SasPay » (saspay.me) ?~~ **Oui (24/11/2026).**
2. Accès à l'environnement d'essai et réponses aux points de la section 1.2 (unité des montants, devises, pays, remboursement, codes de réponse des webhooks).
3. ~~Un remboursement doit-il raccourcir la période payée ?~~ **Non, et pas de remboursement pour l'instant (24/11/2026).**
4. Durée avant qu'un paiement non abouti soit considéré comme abandonné (30 minutes par défaut).

## 15. Essayer en local avec le prestataire simulé

1. Ajouter à `.env.local` (jamais versionné) : `PAYMENT_PROVIDERS=mock` et `PAYMENT_MOCK_WEBHOOK_SECRET=` suivi d'un texte aléatoire de 32 caractères au moins.
2. Activer un moyen de paiement pour le pays du restaurant (aucun n'est actif par défaut, car aucun prestataire réel n'est contrôlé) :
   `insert into country_payment_methods (country_id, method, is_active) select id, 'wave', true from countries where iso2 = 'SN';`
   (administration des pays : prompt 21).
3. Lancer l'application, ouvrir « Abonnements », payer un restaurant : on arrive sur la page de retour, **en attente**.
4. Jouer le prestataire : `npm run payments:mock-event -- PAY-… succeeded` (ou `failed`, `canceled`, `pending`, `refund-succeeded`, `refund-failed`). Le script relit le montant dans la base **locale**, signe l'événement et l'envoie à la vraie route. La page de retour se met à jour toute seule.

Le script **refuse** toute base qui n'est pas locale et `APP_ENV=production`.

## 16. Tests de la phase 18

| Niveau | Fichiers | Ce qui est vérifié |
| --- | --- | --- |
| pgTAP | `supabase/tests/database/32-payments-processing.test.sql` | Droits d'exécution (service_role seulement), machines d'états, refus de démarrage, prix relu, tentative unique et abandon, confirmation (paiement, journal, abonnement, restaurant, audit), doublon, montant ou devise ou prestataire différents, échec, annulation, succès tardif, abonnement expiré ou suspendu, remboursements, aucun chemin d'écriture client |
| Unitaires | `src/lib/payments/__tests__` | Machines d'états et **absence de dérive avec la migration**, prix par devise, période, signature, schéma de l'événement, **banc de tests commun à tout prestataire**, registre |
| Unitaires | `src/lib/env/__tests__/payment-env.test.ts` | Prestataire simulé refusé en production, secret exigé, secret jamais public |
| Unitaires et composants | `src/features/subscriptions/__tests__` | Démarrage d'un paiement, action (aucun montant accepté, limite de débit, audit), **route du webhook** (404, 429, 413, 401 sans corps, 400, 200, 500), écritures de paiement, redirections sûres, écrans |
| Intégration | `tests/supabase/payments-flow.test.ts` | Code TypeScript et fonctions SQL ensemble, avec la base, l'API et la RLS réelles |
| Parcours | `tests/e2e/payments.spec.ts` | Succès (restaurant visible), échec puis nouvel essai, annulation, abandon, double paiement refusé, renouvellement, deux restaurants ; sécurité (« succès » dans l'adresse, montant ajouté par le navigateur, activation sans webhook, signature absente, fausse ou périmée, montant différent, doublon, journal du serveur) ; accessibilité et petit écran |

Le journal financier est immuable : les essais d'intégration et de parcours laissent des lignes de paiement en base locale jusqu'au prochain `supabase db reset` (leurs restaurants sont archivés, donc invisibles). Les tests pgTAP qui supposent une base sans restaurant se lancent après une recréation de la base (`npm run test:db`).
