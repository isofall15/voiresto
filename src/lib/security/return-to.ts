import { isSupportedLocale, type Locale } from '@/i18n/config';
import { PRIVATE_SEGMENTS } from './headers';

/**
 * Destination après la connexion (paramètre `returnTo`) : protection contre la REDIRECTION OUVERTE (OWASP, « Unvalidated
 * Redirects »). Le paramètre vient de l'adresse de la page de connexion, donc du navigateur : il est non fiable. On ne
 * le suit que s'il désigne un chemin INTERNE figurant sur la LISTE BLANCHE ; tout autre cas donne le tableau de bord de la
 * langue de la page.
 *
 * Liste blanche : « /{langue}/{espace privé}[/sous-pages] », où la langue est l'une des langues du site et l'espace privé
 * l'un de ceux du proxy (`PRIVATE_SEGMENTS` : tableau de bord, administration). Les pages d'authentification n'y figurent
 * pas (une boucle « connexion puis retour à la connexion » n'a aucun sens).
 *
 * Refusés (liste non exhaustive, tous couverts par les tests) : adresse absolue (« https://… »), adresse sans protocole
 * (« //exemple.com »), protocoles dangereux (« javascript: », « data: »), barre oblique inverse (« /\exemple.com »),
 * remontée d'arborescence (« .. »), caractères encodés (« % »), paramètres et ancre (« ? », « # »), espaces et caractères
 * de contrôle, tout ce qui n'est pas une chaîne.
 *
 * Module PUR (aucune dépendance serveur) : testé sur une table de cas (__tests__/return-to.test.ts).
 */

/** Longueur maximale acceptée : au-delà, ce n'est pas une destination légitime. */
const MAX_LENGTH = 200;

/** Caractères autorisés dans un chemin : lettres, chiffres, point, tilde, tiret, soulignement et barre oblique. */
const SAFE_PATH = /^\/[A-Za-z0-9._~/-]*$/;

/** Un segment de sous-page : identifiant simple (lettres, chiffres, point, tilde, tiret, soulignement), 80 caractères au plus. */
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/;

const PRIVATE_SEGMENT_SET: ReadonlySet<string> = new Set(PRIVATE_SEGMENTS);

/** Destination par défaut : le tableau de bord de la langue. */
export function defaultReturnTo(locale: Locale): string {
  return `/${locale}/dashboard`;
}

/** Vrai si `candidate` est un chemin interne de la liste blanche. */
export function isAllowedReturnTo(candidate: unknown): candidate is string {
  if (typeof candidate !== 'string') return false;
  if (candidate.length === 0 || candidate.length > MAX_LENGTH) return false;
  if (!SAFE_PATH.test(candidate)) return false;

  // « /fr/dashboard/profil » donne ['fr', 'dashboard', 'profil'] ; un segment vide (« // », « / » final) ou « . » / « .. »
  // n'est jamais une destination légitime.
  const parts = candidate.split('/').slice(1);
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return false;

  const [language, space, ...rest] = parts;
  if (!language || !isSupportedLocale(language)) return false;
  if (!space || !PRIVATE_SEGMENT_SET.has(space)) return false;
  return rest.every((part) => SAFE_SEGMENT.test(part));
}

/** Destination à suivre après la connexion : `candidate` s'il est sur la liste blanche, sinon le tableau de bord. */
export function resolveReturnTo(candidate: unknown, locale: Locale): string {
  return isAllowedReturnTo(candidate) ? candidate : defaultReturnTo(locale);
}
