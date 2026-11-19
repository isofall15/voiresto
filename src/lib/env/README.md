Lecture et validation des variables d'environnement au démarrage (Zod).

| Fichier | Rôle |
| --- | --- |
| `client-schema.ts` | Schéma des trois variables publiques (`NEXT_PUBLIC_`) et erreur de validation. **Léger et sans aucun secret** : il est chargé par le navigateur. |
| `client.ts` | `clientEnv` : les variables publiques validées, seules lisibles dans le navigateur. |
| `schema.ts` | Schéma complet (publiques et serveur), détection des secrets exposés par le préfixe `NEXT_PUBLIC_`, `validateEnvironment`. **Jamais importé par le navigateur.** |
| `server.ts` | `serverEnv` : les secrets validés. `import 'server-only'` ; interdit depuis `components/` et les fichiers `"use client"` (règle ESLint). |
| `safety.ts` | Règles de séparation des environnements (local, préproduction, production), partagées avec `scripts/assert-safe-env.mjs`. |

`next.config.ts` valide tout l'environnement au démarrage de `dev`, `build` et `start`. Voir [docs/runbooks/environments.md](../../../docs/runbooks/environments.md).
