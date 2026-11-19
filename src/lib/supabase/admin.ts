import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { clientEnv } from '@/lib/env/client';
import { serverEnv } from '@/lib/env/server';
import type { Database } from './database.types';

/**
 * Client Supabase ADMINISTRATEUR : clé `service_role`, qui CONTOURNE la RLS. C'est le seul fichier du
 * projet autorisé à utiliser cette clé (CLAUDE.md, section 5).
 *
 * Usages autorisés uniquement :
 *  - les webhooks (après vérification de la signature) ;
 *  - les tâches planifiées (après vérification de CRON_SECRET) ;
 *  - les opérations d'administration, APRÈS contrôle des permissions de l'utilisateur connecté.
 * Toute opération sensible est écrite dans audit_logs. Ne jamais l'appeler depuis un composant, ni avec une
 * donnée du navigateur non validée. Une règle ESLint interdit son import depuis components/ et depuis les
 * fichiers « use client » ; « server-only » fait échouer le build s'il atteint le navigateur.
 */
export function createAdminClient() {
  return createClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    serverEnv.SUPABASE_SERVICE_ROLE_KEY,
    {
      // Pas de session : un client administrateur ne se connecte pas comme un utilisateur.
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    },
  );
}
