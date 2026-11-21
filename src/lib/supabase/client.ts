import { createBrowserClient } from '@supabase/ssr';
import { clientEnv } from '@/lib/env/client';
import type { Database } from './database.types';

/**
 * Client Supabase du NAVIGATEUR : clé publique uniquement. Sa sécurité repose entièrement sur la RLS
 * (docs/security.md, section 7). Aucune opération privilégiée ici : elles passent par des actions serveur.
 * Le cookie de session est « SameSite=Lax » et « Secure » dès que la page est servie en HTTPS.
 *
 * ATTENTION (phase 11) : le cookie de session est « httpOnly », posé par le serveur (src/lib/supabase/server.ts, proxy) :
 * ce client NE VOIT PAS la session. Ne jamais l'utiliser pour ouvrir une session ni pour des appels authentifiés ; toute
 * l'authentification passe par des actions serveur. Il ne convient qu'à des lectures publiques (politique `anon` de la RLS).
 * Un besoin futur de session dans le navigateur (temps réel) passera par une route serveur qui fournit un jeton de courte
 * durée : décision à prendre alors, documentée dans docs/security.md, section 8.
 */
export function createClient() {
  const isSecure = typeof window !== 'undefined' && window.location.protocol === 'https:';

  return createBrowserClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { cookieOptions: { sameSite: 'lax', secure: isSecure } },
  );
}
