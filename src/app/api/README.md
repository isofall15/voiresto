Uniquement les webhooks, les tâches planifiées et les API publiques en lecture.

| Route | Rôle | Fonctionnalité |
| --- | --- | --- |
| `geography/levels` (GET) | Niveaux administratifs d'un pays | `src/features/geography/api` (phase 13) |
| `geography/children` (GET) | Enfants d'une unité administrative | `src/features/geography/api` (phase 13) |
| `geography/countries` (GET) | Pays ouverts, dans la langue demandée (pages publiques statiques : la liste est chargée par le navigateur) | `src/features/geography/api` (phase 16) |
| `search` (GET) | Recherche géographique : proximité, nom, zone ; dix résultats au plus, curseur signé, cache public court | `src/features/search/api` (phase 16) |
| `webhooks/payments/[provider]` (POST) | Webhook de paiement : **aucune session**, signature du prestataire (corps brut, temps constant) et horodatage ; 401 sans corps, 404 prestataire inconnu, 200 traité ou ignoré, 500 pour que le prestataire réessaie | `src/features/subscriptions/services` (phase 18) |

Les fichiers de ce dossier se contentent de ré-exporter la route de la fonctionnalité (aucune logique métier dans `src/app`). Chaque route passe par `safeRoute` : limitation de débit, paramètres validés par un schéma strict, erreurs génériques.
