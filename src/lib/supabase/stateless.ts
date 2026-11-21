import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { clientEnv } from '@/lib/env/client';
import type { Database } from './database.types';

/**
 * Client Supabase ÉPHÉMÈRE : clé publique (anon), AUCUN stockage de session (ni cookie, ni mémoire partagée), aucun
 * rafraîchissement. Il sert à demander au service d'authentification une réponse sans toucher à la session du navigateur courant,
 * par exemple contrôler le mot de passe actuel d'un utilisateur déjà connecté (`signInWithPassword`) : avec le client serveur
 * ordinaire (cookies), cette connexion remplacerait la session de l'utilisateur.
 *
 * Un client est créé PAR appel et jamais conservé. Les jetons qu'il reçoit ne quittent jamais le serveur : l'appelant révoque la
 * session ouverte pour le contrôle dès qu'il a sa réponse.
 */
export function createStatelessClient() {
  return createClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } },
  );
}
