# Paiements et abonnements (phase 18)

Ce document décrit comment un restaurateur paie son abonnement, comment la plateforme le sait, et ce qui a été vérifié (ou non) auprès du prestataire de paiement. Il complète l'ADR-004 de `docs/architecture.md` (principes), `docs/pricing-currency-policy.md` (prix et devises) et `docs/security.md`, section 27 (règles de sécurité).

## 1. État de l'intégration du prestataire (À LIRE EN PREMIER)

**SasPay est intégré en bac à sable (24/11/2026) ; il n'est PAS ouvert en production.** « SaaSPay » du cahier des charges est « SasPay » (saspay.me), confirmé par le propriétaire. L'adaptateur `src/lib/payments/providers/saaspay.ts` est écrit contre la **spécification OpenAPI officielle** et éprouvé par **un paiement réel en bac à sable** (section 1.2 bis) : rien n'y est supposé. La phase livre :

- l'architecture complète et testée (interface, registre, webhook, machine d'états, parcours du restaurateur) ;
- un **prestataire simulé** (`MockProvider`, code `mock`), utilisable uniquement hors production ;
- l'**adaptateur SasPay** (code `saaspay`) : session de paiement hébergée, webhook signé, rapprochement par notre référence, 17 pays couverts, nom et e-mail du restaurateur transmis (décision du propriétaire), numéro de téléphone du payeur jamais conservé.

**En production, aucun paiement n'est possible tant que `PAYMENT_PROVIDERS` ne contient pas `saaspay`** (variable vide par défaut) : la page « Abonnements » dit alors au restaurateur « le paiement en ligne ouvrira bientôt » et n'affiche aucun bouton. Le bac à sable est refusé en production et la production hors production (section 11). **Conditions avant d'ouvrir** (détail en 1.3) : réponse de SasPay sur les frais (le payeur a déboursé les frais malgré `DEDUCTED`), un essai de paiement qui échoue, la vraie signature vérifiée sur un aperçu Vercel, la couverture du compte de production, la mention dans la politique de confidentialité.

Les sections 1.1 à 1.2 bis ci-dessous sont l'**historique** de la vérification (ce qui était documenté, ce qui manquait, ce qui a été observé) : elles justifient chaque règle de l'adaptateur.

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

### 1.2 bis Relecture de la spécification officielle (24/11/2026, après confirmation de l'identité)

La spécification OpenAPI **complète** est publiée à <https://docs.saspay.me/api-reference/openapi.json> (124 Ko ; l'ancienne remarque « fichier tronqué » du 1.2 est fausse) et chaque page existe aussi en Markdown (`/api-reference/webhooks.md`, `/llms.txt` en donne l'index). Faits **établis** par cette spécification :

| Sujet | Ce que dit la spécification |
| --- | --- |
| Montants | **Chaîne décimale en unité principale** : `"5000.00"` pour 5 000 XOF (les devises sans décimale gardent « .00 »). Nos montants entiers en unité minimale se convertissent avec les décimales de la devise. |
| Création | `POST /checkout-sessions/` (scope de clé `PAYIN` ou `BOTH`) : **obligatoires** `amount`, `currency`, `customer_email`, `customer_name` ; facultatifs `description`, `country` (ISO2), `customer_phone`, `return_url`, `metadata`, `expires_at`, `fee_charge_mode`. Réponse : `id` de la session, `checkout_url` (page hébergée où le client choisit son réseau et saisit son numéro : **aucune donnée de paiement ne passe par nos serveurs**), `status: PENDING`. **Pas d'`Idempotency-Key`** sur cet endpoint (un double appel crée deux sessions, sans conséquence financière). |
| Vérification | `GET /checkout-sessions/{id}/status/` (statut, `transaction_id`, `transaction_status`) et `GET /payments/{payment_id}/verify/` : revérifient l'état réel chez la passerelle. |
| Webhook | Enveloppe `{ "event", "data" }`. Événements utiles : `transaction.success`, `transaction.failed`, `transaction.cancelled` (+ `transaction.created`, `webhook.test`). `data` : `id` (transaction), `reference` (« TXN-… »), `status`, `amount` (demandé), `fee`, `charged`, `net_amount`, `fee_charge_mode`, `currency`, `country`, `network`, `msisdn` (**numéro de téléphone : à ne jamais conserver**). En-têtes : `X-Webhook-Signature` (HMAC-SHA256 hexadécimal de `{horodatage}.{corps brut}`), `X-Webhook-Timestamp`, `X-Webhook-Event`. Fenêtre de 300 s, comparaison en temps constant. Le secret n'est affiché **qu'une fois**, à la création du webhook (tableau de bord seulement). **C'est le format de signature que notre simulateur reproduit déjà.** |
| Erreurs | Erreur métier `{ "message", "code" }` ou enveloppe `{ "success": false, "error": { "detail" }, "code" }` ; 401 « Clé API invalide ». |
| Bac à sable | Environnement **séparé** (compte sandbox distinct du compte de production, sans KYC) : `https://sandbox-api.saspay.me/api/v1`, clés `sk_test_…`, dernier chiffre du numéro de test = résultat. |

