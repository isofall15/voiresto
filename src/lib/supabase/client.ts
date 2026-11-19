import { createBrowserClient } from '@supabase/ssr';
import { clientEnv } from '@/lib/env/client';
import type { Database } from './database.types';

/**
 * Client Supabase du NAVIGATEUR : clé publique uniquement. Sa sécurité repose entièrement sur la RLS
 * (docs/security.md, section 7). Aucune opération privilégiée ici : elles passent par des actions serveur.
 * Le cookie de session est « SameSite=Lax » et « Secure » dès que la page est servie en HTTPS.
 */
export function createClient() {
  const isSecure = typeof window !== 'undefined' && window.location.protocol === 'https:';

  return createBrowserClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { cookieOptions: { sameSite: 'lax', secure: isSecure } },
  );
}
