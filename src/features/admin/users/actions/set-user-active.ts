'use server';

import { ForbiddenError, NotFoundError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { setUserActiveSchema } from '../schemas/user-actions';

/**
 * Suspension et réactivation d'un compte (« users:suspend »). Un compte suspendu perd tout droit dès sa requête suivante :
 * chaque garde et chaque politique de la base lisent « profiles.is_active ». L'écriture passe par le client de
 * l'administrateur : la base refuse de suspendre son propre compte, ou un superadministrateur sans l'être soi-même, et inscrit
 * elle-même l'état avant et après dans le journal. Aucune clé de service n'est utilisée.
 *
 * Le compte n'est volontairement PAS « banni » auprès du service d'authentification : celui-ci répondrait « compte banni »
 * même avec un mauvais mot de passe, ce qui révélerait l'état d'un compte à qui connaît son adresse.
 */
export type SetUserActiveOutcome = { status: 'suspended' | 'reactivated' };

export const setUserActiveAction = safeAction({
  name: 'admin.user-status',
  access: { kind: 'permission', permission: 'users:suspend' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: setUserActiveSchema,
  audit: {
    action: 'admin.user_status',
    resourceType: 'user',
    resourceId: (input) => input?.userId,
  },
  handler: async ({ input, auth }): Promise<SetUserActiveOutcome> => {
    if (input.userId === auth.userId) throw new ForbiddenError('Son propre compte');

    const { data, error } = await auth.supabase
      .from('profiles')
      .update({ is_active: input.active })
      .eq('id', input.userId)
      .select('id');
    if (error) {
      // Refus de la base (superadministrateur protégé) : consigné comme un refus.
      if (error.code === '42501') throw new ForbiddenError('Suspension refusée par la base');
      throw new Error(`Changement d'état du compte impossible (code ${error.code})`);
    }
    if (data.length === 0) throw new NotFoundError('Compte inexistant');

    return { status: input.active ? 'reactivated' : 'suspended' };
  },
});