**Lecture du SKILL.md de SasPay (guide d'intégration publié par le prestataire, déposé par le propriétaire dans `docs/saspay/SKILL.md`, non versionné) :** il confirme la spécification et ajoute des détails utiles, **sans répondre au rapprochement** (point 1 ci-dessous). Faits retenus : (a) les réponses de succès sont enveloppées `{ "success": true, "data": {...}, "code": 200 }` : l'adaptateur doit lire `data` ; (b) statuts d'un paiement : `PENDING`, `SUCCESS`, `FAILED` (pas de `CANCELLED` sur ce flux), et **seul `SUCCESS` autorise l'activation** ; (c) `return_url` ne ramène le client qu'après un paiement **réussi** : après un échec il ferme l'onglet, donc notre page de retour n'est pas toujours atteinte ; (d) un événement peut être livré plusieurs fois (traitement idempotent) et il faut répondre 2xx rapidement ; (e) limite de 300 requêtes par minute et par compte ; (f) `GET /countries/` est public, `GET /pricing/my-rates/` (authentifié) donne les réseaux et les exigences OTP. Le guide recommande de vérifier le statut réel (`verify` ou `status`) plutôt que de croire une redirection ou un statut mémorisé, ce qui va dans le sens de la piste (A) ci-dessous.

**Ce que la spécification ne dit PAS (bloquant pour un adaptateur sûr) :**

1. **Comment relier une notification à NOTRE paiement.** `data` ne porte ni `metadata`, ni `external_reference`, ni l'identifiant de la session de checkout : seulement l'identifiant et la référence de la **transaction**, que nous ne connaissons pas à la création. Il n'y a **pas non plus d'identifiant d'événement** (clé d'idempotence). Pistes, à trancher après un essai réel : (A) traiter la notification comme un **déclencheur** puis interroger `GET /checkout-sessions/{id}/status/` pour chaque paiement en attente (`transaction_id` = `data.id`), ce qui ne fait jamais confiance au corps du webhook ; (B) si un essai montre des champs supplémentaires, s'y fier. Clé d'idempotence : `événement + data.id`.
2. **Les réseaux et pays réellement couverts** : `GET /networks/` et `GET /pricing/my-rates/` exigent une clé valide (la liste publique des pays marque presque tous les pays « actifs » et ne prouve rien). Notre liste de 24 pays inclut l'Afrique de l'Est et australe (KE, TZ, UG, MW, ZM, RW) que la présentation (« Afrique de l'Ouest et du Centre ») ne promet pas.
3. **Les données personnelles exigées** : `customer_email` et `customer_name` sont **obligatoires**. **Décision du propriétaire du 24/11/2026 (données personnelles) : oui, le nom et l'adresse e-mail du restaurateur (les siens, lus dans son profil) sont transmis à SasPay pour créer la session de paiement**, et à rien d'autre. Règles : jamais journalisés (ni dans les journaux d'application, ni dans `audit_logs`, ni dans les charges conservées) ; lus **au moment du paiement** seulement, jamais enregistrés dans les tables de paiement ; le restaurateur en est **informé dans l'interface** avant de payer (texte dans les cinq langues, à livrer avec l'adaptateur) ; ajouter la mention à la politique de confidentialité avant la mise en ligne. Ces données ne sont ajoutées à l'interface `PaymentProvider` (`customerName`, `customerEmail`) qu'avec l'adaptateur : le simulateur n'en a pas besoin.
4. Le **remboursement** n'a pas de route documentée (sans objet : pas de remboursement pour l'instant).

**Essais de la clé du 24/11/2026.** Les premiers essais ont été **refusés** (401 « Clé API invalide. ») : la valeur enregistrée dans `.env.local` était le **nom** de la clé (27 caractères, sans chiffre), pas son secret, qui n'est affiché qu'une seule fois à la création. Une clé de scope « Encaissement » créée dans le compte **Sandbox** (51 caractères, préfixe `sk_test_`) est **acceptée** : `GET /checkout-sessions/` répond **200**. Seules des lectures (GET) ont été faites : aucun paiement ni aucune session n'a été créé.

**Couverture réelle du compte sandbox (`GET /countries/` et `GET /pricing/my-rates/`, 24/11/2026).** SasPay connaît 202 pays et publie 69 lignes pays × réseau. Pour **encaisser** (`payin` disponible, avec un tarif), sur nos 24 pays :

| Couverts (17) | Réseaux d'encaissement avec tarif (frais en %) |
|---|---|
| Sénégal (XOF) | Expresso, Free Money, Orange Money, Wave (5,25 %) |
| Côte d'Ivoire (XOF) | Djamo (5 %), MTN, Moov, Orange, Wave (5,25 %) |
| Bénin (XOF) | Celtiis, Moov (4,75 %), MTN (4,75 % + 50) |
| Togo (XOF) | Moov, Togocel (5,25 %) |
| Burkina Faso (XOF) | Moov, Orange (5,25 %), TouchCash (5 %) |
| Mali (XOF) | Moov, Orange (5,5 %), Wave (5 %) |
| Cameroun (XAF) | MTN (6 %), Orange (4,77 %) |
| Congo-Brazzaville (XAF) | Airtel, MTN (7 %) |
| Gabon (XAF) | Airtel, Moov (5 %) |
| Nigeria (NGN) | Airtel, MTN (6 %), toutes banques (4 %) |
| Ghana (GHS) | Tigo, MTN (5 %) |
| Rwanda (RWF) | Airtel (5,5 %), MTN (6,1 %) |
| Tanzanie (TZS) | Airtel, EzyPesa, HaloPesa, TTCL, M-Pesa (4 % à 5,18 %) |
| Kenya (KES) | Airtel (3,5 %) ; M-Pesa sans tarif |
| Ouganda (UGX) | Airtel (5,5 %), MTN (6 %) |
| Malawi (MWK) | Airtel, TNM (6,33 %) |
| RDC (CDF) | Afrimoney, Orange, Vodacom, Airtel (5,5 % à 6 %) |

**Non couverts avec ce compte (7)** : Niger (Airtel sans tarif), Guinée-Bissau, Centrafrique, Tchad, Guinée équatoriale, Guinée (MTN sans tarif), Zambie (trois réseaux sans tarif). Un réseau « sans tarif » n'est pas utilisable pour encaisser tant que SasPay ne l'a pas activé sur le compte. **Ces constats viennent du compte sandbox** : la couverture du compte de production peut différer et doit être revérifiée avec une clé `sk_live_` (lecture seule) avant l'ouverture. Aucun des réseaux d'encaissement couverts n'exige de code OTP. Tous les tarifs affichent `ADD_ON` comme mode de frais ; la documentation indique que `fee_charge_mode` peut être précisé à la création (`ADD_ON` ou `DEDUCTED`), ce qu'il faudra vérifier par un essai.

**Décision du propriétaire du 24/11/2026 (frais) : Nearesto paie les frais.** Le mode `ADD_ON` ajouterait les frais **au-dessus** du prix (le restaurateur paierait 3 000 FCFA + environ 5 %) ; le mode `DEDUCTED` les prélève **sur** le montant : le restaurateur paie exactement le prix affiché et Nearesto reçoit un peu moins. **Retenu : `DEDUCTED`**, envoyé explicitement à chaque création de session (jamais le mode par défaut du compte). **Mais l'essai réel ci-dessous montre que SasPay a appliqué `ADD_ON` à la confirmation malgré la demande : cette décision n'est pas tenue pour l'instant** (question à poser à SasPay). Conséquences pour l'adaptateur, valables dans les deux modes : le montant demandé reste le prix calculé par le serveur ; l'activation exige que `data.amount` (le montant demandé, renvoyé tel quel) soit égal au prix attendu, que la devise soit la nôtre et que `charged` soit supérieur ou égal à `amount` (égal en `DEDUCTED`, majoré des frais en `ADD_ON`) ; `fee`, `charged` et `net_amount` ne servent qu'à la comptabilité, jamais à décider d'une activation.

**Essai réel d'une session en bac à sable (24/11/2026, données fictives, aucun argent).** Un webhook sandbox a été créé par le propriétaire (actif, 12 événements `transaction.*`, `settlement.*`, `wallet_transfer.*`, adresse provisoire = page d'accueil du site ; son secret, 64 caractères, est dans `SAASPAY_WEBHOOK_SECRET`). Constats de `POST /checkout-sessions/` (**HTTP 201**) :
- La réponse porte `id` (identifiant de la session), `slug`, `checkout_url` (`https://sandbox-checkout.saspay.me/<slug>`, adresse du bac à sable), `status: PENDING`, `expires_at`, et **renvoie telles quelles `fee_charge_mode: DEDUCTED` et notre `metadata`** : le mode de frais voulu est accepté et notre référence est bien stockée **dans la session**.
- Avant tout paiement, `transaction` vaut `null` et `GET /checkout-sessions/{id}/status/` renvoie `{id, slug, status, transaction_id, transaction_status, transaction_reference}` avec ces trois derniers champs à `null` : c'est ce point qui relie la session à la transaction une fois payée.
- La **création d'une session n'émet aucun webhook** (journal `GET /webhook-logs/` toujours vide) ; l'événement `webhook.test` du tableau de bord n'y apparaît pas non plus. Les événements `transaction.*` ne partent qu'à partir du paiement.
- Le rapprochement (point 1 ci-dessus) est tranché par le paiement réel ci-dessous : **la `metadata` de la session figure dans le webhook**.

**Paiement réel en bac à sable (24/11/2026, 20:19, Wave Sénégal, 3 000 XOF, `GET /webhook-logs/`).** Le journal de SasPay conserve la **charge utile complète** de chaque envoi. Constats :
- **Rapprochement résolu** : `data.metadata.nearesto_reference` (notre `PAY-…`) est dans les événements `transaction.created` et `transaction.success`. Ce champ n'est **pas documenté** dans le guide (qui n'en montre pas) mais il est **observé** : l'adaptateur rapproche par cette référence, avec un repli si elle est absente (relire la session enregistrée chez nous par l'API et comparer `transaction_id` = `data.id`). `data.id` est l'identifiant de la **transaction** (différent de celui de la session) ; `data.reference` est une chaîne de 32 caractères hexadécimaux propre à SasPay ; la session relue passe à `status: PAID` avec `transaction_id` et `transaction_reference` renseignés (`transaction_status: SUCCESS`).
- **Forme de `data`** : `id`, `reference`, `type` (`PAIEMENT`), `status` (`PENDING` puis `SUCCESS`), `amount`, `fee`, `charged`, `net_amount`, `fee_charge_mode`, `currency`, `country`, `network` (`wave_sn`), `msisdn`, `metadata`. **Aucun identifiant d'événement** : la clé d'idempotence est `event` + `data.id` (un `transaction.success` par transaction).
- **Le même événement est envoyé 5 fois en une seconde** quand l'adresse répond une erreur (ici 405) : le bac à sable n'a pas respecté le calendrier annoncé (30 s, 5 min, 30 min, 2 h) ; après la 5e tentative la livraison est `FAILED` définitivement. Le traitement idempotent est donc indispensable.
- **Donnée personnelle** : `data.msisdn` est le **numéro de téléphone du payeur**. L'adaptateur ne doit le conserver ni dans les tables de paiement ni dans `audit_logs` ni dans les journaux : il est retiré de la charge utile avant tout enregistrement.
- **LE MODE DE FRAIS DEMANDÉ N'EST PAS RESPECTÉ.** La session a été créée avec `fee_charge_mode: DEDUCTED` et `transaction.created` indique bien `DEDUCTED` (frais 0, `charged` 3 000). Mais à la confirmation, `transaction.success` indique **`ADD_ON`** : frais 158, **`charged` 3 158**, `net_amount` 3 000. Le payeur a donc **déboursé 3 158 XOF** au lieu de 3 000. Cause inconnue (comportement de la page de paiement hébergée ou du compte) : **question à poser à SasPay**. Conséquence de conception : on ne peut pas compter sur `DEDUCTED` ; le rapprochement doit marcher dans **les deux modes**.

