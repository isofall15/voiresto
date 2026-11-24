Abonnements et paiements des restaurateurs (prompt 18). Conception complète : `docs/payments.md`.

- `schemas/subscription.ts` : schéma STRICT du démarrage d'un paiement (restaurant, moyen, langue : **aucun montant**) et schémas de lecture des réponses des fonctions SQL.
- `actions/start-payment.ts` : `startPaymentAction` (`safeAction`, garde `owner`, dix tentatives par dix minutes, audit `payment.start`).
- `services/` : `start-payment.ts` (choix du prestataire et de la version de prix, création de la tentative, adresse de redirection vérifiée), `payment-records.ts` (**seul** usage du client administrateur : fonctions SQL `begin_subscription_payment` et `process_payment_webhook`), `webhook-route.ts` (traitement de `POST /api/webhooks/payments/[provider]` : signature, horodatage, taille, débit, idempotence, codes de réponse), `redirect-url.ts`, `subscription-view.ts`.
- `queries/` : lectures sous la RLS avec la garde de page (`listSubscriptionCards`, `listOwnerPayments`, `loadOwnerPayment`).
- `components/` : page « Abonnements » (cartes, historique), page de retour (état LU DANS LA BASE, jamais déduit de l'adresse). Composants clients : `PayPanel` (choix du moyen) et `PaymentWatcher` (actualisation toute seule toutes les 3 secondes, 40 fois au plus).

Les briques indépendantes d'un prestataire sont dans `src/lib/payments` (interface, registre, machines d'états, prix, signature). Dépend de `restaurants` (badges d'état) et `auth` (messages d'erreur de formulaire) ; rien ne dépend de cette fonctionnalité.
