import 'server-only';
import type { Locale } from '@/i18n/config';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import { restaurantDraftDataSchema } from '../schemas/restaurant';
import { EMPTY_FORM_VALUES, type RestaurantFormValues, type WizardStep } from '../types/restaurant';

export type RestaurantDraft = { step: WizardStep; values: RestaurantFormValues };

/**
 * Brouillon de l'assistant du restaurateur connecté (lu avec SON client : la RLS ne lui renvoie que sa ligne). Les réponses sont
 * REVALIDÉES à la lecture (schéma strict) : une ligne inattendue de la base n'atteint jamais l'interface (elle donne « aucun
 * brouillon »).
 */
export async function loadRestaurantDraft(locale: Locale): Promise<RestaurantDraft | null> {
  const auth = await requireUserOrRedirect(locale);

  const { data, error } = await auth.supabase
    .from('restaurant_drafts')
    .select('step, data')
    .eq('owner_id', auth.userId)
    .maybeSingle();
  if (error) throw new Error(`Lecture du brouillon impossible (code ${error.code})`);
  if (!data) return null;

  const parsed = restaurantDraftDataSchema.safeParse(data.data);
  if (!parsed.success) return null;

  const step = Math.min(4, Math.max(1, data.step)) as WizardStep;
  return { step, values: { ...EMPTY_FORM_VALUES, ...stripUndefined(parsed.data) } };
}

function stripUndefined<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}
