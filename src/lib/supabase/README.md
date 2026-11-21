Clients Supabase : navigateur (`client.ts`), serveur (`server.ts`), public sans cookie (`public.ts`), éphémère sans session (`stateless.ts`) et administrateur (`admin.ts`).

| Fichier | Clé utilisée | Usage |
| --- | --- | --- |
| `client.ts` | Publique | Navigateur. Sa sécurité repose sur la RLS. |
| `server.ts` | Publique, avec la session des cookies | Server Components, actions et routes. Un client par requête. Authentifier avec `auth.getUser()`. |
| `public.ts` | Publique, sans cookie ni session | Lectures de référentiels ouverts à tous (pays, devises) dans les pages publiques, qui doivent rester statiques. `import 'server-only'`. |
| `stateless.ts` | Publique, **sans aucun stockage de session** | Réponses du service d’authentification qui ne doivent pas toucher à la session du navigateur : contrôle du mot de passe actuel, demande d’un code de récupération, réinitialisation du mot de passe (les jetons restent côté serveur). Un client par appel, jamais conservé. `import 'server-only'`. |
| `admin.ts` | `service_role` (contourne la RLS) | Webhooks, tâches planifiées et opérations d'administration après contrôle des permissions. `import 'server-only'`. |
| `database.types.ts` | | **Généré** par `npm run db:types` : ne pas modifier à la main. |
