/**
 * Expurgation des données personnelles et des secrets avant toute écriture dans un journal (CLAUDE.md, section 5 :
 * « aucune donnée personnelle (e-mail, téléphone, position précise, mot de passe, jeton) dans les logs »).
 *
 * Deux protections complémentaires, car aucune ne suffit seule :
 *  1. par NOM de champ : tout champ dont le nom évoque une donnée sensible est remplacé, quelle que soit sa valeur ;
 *  2. par FORME de la valeur : dans un texte libre (message d'erreur, chemin), les e-mails, jetons, numéros de
 *     téléphone et couples de coordonnées sont remplacés même si le nom du champ est innocent.
 *
 * Module pur, sans dépendance serveur : utilisable partout, y compris par le proxy et les tests.
 */

export const REDACTED = '[expurgé]';

/** Mots (après découpage du nom en camelCase, snake_case et kebab-case) qui désignent une donnée sensible. */
const SENSITIVE_WORDS = new Set([
  'password',
  'passwd',
  'pwd',
  'passphrase',
  'secret',
  'token',
  'jwt',
  'authorization',
  'cookie',
  'cookies',
  'apikey',
  'credential',
  'credentials',
  'otp',
  'email',
  'mail',
  'phone',
  'tel',
  'telephone',
  'mobile',
  'whatsapp',
  'latitude',
  'longitude',
  'lat',
  'lng',
  'lon',
  'coordinates',
  'coords',
  'geolocation',
  'ip',
  'address',
  'iban',
  'card',
  'cvv',
  'ssn',
]);

/** Un champ dont le nom se termine par ces mots est une empreinte ou un identifiant dérivé : jamais sensible. */
const SAFE_SUFFIXES = new Set(['hash', 'digest', 'count', 'length', 'id']);

/** Découpe « accessToken », « user_email » ou « x-api-key » en mots minuscules. */
function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

/** Vrai si le NOM d'un champ évoque une donnée sensible. */
export function isSensitiveKey(name: string): boolean {
  const parts = words(name);
  if (parts.length === 0) return false;
  const last = parts[parts.length - 1]!;
  // « ipHash », « emailHash », « userId » : empreinte ou identifiant, pas la donnée elle-même.
  if (parts.length > 1 && SAFE_SUFFIXES.has(last)) return false;
  if (parts.includes('apikey') || (parts.includes('api') && parts.includes('key'))) return true;
  return parts.some((part) => SENSITIVE_WORDS.has(part));
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
// Clés d'API usuelles (Stripe, Supabase, GitHub...) : préfixe connu suivi d'un long identifiant.
const KEY_PREFIX =
  /\b(?:sk|pk|rk|sb_secret|sb_publishable|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{16,}/g;
// Numéro de téléphone : « + » puis au moins 7 chiffres (avec séparateurs), ou 9 chiffres et plus d'un seul tenant.
const PHONE = /\+\d[\d\s().-]{5,}\d|\b\d{9,15}\b/g;
// Couple de coordonnées décimales précises : « 14.6928, -17.4467 ».
const COORDINATES = /-?\d{1,3}\.\d{3,}\s*[,;]\s*-?\d{1,3}\.\d{3,}/g;

/** Remplace, dans un texte libre, tout ce qui a la forme d'une donnée personnelle ou d'un secret. */
export function scrubString(value: string): string {
  return value
    .replace(JWT, REDACTED)
    .replace(BEARER, (_match, scheme: string) => `${scheme} ${REDACTED}`)
    .replace(KEY_PREFIX, REDACTED)
    .replace(EMAIL, REDACTED)
    .replace(COORDINATES, REDACTED)
    .replace(PHONE, REDACTED);
}

/**
 * Identifiants de corrélation : une empreinte d'erreur de Next.js (« 3892014471 ») ressemble à un numéro de téléphone.
 * Ces champs-là, quand leur valeur a la forme d'un identifiant sûr, ne sont PAS nettoyés par la forme de la valeur :
 * ils doivent rester lisibles pour relier une page d'erreur à ses journaux.
 */
const CORRELATION_KEYS = new Set(['errorid', 'requestid', 'digest', 'traceid', 'correlationid']);
const SAFE_IDENTIFIER = /^[A-Za-z0-9_:.-]{1,100}$/;

const MAX_DEPTH = 6;
const MAX_ARRAY = 50;
const MAX_STRING = 2000;

/** Représentation journalisable d'une erreur : nom, message et trace expurgés, code et empreinte conservés. */
function redactError(error: Error): Record<string, unknown> {
  const extra = error as Error & { code?: unknown; digest?: unknown };
  return {
    name: error.name,
    message: scrubString(error.message).slice(0, MAX_STRING),
    ...(typeof extra.code === 'string' ? { code: extra.code } : {}),
    ...(typeof extra.digest === 'string' ? { digest: extra.digest } : {}),
    ...(error.stack ? { stack: scrubString(error.stack).slice(0, MAX_STRING * 2) } : {}),
  };
}

/**
 * Copie expurgée d'une valeur quelconque, prête pour un journal ou un état d'audit : champs sensibles remplacés,
 * textes nettoyés, profondeur et taille bornées, références circulaires coupées. Ne modifie jamais l'original.
 */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubString(value).slice(0, MAX_STRING);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Error) return redactError(value);
  if (typeof value !== 'object') return undefined;
  if (depth >= MAX_DEPTH) return '[profondeur]';
  if (seen.has(value)) return '[circulaire]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((item) => redact(item, depth + 1, seen));
  }
  if (value instanceof Headers) {
    // Jamais les en-têtes bruts : ils portent cookies et jetons.
    return REDACTED;
  }

  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (
      typeof item === 'string' &&
      CORRELATION_KEYS.has(key.toLowerCase()) &&
      SAFE_IDENTIFIER.test(item)
    ) {
      result[key] = item;
    } else {
      result[key] = isSensitiveKey(key) ? REDACTED : redact(item, depth + 1, seen);
    }
  }
  return result;
}
