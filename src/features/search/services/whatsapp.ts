/**
 * Lien WhatsApp d'un restaurant : « https://wa.me/<numéro international> ».
 *
 * Le numéro est stocké en deux morceaux validés par la base (indicatif : 1 à 4 chiffres ; numéro national : 4 à 14 chiffres), mais
 * le lien est construit ici avec une prudence supplémentaire : une donnée mal formée (importée, ancienne, modifiée à la main) ne
 * doit jamais produire un lien cassé ni une adresse piégée. Règles :
 *  - on ne garde que les CHIFFRES (espaces, « + », tirets, points, parenthèses disparaissent) ; toute autre lettre ou symbole
 *    rend le numéro invalide ;
 *  - les zéros de tête du numéro national sont retirés (préfixe de ligne nationale, « 0771234567 ») ;
 *  - le numéro international (indicatif + national) fait 7 à 15 chiffres (norme E.164) et ne commence pas par zéro ;
 *  - sinon : AUCUN lien (le bouton n'est pas affiché), jamais un lien approximatif.
 *
 * Le lien ne contient que des chiffres : aucun texte venant d'une donnée n'est injecté dans l'adresse. L'appelant ajoute
 * `rel="noopener noreferrer"` et `target="_blank"`.
 *
 * Module PUR.
 */

const WHATSAPP_ORIGIN = 'https://wa.me/';

/** Chiffres seuls d'une saisie, ou nul si elle contient autre chose que des chiffres et des séparateurs usuels. */
function digitsOnly(value: string): string | null {
  const trimmed = value.trim();
  if (!/^[+\d\s().-]*$/.test(trimmed)) return null;
  return trimmed.replace(/\D/g, '');
}

/** Numéro international nettoyé (chiffres seuls, sans « + »), ou nul si l'indicatif et le numéro ne forment pas un numéro valable. */
export function internationalNumber(countryCode: string, nationalNumber: string): string | null {
  const code = digitsOnly(countryCode);
  const national = digitsOnly(nationalNumber);
  if (!code || !national) return null;

  const nationalWithoutTrunk = national.replace(/^0+/, '');
  if (code.length > 4 || code.startsWith('0') || nationalWithoutTrunk === '') return null;

  const full = `${code}${nationalWithoutTrunk}`;
  return full.length >= 7 && full.length <= 15 ? full : null;
}

/** Lien WhatsApp d'un restaurant, ou nul si son numéro est inutilisable. */
export function buildWhatsAppLink(countryCode: string, nationalNumber: string): string | null {
  const number = internationalNumber(countryCode, nationalNumber);
  return number ? `${WHATSAPP_ORIGIN}${number}` : null;
}
