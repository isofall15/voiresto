import type { Database } from '@/lib/supabase/database.types';

/** Moyen de paiement (énumération `payment_method` de la base). */
export type PaymentMethod = Database['public']['Enums']['payment_method'];

/** Tous les moyens connus, dans l'ordre d'affichage (le plus courant d'abord). Importable côté navigateur : aucune dépendance serveur. */
export const PAYMENT_METHODS = [
  'wave',
  'orange_money',
  'mtn_momo',
  'other_mobile_money',
  'card',
] as const satisfies readonly PaymentMethod[];

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && (PAYMENT_METHODS as readonly string[]).includes(value);
}