**Pour reprendre l'adaptateur.** Fait le 24/11/2026 : clé valide, webhook sandbox créé et secret enregistré, session et paiement réels observés (rapprochement résolu par `metadata`). **Reste, hors code** : (1) la réponse de SasPay sur le mode de frais (le paiement d'essai a été facturé `ADD_ON` malgré `DEDUCTED`) ; (2) un paiement d'essai qui **échoue**, pour voir `transaction.failed` ou `transaction.cancelled` ; (3) la **vraie signature** : les entêtes ne figurent pas dans le journal de SasPay, elle ne se vérifie qu'à la réception réelle par notre route (adresse du webhook sandbox à repointer vers `/api/webhooks/payments/saaspay` sur un aperçu Vercel). **L'adaptateur comprendra** : conversion des montants (chaîne décimale), création de la session (nom et e-mail du restaurateur, `metadata.nearesto_reference`, `fee_charge_mode` explicite), signature (déjà au format du simulateur), rapprochement par `metadata` avec repli par `transaction_id`, contrôle de `amount`, de la devise et de `charged`, retrait du numéro de téléphone avant tout enregistrement, liste des pays couverts, tests contre le bac à sable, puis activation par `PAYMENT_PROVIDERS` après contrôle.

### 1.3 Ce que le propriétaire doit faire pour débloquer la production

