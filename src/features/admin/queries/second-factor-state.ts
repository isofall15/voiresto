import 'server-only';
import { isAdminSecondFactorRequired } from '@/lib/env/safety';
import type { AuthContext } from '@/lib/security/guards';

/**
 * Où en est la double authentification de la session courante :
 *  - « done » : rien à faire (session à deux facteurs, ou dispense locale) ;
 *  - « verify » : une application est configurée, il reste à saisir son code ;
 *  - « enrol » : aucune application configurée.
 */
export type SecondFactorState = 'done' | 'verify' | 'enrol';

export async function loadSecondFactorState(context: AuthContext): Promise<SecondFactorState> {
  if (!isAdminSecondFactorRequired(process.env)) return 'done';

  const claims = await context.supabase.auth.getClaims();
  if (claims.data?.claims.aal === 'aal2') return 'done';

  const factors = await context.supabase.auth.mfa.listFactors();
  if (factors.error) throw new Error('Lecture des facteurs d’authentification impossible');
  return factors.data.totp.length > 0 ? 'verify' : 'enrol';
}
