import { parseClientEnv, type ClientEnv } from './client-schema';

/**
 * Variables PUBLIQUES (les seules lisibles dans le navigateur). Elles sont publiées telles quelles : aucun
 * secret ici. Chaque variable est citée en toutes lettres, car Next.js ne remplace dans le code du navigateur
 * que les expressions « process.env.NEXT_PUBLIC_NOM » écrites littéralement.
 *
 * Validation par Zod : côté SERVEUR (rendu, actions, routes), à l'import du module. Dans le NAVIGATEUR, les
 * valeurs ont déjà été validées au démarrage et au build (next.config.ts, schema.ts) puis insérées dans le code :
 * les revalider embarquerait Zod dans chaque page qui utilise le client Supabase (poids mesuré le 19/11/2026 :
 * voir docs/runbooks/environments.md, section 2). Next.js remplace `typeof window` à la compilation, donc la
 * validation et Zod sont absents du code du navigateur.
 */
const raw = {
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
};

export const clientEnv: ClientEnv =
  typeof window === 'undefined' ? parseClientEnv(raw) : (raw as ClientEnv);