**Fait.** Identité confirmée (« SaaSPay » = « SasPay », 24/11/2026) ; clé d'essai, webhook sandbox et secret fournis par le propriétaire ; spécification lue ; session et paiement réels observés ; adaptateur écrit et testé (section 16).

**Reste à faire AVANT d'activer `saaspay` en production** (rien de tout cela n'est du code) :

1. **Frais.** **Décision du propriétaire du 25/11/2026 : le tarif de base reste à 3 000 FCFA** (un essai à 2 500 FCFA, le 24/11/2026, a été abandonné avant toute application aux bases hébergées). Constat : SasPay a appliqué `ADD_ON` à la confirmation malgré `fee_charge_mode: DEDUCTED` demandé (3 158 déboursés pour 3 000 lors de l'essai réel), donc **la décision « Nearesto paie les frais » n'est pas tenue par SasPay**. Avec les frais ajoutés au-dessus du prix (de 3,5 % à 7 % selon le réseau, jusqu'à 4,75 % + 50 FCFA au Bénin avec MTN), le restaurateur débourserait **jusqu'à environ 3 210 FCFA** pour un abonnement de 3 000 FCFA. **Le blocage « ne pas ouvrir la production » reste donc en vigueur** tant que SasPay n'a pas répondu (le mode `DEDUCTED` doit-il être honoré ?) ou que le propriétaire n'a pas accepté que les frais s'ajoutent (question 6, section 14). La demande `DEDUCTED` reste envoyée à chaque session. L'adaptateur fonctionne dans les deux modes : il confirme sur le montant **demandé**, jamais sur le montant déboursé.
2. **Un paiement d'essai qui échoue**, pour voir `transaction.failed` / `transaction.cancelled` réels (l'adaptateur les traduit d'après la documentation du catalogue d'événements, sans exemple vu).
3. **La vraie signature.** Les en-têtes d'une livraison ne figurent pas dans le journal de SasPay. Déployer cette version sur un **aperçu Vercel**, repointer l'adresse du webhook sandbox vers `https://<aperçu>/api/webhooks/payments/saaspay`, renseigner `PAYMENT_PROVIDERS=saaspay`, `SAASPAY_API_KEY`, `SAASPAY_WEBHOOK_SECRET` dans l'aperçu, puis faire un paiement d'essai : un 200 dans `GET /webhook-logs/` prouve la signature.
4. **Couverture de production.** Relire `GET /pricing/my-rates/` avec la clé `sk_live_` (lecture seule) et comparer à `SAASPAY_COVERAGE` (17 pays vus dans le compte sandbox).
5. **Confidentialité.** Ajouter à la politique de confidentialité que le nom et l'e-mail du restaurateur sont transmis à SasPay pour le paiement (l'avis dans l'interface est livré).
6. **Production.** `SAASPAY_ENVIRONMENT=production`, clé `sk_live_…` et secret de webhook du webhook **de production** ; révoquer les deux anciennes clés `sk_live_` de test si elles ne servent plus.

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
| **Prestataire SasPay** (session hébergée, webhook, couverture par pays) | `src/lib/payments/providers/saaspay.ts` |
| Montants : unité minimale ↔ chaîne décimale | `src/lib/payments/amounts.ts` |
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
  readonly code: string;                       // 'mock' ou 'saaspay'
  readonly collectsCustomerIdentity?: boolean; // vrai : reçoit le nom et l'e-mail du restaurateur (avis avant paiement)
  supports(input: { method: PaymentMethod; countryIso2: string; currency: string }): boolean;
  createPayment(input: CreatePaymentInput): Promise<CreatedPayment>;     // { providerReference, redirectUrl }
  verifyWebhook(input: { rawBody: string; headers: Headers; now: Date }): WebhookVerification;
  interpretEvent(rawBody: string): PaymentEvent;                         // événement NORMALISÉ, charge expurgée
  refund?(input: RefundInput): Promise<RefundResult>;                    // seulement si le prestataire le permet
}
```

- **`customer`** (nom et e-mail) n'est ajouté à `CreatePaymentInput` que pour un prestataire qui l'exige (`collectsCustomerIdentity`) : le serveur les lit dans le **profil du restaurateur connecté** (avec son client, sous la RLS), **avant** de créer la tentative, et ne les journalise ni ne les enregistre nulle part. L'interface prévient le restaurateur avant qu'il choisisse comment payer (cinq langues).
- **`interpretEvent`** lève `MalformedEventError` (400) pour un corps illisible et **`IgnoredEventError`** pour un événement authentique mais sans objet pour un abonnement (retrait, transfert, événement de test) : la route répond alors **200** sans rien appliquer, sinon le prestataire réessaierait.

- **`verifyWebhook`** reçoit le corps BRUT (jamais un JSON déjà relu) : la signature porte sur les octets exacts. Elle vérifie la signature **en temps constant** et l'horodatage (fenêtre de 300 s). Elle ne renvoie jamais de détail : `{ valid: false }`.
- **`interpretEvent`** traduit la notification du prestataire en événement normalisé (`payment.succeeded`, `payment.failed`, `payment.canceled`, `payment.pending`, `refund.succeeded`, `refund.failed`). La charge utile conservée est **expurgée** : aucun numéro de téléphone, aucun nom, aucune donnée de carte.
- **`refund`** est facultatif : un prestataire qui ne rembourse pas ne l'implémente pas, et l'administration (prompt 21) n'offre alors pas le remboursement en ligne.
- Ajouter un prestataire ne modifie **ni la logique d'abonnement, ni le schéma** (`provider_code` est une donnée). Voir la section 12.
- **Aucune donnée de carte ne transite par nos serveurs** : les adaptateurs utilisent la page de paiement hébergée du prestataire.

## 5. Prix et période (calcul côté serveur uniquement)

Règles de `docs/pricing-currency-policy.md`, appliquées sans exception :

- le prix est lu dans `pricing_plans`, pour le produit `restaurant_base`, la **devise du pays du restaurant**, une période d'un mois, une version **active** et **en vigueur** (début ≤ maintenant < fin) ;
- les montants sont des **entiers dans l'unité minimale** de la devise (3 000 FCFA = `3000`, car le franc CFA n'a pas de décimale) ; aucun flottant, aucun taux de change ;
- **le navigateur n'envoie aucun montant** : l'action ne reçoit que l'identifiant du restaurant et le moyen de paiement. La fonction SQL `begin_subscription_payment` relit le prix elle-même, refuse une version de prix qui n'est plus en vigueur (`price_changed`) et ne prend **jamais** de montant en paramètre ;
- sans prix actif pour la devise : aucun paiement (`price_unavailable`) ;
- **période** : un renouvellement avant l'échéance prolonge **depuis la fin de la période en cours** (le restaurateur ne perd aucun jour) ; un paiement après l'expiration (ou le premier paiement) démarre **à la date de confirmation**. La période exacte est fixée **à la confirmation**, sous verrou, pas à la création (`covers_from` / `covers_to` d'un paiement en attente sont indicatifs). L'addition de mois se fait en UTC.

**Mise en avant (phase 22)** : même calcul, avec le produit `restaurant_sponsorship`. La fonction `begin_sponsorship_payment` relit le prix et la devise, et vérifie que le restaurant est **visible du public** ; le paiement porte le motif `sponsorship` et aucun abonnement. Le même webhook confirme : la fonction publique `process_payment_webhook` aiguille selon le motif (mêmes contrôles : événement unique, prestataire, montant, devise, référence). La mise en avant dure un mois à partir de la confirmation, ou à la suite de celle en cours. Un paiement en attente depuis un jour est abandonné par la tâche quotidienne ; un remboursement total retire la mise en avant. Le restaurateur la trouve sur la carte de son restaurant, page « Abonnements ».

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
| 200 | traité, doublon, ou ignoré (référence inconnue, montant différent, événement sans effet, **événement sans objet** : `{ received: true, outcome: "ignored", reason: "not_a_payment_event" }`) |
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

**Visibilité** : un restaurant est visible si son statut est `active` ET son abonnement est `active` (déclencheurs de la phase 7, inchangés). Le premier paiement confirmé fait passer le restaurant `pending_payment` → `active` ; un restaurant `suspended` ou `archived` **ne change jamais de statut** à cause d'un paiement. **Renouvellement après expiration (phase 19) :** l'expiration automatique met le restaurant `active` à `inactive` ; un restaurant `inactive` dont l'abonnement est `expired` **peut se payer** (`begin_subscription_payment`, `canStartPayment`), et la confirmation du webhook (abonnement `expired` → `active`) le remet `active` par un déclencheur (`subscriptions_c_reactivate_restaurant`) : il redevient visible, son propriétaire est prévenu. Un restaurant `inactive` dont l'abonnement n'est pas expiré (désactivé volontairement) ne se paie pas.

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
| `SAASPAY_API_KEY` | Clé d'API SasPay (`sk_test_…` en bac à sable, `sk_live_…` en production), exigée si `saaspay` est activé. Son secret n'est affiché qu'**une seule fois** par SasPay, à la création. **Serveur uniquement.** |
| `SAASPAY_WEBHOOK_SECRET` | Secret de signature du webhook SasPay (32 caractères au moins), affiché une seule fois à la création du webhook, exigé si `saaspay` est activé. Jamais identique à la clé d'API. **Serveur uniquement.** |
| `SAASPAY_ENVIRONMENT` | `sandbox` (**défaut** : aucun argent réel) ou `production`. Les adresses de SasPay sont fixées dans le code selon cette valeur : aucune adresse ne vient de l'environnement. |

Le démarrage échoue, avec un message qui cite les noms de variables (jamais leurs valeurs), si : `mock` est demandé en production ou sans secret ; `saaspay` est demandé sans clé ou sans secret de webhook ; la clé ne correspond pas à l'environnement (`sk_test_` pour `sandbox`, `sk_live_` pour `production`) ; le secret de webhook est identique à la clé d'API (une copie par erreur du presse-papiers) ; `SAASPAY_ENVIRONMENT=production` hors de `APP_ENV=production` (de l'argent réel hors production) ; ou le bac à sable en production (des paiements simulés y activeraient des abonnements gratuits). Toutes ces variables sont ajoutées à `SERVER_SECRET_NAMES` (jamais côté navigateur) et le scanner de secrets (`npm run scan:secrets`) refuse une clé `sk_test_` ou `sk_live_` réelle dans le code.

## 12. Ajouter un prestataire (marche à suivre)

1. Vérifier la documentation **officielle** (cette page, section 1) et consigner l'état dans ce document ; ne rien déduire de ce qui n'est pas écrit.
2. Créer `src/lib/payments/providers/<code>.ts` qui implémente `PaymentProvider` (jamais de logique d'abonnement dedans).
3. Ajouter le code à la liste connue de `registry.ts`, ses variables au schéma d'environnement et à `SERVER_SECRET_NAMES`.
4. Activer, pour les pays voulus, les lignes de `country_payment_methods` (`is_active`), après contrôle.
5. Tests : signature valide, falsifiée, absente, périmée ; événement doublon ; montant différent ; référence inconnue ; échec ; remboursement si pris en charge. Le banc de tests commun (`provider-contract.test.ts`) s'applique à tout adaptateur dont les événements recoupent les six types normalisés. **Exception : SasPay** n'a aucun événement de remboursement (nous ne remboursons pas, section 10) : ses tests (`saaspay.test.ts`) reprennent chaque point du contrat qui le concerne, avec les **vraies** charges utiles reçues.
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
| Bac à sable SasPay en production (abonnements gratuits) ou argent réel hors production | `SAASPAY_ENVIRONMENT` et préfixe de la clé contrôlés au démarrage (section 11) |
| Redirection du payeur vers un site pirate | L'adresse de paiement de SasPay n'est acceptée qu'en `https`, sans identifiants, sur `saspay.me` ou un de ses sous-domaines ; la clé d'API ne suit jamais une redirection |
| Fuite du nom, de l'e-mail ou du téléphone | Nom et e-mail lus à la demande et jamais journalisés ni enregistrés ; téléphone du payeur écarté dès la lecture du webhook ; messages d'erreur sans corps de réponse |
| Payeur qui paie moins que le prix | `amount` doit égaler le prix de la base ; si `charged` est plus petit, c'est lui qui est annoncé et la base refuse |

## 14. Questions ouvertes pour le propriétaire

1. ~~« SaaSPay » est-il « SasPay » (saspay.me) ?~~ **Oui (24/11/2026).**
2. ~~Accès à l'environnement d'essai et réponses aux points de la section 1.2.~~ **Fait (24/11/2026)** : clé d'essai, webhook sandbox, spécification lue, paiement réel observé (montants en chaîne décimale, pays et réseaux, `metadata` renvoyée dans le webhook). Restent le remboursement (sans objet) et les codes de réponse attendus par SasPay (tout 2xx vaut succès d'après son guide ; non vérifié à la réception réelle).
3. ~~Un remboursement doit-il raccourcir la période payée ?~~ **Non, et pas de remboursement pour l'instant (24/11/2026).**
4. Durée avant qu'un paiement non abouti soit considéré comme abandonné (30 minutes par défaut ; la session SasPay expire au même moment).
5. **Qui paie les frais de SasPay ?** Décision du 24/11/2026 : Nearesto (`DEDUCTED`) ; **non tenue par SasPay dans l'essai réel** (le payeur a déboursé les frais). À reposer à SasPay ; en attendant, ne pas ouvrir la production.
6. **Faut-il afficher le prix frais compris, ou dire au restaurateur que des frais de paiement s'ajoutent ?** Le restaurateur voit « 3 000 FCFA par mois » chez nous et paie davantage sur la page de SasPay (3 158 FCFA pour Wave au Sénégal, jusqu'à environ 3 210 FCFA au plus). Recommandation : **oui**, une courte mention sous le prix (« frais de paiement en plus, au plus environ 7 % »), pour qu'aucun montant ne surprenne le payeur. **Non fait** : cela modifie le texte du cahier des charges, donc à valider d'abord. Le propriétaire a essayé un prix de 2 500 FCFA (24/11/2026) pour que le total reste dans les 3 000 FCFA, puis a décidé de **conserver 3 000 FCFA** (25/11/2026).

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
| Unitaires | `src/lib/env/__tests__/payment-env.test.ts`, `saaspay-env.test.ts` | Prestataire simulé refusé en production, secret exigé, secret jamais public ; SasPay : clé et secret exigés, clé conforme à l'environnement, bac à sable refusé en production, production refusée ailleurs, secret différent de la clé |
| Unitaires | `src/lib/payments/__tests__/saaspay.test.ts`, `amounts.test.ts` | **Adaptateur SasPay** : configuration, couverture (17 pays, recoupée avec la base), création de session (corps, montant, erreurs neutres, adresse de paiement), signature, **événements réels** (ADD_ON, DEDUCTED, doublons, aucun téléphone, événements sans objet, sans référence, illisibles) ; conversions de montants et décimales recoupées avec la base |
| Unitaires et composants | `src/features/subscriptions/__tests__/saaspay-webhook.test.ts`, `start-payment-identity.test.ts`, `pay-panel-identity.test.tsx` | Route du webhook avec SasPay (signature, 5 livraisons, événements sans objet, aucun téléphone dans la base ni les journaux), lecture du profil sous la RLS avant la tentative, aucune identité dans les journaux, avis avant paiement en cinq langues |
| Unitaires et composants | `src/features/subscriptions/__tests__` | Démarrage d'un paiement, action (aucun montant accepté, limite de débit, audit), **route du webhook** (404, 429, 413, 401 sans corps, 400, 200, 500), écritures de paiement, redirections sûres, écrans |
| Intégration | `tests/supabase/payments-flow.test.ts`, `saaspay-flow.test.ts` | Code TypeScript et fonctions SQL ensemble, avec la base, l'API et la RLS réelles ; SasPay : identité lue sous la RLS et envoyée, session enregistrée sans écrasement par la transaction, frais ADD_ON, montant ou référence inconnus, aucun téléphone enregistré, 5 livraisons identiques |
| Parcours | `tests/e2e/payments.spec.ts` | Succès (restaurant visible), échec puis nouvel essai, annulation, abandon, double paiement refusé, renouvellement, deux restaurants ; sécurité (« succès » dans l'adresse, montant ajouté par le navigateur, activation sans webhook, signature absente, fausse ou périmée, montant différent, doublon, journal du serveur) ; accessibilité et petit écran |

Le journal financier est immuable : les essais d'intégration et de parcours laissent des lignes de paiement en base locale jusqu'au prochain `supabase db reset` (leurs restaurants sont archivés, donc invisibles). Les tests pgTAP qui supposent une base sans restaurant se lancent après une recréation de la base (`npm run test:db`).

## 17. L'adaptateur SasPay en détail

Tout ce qui suit a été **vérifié** (spécification officielle, ou paiement réel en bac à sable le 24/11/2026) ; aucune règle n'est supposée.

**Création du paiement** (`POST /checkout-sessions/`, page de paiement hébergée de SasPay : aucune donnée de carte ni de téléphone ne passe par nos serveurs) :

| Champ envoyé | Valeur |
| --- | --- |
| `amount` | le prix de la base, en chaîne décimale à deux décimales (`3000.00`, `6700.00`) |
| `currency`, `country` | devise et pays du restaurant, qui doivent figurer dans la couverture (`SAASPAY_COVERAGE`) |
| `customer_name`, `customer_email` | le nom et l'e-mail du restaurateur connecté (décision du propriétaire) |
| `metadata.nearesto_reference` | notre référence interne `PAY-…` : SasPay la **renvoie dans chaque webhook** |
| `fee_charge_mode` | `DEDUCTED` (décision « Nearesto paie » ; voir 1.3, point 1) |
| `return_url` | la page de retour du site |
| `expires_at` | maintenant + 30 minutes (comme une tentative en attente côté base) |

La réponse donne l'identifiant de la **session** (enregistré dans `payments.provider_reference`) et `checkout_url`, acceptée seulement en `https`, sans identifiants, sur `saspay.me` ou un sous-domaine. L'appel ne suit aucune redirection (la clé d'API ne part jamais ailleurs), expire après 15 secondes, et toute erreur est rendue **neutre** (jamais le corps de la réponse, qui peut citer le payeur).

**Webhook** (`POST /api/webhooks/payments/saaspay`) : en-têtes `X-Webhook-Signature` (HMAC-SHA256 hexadécimal de `{horodatage}.{corps brut}`) et `X-Webhook-Timestamp` (fenêtre de 300 s ; l'horodatage change à chaque tentative). Traduction :

| Événement SasPay | Événement normalisé |
| --- | --- |
| `transaction.created` | `payment.pending` (noté, sans effet) |
| `transaction.success` (état `SUCCESS` exigé) | `payment.succeeded` |
| `transaction.failed` | `payment.failed` (`failure_code = provider_failed`) |
| `transaction.cancelled` | `payment.canceled` |
| `settlement.*`, `wallet_transfer.*`, `webhook.test`, tout autre, ou une transaction qui n'est pas un `PAIEMENT` | **ignoré** : 200, rien d'appliqué |

- **Rapprochement** : par `data.metadata.nearesto_reference`. Sans elle (champ observé mais non documenté), l'événement reçoit la référence `UNMATCHED-<identifiant de transaction>` : la base le **conserve** comme événement « ignoré » avec une trace d'audit `payment.reject`, au lieu de le perdre ; à rapprocher à la main avec `GET /checkout-sessions/{id}/status/` (qui donne `transaction_id`).
- **Idempotence** : SasPay ne donne aucun identifiant d'événement ; la clé est `événement` + `data.id` (la transaction). SasPay renvoie la même notification **jusqu'à 5 fois** si notre réponse n'est pas un 2xx (en bac à sable, en moins d'une seconde) : la base garantit un seul effet.
- **Référence du prestataire** : `data.id` est la **transaction**, alors que la base garde l'identifiant de **session** : l'événement normalisé laisse donc `providerReference` à `null` (sinon la base le refuserait comme `reference_mismatch`) et conserve la transaction dans la charge utile (`transaction_id`).
- **Montants, valables dans les deux modes de frais** :

| | `amount` | `charged` (déboursé) | `net_amount` (reçu) |
| --- | --- | --- | --- |
| `DEDUCTED` | 3 000 | 3 000 | 3 000 − frais |
| `ADD_ON` (observé) | 3 000 | 3 000 + frais (3 158) | 3 000 |

  On confirme si `amount` = le prix de la base ; si `charged` est **inférieur** à `amount`, c'est lui qui est annoncé (et la base refuse). `fee`, `charged` et `net_amount` sont conservés dans la charge utile pour la comptabilité mais ne décident jamais d'une activation.
- **Données personnelles** : le numéro de téléphone du payeur (`msisdn`) est écarté à la lecture ; la charge utile conservée ne contient que des identifiants et des montants.

**Ce qui n'a pas été vu** : un échec ou une annulation réels ; la vraie signature à la réception ; les codes de réponse que SasPay attend (son guide dit : répondre 2xx rapidement) ; le comportement d'une session expirée.
