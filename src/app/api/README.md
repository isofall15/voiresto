Uniquement les webhooks, les tâches planifiées et les API publiques en lecture.

| Route | Rôle | Fonctionnalité |
| --- | --- | --- |
| `geography/levels` (GET) | Niveaux administratifs d'un pays | `src/features/geography/api` (phase 13) |
| `geography/children` (GET) | Enfants d'une unité administrative | `src/features/geography/api` (phase 13) |
| `geography/countries` (GET) | Pays ouverts, dans la langue demandée (pages publiques statiques : la liste est chargée par le navigateur) | `src/features/geography/api` (phase 16) |
| `search` (GET) | Recherche géographique : proximité, nom, zone ; dix résultats au plus, curseur signé, cache public court | `src/features/search/api` (phase 16) |
| `health` (GET) | Route de santé pour la sonde externe : `{ "status": "ok" }` (200) ou `{ "status": "degraded" }` (503), aucun détail, jamais en cache ; une lecture publique de la base, gardée 20 secondes | `src/features/health` (phase 31, `docs/runbooks/supervision.md`) |
| `webhooks/payments/[provider]` (POST) | Webhook de paiement : **aucune session**, signature du prestataire (corps brut, temps constant) et horodatage ; 401 sans corps, 404 prestataire inconnu, 200 traité ou ignoré, 500 pour que le prestataire réessaie | `src/features/subscriptions/services` (phase 18) |
| `cron/expire-subscriptions` (GET) | Tâche planifiée (Vercel Cron, une fois par jour) : **aucune session**, secret `CRON_SECRET` à temps constant ; 401 sans corps, 405 pour toute autre méthode (HEAD comprise) ; expiration des abonnements échus, rappels J-7, J-3 et J-1, envoi des e-mails en attente ; réponse limitée à des compteurs | `src/features/subscriptions/services/cron-route.ts` (phase 19, `docs/runbooks/cron.md`) |

Les fichiers de ce dossier se contentent de ré-exporter la route de la fonctionnalité (aucune logique métier dans `src/app`). Chaque route passe par `safeRoute` : limitation de débit, paramètres validés par un schéma strict, erreurs génériques.
