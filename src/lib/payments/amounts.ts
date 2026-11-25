/**
 * Conversion des montants entre l'unité minimale de la devise (entier, comme dans la base) et la chaîne décimale en unité
 * principale que certains prestataires échangent (SasPay : « 3000.00 »). Aucun calcul en nombre à virgule : tout passe par des
 * entiers et du texte, pour qu'un montant ne soit jamais arrondi par erreur.
 *
 * Les décimales sont celles de l'ISO 4217 pour les devises des pays pris en charge (supabase/seed/001_currencies.sql) ; un test
 * compare ce tableau au fichier de départ de la base, pour qu'aucune des deux copies ne dérive seule.
 */
export const CURRENCY_DECIMALS: Readonly<Record<string, number>> = {
  CDF: 2,
  GHS: 2,
  GNF: 0,
  KES: 2,
  MWK: 2,
  NGN: 2,
  RWF: 0,
  TZS: 2,
  UGX: 0,
  XAF: 0,
  XOF: 0,
  ZMW: 2,
};

/** Nombre de décimales de la devise ; `null` si elle n'est pas connue (jamais de valeur par défaut devinée). */
export function currencyDecimals(currencyCode: string): number | null {
  return Object.hasOwn(CURRENCY_DECIMALS, currencyCode) ? CURRENCY_DECIMALS[currencyCode]! : null;
}

/** Entier positif ou nul en unité minimale → chaîne décimale en unité principale (3000, 0 décimale → « 3000 » ; 6700, 2 décimales → « 67.00 »). */
export function minorToDecimalString(amountMinor: number, decimals: number): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new RangeError('Montant invalide : entier positif ou nul attendu');
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 6) {
    throw new RangeError('Nombre de décimales invalide');
  }
  if (decimals === 0) return String(amountMinor);
  const digits = String(amountMinor).padStart(decimals + 1, '0');
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}

/**
 * Chaîne décimale en unité principale → entier en unité minimale ; `null` si la chaîne n'est pas un montant exact dans cette
 * devise. « 3000.00 » vaut 3000 pour une devise sans décimale (zéros de fin acceptés), mais « 3000.50 » est refusé : on ne
 * tronque jamais une fraction qui compte.
 */
export function decimalStringToMinor(value: string, decimals: number): number | null {
  const match = /^(\d{1,15})(?:\.(\d{1,12}))?$/.exec(value);
  if (!match) return null;
  const whole = match[1]!;
  const fraction = match[2] ?? '';
  const kept = fraction.slice(0, decimals).padEnd(decimals, '0');
  const dropped = fraction.slice(decimals);
  if (/[^0]/.test(dropped)) return null;
  const minor = Number(`${whole}${kept}`);
  return Number.isSafeInteger(minor) ? minor : null;
}
