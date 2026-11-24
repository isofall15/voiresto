Un module par prestataire de paiement, derrière l'interface commune `PaymentProvider` (`../provider.ts`).

| Module | Rôle |
| --- | --- |
| `mock.ts` | Prestataire **simulé** (code `mock`) : mêmes contrôles qu'un vrai prestataire (signature HMAC en temps constant sur le corps brut, fenêtre de 300 s), aucun service externe. Réservé aux tests et au développement : **refusé au démarrage si `APP_ENV=production`**. |

**Aucun adaptateur de production n'existe** : la documentation de « SaaSPay » n'a pu être confirmée (voir `docs/payments.md`, section 1). Pour en ajouter un : `docs/payments.md`, section 12 (vérifier la documentation officielle, écrire l'adaptateur sans logique d'abonnement, l'ajouter au registre, passer le banc de tests commun `__tests__/provider-contract.test.ts`, essayer en environnement d'essai avant toute activation).
