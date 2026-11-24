import { buildWhatsAppLink, internationalNumber } from '@/features/search/services/whatsapp';

/**
 * Coordonnées d'un restaurant pour ses boutons : WhatsApp et appel. Module PUR.
 *
 * Les deux liens sont construits avec les MÊMES règles de prudence (chiffres seulement, norme E.164, 7 à 15 chiffres) : jamais un
 * lien approximatif, jamais un texte venant d'une donnée dans l'adresse. Un numéro inutilisable n'affiche aucun bouton.
 */

/** Lien d'appel « tel:+<numéro international> », ou nul si le numéro est inutilisable. */
export function buildTelLink(countryCode: string, nationalNumber: string): string | null {
  const number = internationalNumber(countryCode, nationalNumber);
  return number ? `tel:+${number}` : null;
}

/** Numéro à afficher : « +221 771234567 » (indicatif, espace, numéro national tel que saisi, espaces réduits). */
export function displayPhone(countryCode: string, nationalNumber: string): string {
  const code = countryCode.replace(/\D/g, '');
  const national = nationalNumber.replace(/\s+/g, ' ').trim();
  return `+${code} ${national}`;
}

export type ContactLinks = { whatsapp: string | null; tel: string | null; display: string };

export function contactLinks(countryCode: string, nationalNumber: string): ContactLinks {
  return {
    whatsapp: buildWhatsAppLink(countryCode, nationalNumber),
    tel: buildTelLink(countryCode, nationalNumber),
    display: displayPhone(countryCode, nationalNumber),
  };
}
