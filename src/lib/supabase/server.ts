import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { clientEnv } from '@/lib/env/client';
import { serverEnv } from '@/lib/env/server';
import type { Database } from './database.types';

/**
 * Client Supabase du SERVEUR (Server Components, actions serveur, routes) : clé publique, avec la session de
 * l'utilisateur lue dans les cookies de la requête. La RLS s'applique donc à l'identité de l'utilisateur.
 *
 * Un nouveau client est créé à chaque requête : ne jamais le partager entre requêtes.
 * Pour authentifier, appeler `supabase.auth.getUser()` (qui interroge le service d'authentification), jamais
 * `getSession()` seul : le contenu du cookie n'est pas une preuve d'identité (CLAUDE.md, section 5).
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      // Cookie de session « httpOnly » (jamais lisible par le JavaScript de la page : toute l'authentification passe par des
      // actions serveur, le client du navigateur n'ouvre ni ne lit aucune session), « SameSite=Lax » et « Secure » dès que
      // l'environnement n'est pas le poste local (HTTP). Décision de la phase 11 : docs/security.md, section 8.
      cookieOptions: { httpOnly: true, sameSite: 'lax', secure: serverEnv.APP_ENV !== 'local' },
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Appelé depuis un Server Component : les cookies y sont en lecture seule. Sans danger,
            // car le proxy rafraîchit la session et écrit les cookies.
          }
        },
      },
    },
  );
}
