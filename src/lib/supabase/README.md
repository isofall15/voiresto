Clients Supabase : navigateur (`client.ts`), serveur (`server.ts`) et administrateur (`admin.ts`).

| Fichier | Clé utilisée | Usage |
| --- | --- | --- |
| `client.ts` | Publique | Navigateur. Sa sécurité repose sur la RLS. |
| `server.ts` | Publique, avec la session des cookies | Server Components, actions et routes. Un client par requête. Authentifier avec `auth.getUser()`. |
| `admin.ts` | `service_role` (contourne la RLS) | Webhooks, tâches planifiées et opérations d'administration après contrôle des permissions. `import 'server-only'`. |
| `database.types.ts` | | **Généré** par `npm run db:types` : ne pas modifier à la main. |
