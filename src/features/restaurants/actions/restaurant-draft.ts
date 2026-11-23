'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { deleteRestaurantDraftSchema, saveRestaurantDraftSchema } from '../schemas/restaurant';

/**
 * Enregistrement du brouillon de l'assistant de création : les réponses déjà données, reprises à la visite suivante. Une ligne
 * par restaurateur (la clé est son identité : jamais un identifiant reçu). Écrit avec le client de l'utilisateur : la RLS ne lui
 * laisse lire et écrire que SON brouillon. Les réponses sont validées par un schéma strict (bornes, texte brut) : le brouillon
 * est un texte brut, jamais interprété comme du HTML.
 */
export const saveRestaurantDraftAction = safeAction({
  name: 'restaurant.draft-save',
  access: { kind: 'role', role: 'restaurateur' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: saveRestaurantDraftSchema,
  handler: async ({ input, auth }) => {
    // Mise à jour d'abord (le droit de modification ne couvre que l'étape et les réponses, jamais le propriétaire), puis création.
    const updated = await auth.supabase
      .from('restaurant_drafts')
      .update({ step: input.step, data: input.data })
      .eq('owner_id', auth.userId)
      .select('owner_id');
    if (updated.error) {
      throw new Error(`Enregistrement du brouillon impossible (code ${updated.error.code})`);
    }
    if (updated.data.length === 0) {
      const inserted = await auth.supabase
        .from('restaurant_drafts')
        .insert({ owner_id: auth.userId, step: input.step, data: input.data });
      if (inserted.error) {
        throw new Error(`Enregistrement du brouillon impossible (code ${inserted.error.code})`);
      }
    }
    return { saved: true as const };
  },
});

/** Effacement du brouillon (« Recommencer ») : celui de la session, rien d'autre. */
export const deleteRestaurantDraftAction = safeAction({
  name: 'restaurant.draft-delete',
  access: { kind: 'role', role: 'restaurateur' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: deleteRestaurantDraftSchema,
  handler: async ({ auth }) => {
    const { error } = await auth.supabase
      .from('restaurant_drafts')
      .delete()
      .eq('owner_id', auth.userId);
    if (error) throw new Error(`Suppression du brouillon impossible (code ${error.code})`);
    return { deleted: true as const };
  },
});
