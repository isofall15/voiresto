import 'server-only';
import { parseUrlList } from './safety';
import { parseCodeList, validateEnvironment } from './schema';

/**
 * Variables d'environnement SECRÈTES, validées à l'import : si une variable manque ou est invalide, ou si les
 * URL Supabase sont incohérentes avec l'environnement (voir safety.ts), l'import échoue avec un message qui
 * cite les variables en cause (jamais leurs valeurs).
 *
 * Ce module ne doit être importé que par du code serveur : « server-only » fait échouer le build s'il atteint
 * le navigateur, et une règle ESLint interdit son import depuis components/ et depuis les fichiers « use client ».
 */
const { server } = validateEnvironment(process.env);

export const serverEnv = {
  ...server,
  /** URL Supabase de production, déjà découpées (liste vide si aucune n'est déclarée). */
  PRODUCTION_SUPABASE_URLS: parseUrlList(server.PRODUCTION_SUPABASE_URLS),
  /** Prestataires de paiement activés, déjà découpés (liste vide : aucun paiement possible). */
  PAYMENT_PROVIDERS: parseCodeList(server.PAYMENT_PROVIDERS),
} as const;
