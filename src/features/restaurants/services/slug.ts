/**
 * Identifiant d'URL (« slug ») d'un restaurant, généré côté SERVEUR à partir du nom : jamais choisi par le navigateur. Format de
 * la contrainte `restaurants_slug_check` : minuscules, chiffres et tirets isolés, 3 à 80 caractères. Un suffixe aléatoire de
 * six caractères rend l'identifiant unique sans compter les restaurants existants ; si la base signale tout de même un
 * doublon (contrainte d'unicité), l'appelant demande un nouveau suffixe.
 */

/** Longueur maximale de la partie tirée du nom : 80 caractères au total moins le tiret et le suffixe. */
const BASE_MAX_LENGTH = 60;
const FALLBACK_BASE = 'restaurant';
const SUFFIX_LENGTH = 6;
const SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Nom sans accent, en minuscules, chiffres et lettres latines séparés par des tirets ; vide si le nom n'a aucune lettre latine. */
export function slugifyName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, BASE_MAX_LENGTH)
    .replace(/-+$/g, '');
}

/** Suffixe aléatoire (lettres minuscules et chiffres), tiré avec le générateur cryptographique de la plateforme. */
export function randomSuffix(): string {
  const bytes = new Uint8Array(SUFFIX_LENGTH);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => SUFFIX_ALPHABET.charAt(byte % SUFFIX_ALPHABET.length)).join('');
}

/** Identifiant complet : nom simplifié (ou « restaurant » si le nom n'a aucune lettre latine), tiret, suffixe aléatoire. */
export function generateSlug(name: string, suffix: () => string = randomSuffix): string {
  const base = slugifyName(name);
  return `${base.length >= 3 ? base : FALLBACK_BASE}-${suffix()}`;
}
