import 'server-only';
import { ForbiddenError, ValidationError } from '@/lib/security/errors';
import { ADMIN_OUTCOMES, type AdminOutcome, type AdminResult } from '../schemas/outcomes';

/**
 * Lecture de la réponse d'une action d'administration de la base (fonctions « admin_* »). La base fait tous les contrôles
 * (permission, second facteur, motif, transition) et écrit le journal ; ici, ses réponses deviennent un résultat que
 * l'interface sait traduire, et ses erreurs des erreurs sûres (aucun message technique ne remonte).
 */
type RpcResponse = { data: unknown; error: { code?: string } | null };

/** Erreur d'une fonction d'administration de la base, traduite en erreur sûre. */
export function readAdminRpcError(error: { code?: string }, action: string): never {
  if (error.code === '42501') throw new ForbiddenError(`${action} refusée par la base`);
  if (error.code === '22023') throw new ValidationError({ _: ['invalid'] });
  throw new Error(`${action} impossible (code ${error.code})`);
}

/** Codes d'une contrainte de la base qui refuse la valeur saisie (contrôle, unicité, référence, chevauchement). */
const REFUSED_VALUE_CODES = ['23514', '23505', '23503', '23P01'];

/**
 * Erreur d'une écriture directe (politiques et contraintes de la base) : une valeur refusée devient une erreur de saisie,
 * les autres suivent les mêmes règles qu'une fonction d'administration.
 */
export function readWriteError(error: { code?: string }, action: string): never {
  if (error.code && REFUSED_VALUE_CODES.includes(error.code)) throw new ValidationError({ _: ['invalid'] });
  readAdminRpcError(error, action);
}

export function readAdminRpc(response: RpcResponse, action: string): AdminResult & { data: Record<string, unknown> } {
  if (response.error) readAdminRpcError(response.error, action);
  const data = (response.data ?? {}) as Record<string, unknown>;
  if (data.ok === true) return { outcome: 'done', data };
  const code = String(data.code);
  if (!(ADMIN_OUTCOMES as readonly string[]).includes(code)) {
    throw new Error(`${action} : réponse inattendue de la base`);
  }
  return { outcome: code as AdminOutcome, data };
}
