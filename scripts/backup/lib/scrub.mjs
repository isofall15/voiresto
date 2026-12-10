/**
 * Expurgation des sorties des scripts de sauvegarde. Le journal du workflow GitHub d'un dépôt PUBLIC est lisible
 * par tous : aucune chaîne de connexion, aucun mot de passe, aucune clé ne doit jamais s'y retrouver, même dans
 * un message d'erreur d'un outil externe. GitHub masque déjà les secrets déclarés ; ceci est une seconde barrière,
 * qui couvre aussi les valeurs que GitHub ne connaît pas (mot de passe extrait d'une URL, par exemple).
 *
 * Module pur.
 */

export const REDACTED = '[expurgé]';

// Formes reconnaissables, expurgées même si elles ne figurent pas dans la liste des secrets connus.
const PATTERNS = [
  // « postgresql://utilisateur:mot-de-passe@hôte » : seul le mot de passe est retiré, l'hôte aide au diagnostic.
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:)[^\s@/]+(@)/gi, `$1${REDACTED}$2`],
  [/AGE-SECRET-KEY-[A-Z0-9]+/g, REDACTED],
  [/\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,})\b/g, REDACTED],
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, REDACTED],
  [/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}/g, REDACTED],
];

/** Valeurs à expurger déduites d'un secret : lui-même et, pour une URL, son mot de passe (brut et encodé). */
export function secretVariants(value) {
  if (typeof value !== 'string' || value.length < 6) return [];
  const variants = new Set([value]);
  try {
    const url = new URL(value);
    if (url.password) {
      variants.add(url.password);
      variants.add(decodeURIComponent(url.password));
    }
  } catch {
    // Pas une URL : la valeur brute suffit.
  }
  variants.add(encodeURIComponent(value));
  return [...variants].filter((variant) => variant.length >= 6);
}

/** Remplace toute occurrence d'un secret connu, puis des formes reconnaissables. */
export function scrubSecrets(text, secrets = []) {
  let result = String(text);
  // Les valeurs les plus longues d'abord : une URL entière avant le mot de passe qu'elle contient.
  const variants = secrets.flatMap(secretVariants).sort((a, b) => b.length - a.length);
  for (const variant of variants) result = result.split(variant).join(REDACTED);
  for (const [pattern, replacement] of PATTERNS) result = result.replace(pattern, replacement);
  return result;
}
