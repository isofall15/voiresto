import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { clientEnv } from '@/lib/env/client';
import type { Database } from './database.types';

/**
 * Client Supabase PUBLIC du serveur : clé publique (anon), SANS cookie ni session. Il sert aux lectures de référentiels
 * ouverts à tous (pays, devises : politiques « select » pour anon) dans les pages publiques, qui doivent rester statiques :
 * lire les cookies (comme le fait `server.ts`) rendrait la page dynamique et empêcherait sa mise en cache.
 *
 * La RLS s'applique comme pour n'importe quel visiteur : ce client ne peut rien lire ni écrire que ce que voit un visiteur.
 */
export function createPublicClient() {
  return createClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } },
  );
}
