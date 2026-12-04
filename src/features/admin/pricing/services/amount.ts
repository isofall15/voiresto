import { decimalStringToMinor } from '@/lib/payments/amounts';

/**
 * Montant saisi en unité principale → entier en unité minimale de la devise ; nul si ce n'est pas un montant exact et
 * positif. Les espaces (séparateurs de milliers, insécables compris) et la virgule décimale sont acceptés.
 */
export function parseAmount(value: string, decimals: number): number | null {
  const normalized = value.replace(/\s/g, '').replace(',', '.');
  const minor = decimalStringToMinor(normalized, decimals);
  return minor !== null && minor > 0 ? minor : null;
}
