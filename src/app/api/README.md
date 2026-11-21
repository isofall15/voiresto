Uniquement les webhooks, les tâches planifiées et les API publiques en lecture.

| Route | Rôle | Fonctionnalité |
| --- | --- | --- |
| `geography/levels` (GET) | Niveaux administratifs d'un pays | `src/features/geography/api` (phase 13) |
| `geography/children` (GET) | Enfants d'une unité administrative | `src/features/geography/api` (phase 13) |

Les fichiers de ce dossier se contentent de ré-exporter la route de la fonctionnalité (aucune logique métier dans `src/app`). Chaque route passe par `safeRoute` : limitation de débit, paramètres validés par un schéma strict, erreurs génériques.
