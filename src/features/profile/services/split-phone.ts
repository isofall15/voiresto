/**
 * Découpe d'un numéro enregistré (format international E.164, « +221771234567 ») en pays de la liste des indicatifs et numéro
 * national, pour pré-remplir le formulaire du profil (liste de pays puis numéro, comme à l'inscription). Module PUR, utilisé
 * dans le navigateur : la découpe ne change JAMAIS le numéro enregistré (le formulaire renvoie « + », indicatif, numéro).
 */

/** Pays de la liste des indicatifs (même forme que les options de l'inscription). */
export type DialOption = { iso2: string; dialCode: string; label: string };

export type SplitPhone = {
  /** Code du pays choisi dans la liste (vide : aucun). */
  iso2: string;
  /** Numéro sans l'indicatif ; sans pays reconnu, le numéro complet tel qu'enregistré (champ libre). */
  national: string;
};

/**
 * Indicatif le plus LONG qui commence le numéro (« +221… » se découpe sur 221, jamais sur 2) ; à indicatif égal (plusieurs
 * pays partagent « +1 »), le premier de la liste. Sans liste, sans numéro ou sans indicatif reconnu : champ libre, numéro
 * complet conservé avec son « + ».
 */
export function splitPhone(phone: string | null, options: readonly DialOption[]): SplitPhone {
  const value = (phone ?? '').trim();
  if (value.length === 0) return { iso2: '', national: '' };
  if (!value.startsWith('+')) return { iso2: '', national: value };

  const digits = value.slice(1);
  let best: DialOption | undefined;
  for (const option of options) {
    if (!digits.startsWith(option.dialCode)) continue;
    if (!best || option.dialCode.length > best.dialCode.length) best = option;
  }
  if (!best) return { iso2: '', national: value };
  return { iso2: best.iso2, national: digits.slice(best.dialCode.length) };
}
