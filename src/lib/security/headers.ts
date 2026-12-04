import { defaultLocale, locales } from '../../i18n/config';

/**
 * En-têtes de sécurité et politique de sécurité des contenus (CSP) : définitions PURES, partagées par
 * next.config.ts (pages publiques, rendu statique) et par le proxy (espaces privés, avec nonce).
 *
 * Imports relatifs uniquement : next.config.ts charge ce fichier sans les alias de chemin du projet.
 *
 * ── Compromis nonce / rendu statique (vérifié dans la documentation de Next.js 16.4.6, « Content Security Policy ») ──
 * Un nonce est généré à CHAQUE requête et Next.js ne l'applique qu'au rendu côté serveur : l'utiliser force le rendu
 * dynamique, ce qui désactive la génération statique (SSG) et l'ISR et empêche la mise en cache par le réseau de
 * diffusion. Nos pages publiques doivent rester statiques ou en ISR (docs/rendering-strategy.md). Donc :
 *  - PAGES PUBLIQUES : en-tête statique (next.config.ts), SANS nonce. Next.js place dans la page des scripts en ligne
 *    (amorçage de l'hydratation, données du rendu serveur) dont le contenu change à chaque page : ils ne peuvent être
 *    ni énumérés ni condensés à la construction. `script-src` doit donc autoriser 'unsafe-inline' ; les autres
 *    directives restent strictes (`default-src 'self'` interdit tout script venu d'ailleurs, `object-src 'none'`,
 *    `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`). Le risque résiduel (un script en ligne injecté)
 *    est contenu par l'absence totale de HTML saisi par l'utilisateur et l'échappement par défaut de React.
 *  - ESPACES PRIVÉS (tableau de bord, administration) : ils sont de toute façon dynamiques (`force-dynamic`, données
 *    de l'utilisateur) : le proxy génère un nonce par requête et applique une politique stricte sans 'unsafe-inline'
 *    (`script-src 'self' 'nonce-…' 'strict-dynamic'`).
 *  - 'unsafe-eval' n'est jamais autorisé.
 */

/** Segments d'URL des espaces privés dynamiques (précédés de la langue) : ils reçoivent la CSP à nonce. */
export const PRIVATE_SEGMENTS = ['dashboard', 'admin'] as const;

const privatePattern = new RegExp(
  `^/(?:${locales.join('|')})/(?:${PRIVATE_SEGMENTS.join('|')})(?:/|$)`,
);

/** Vrai si le chemin appartient à un espace privé (par exemple « /fr/dashboard/restaurants »). */
export function isPrivatePath(pathname: string): boolean {
  return privatePattern.test(pathname);
}

/**
 * TOUTES les pages d'authentification (précédées de la langue) : interdites aux robots et absentes du plan de site (prompt 24).
 */
export const AUTH_ROUTE_SEGMENTS = ['login', 'signup', 'verify-email', 'forgot-password', 'reset-password'] as const;

/**
 * Pages d'authentification statiques (précédées de la langue) : connexion et inscription. Le proxy n'y fait qu'UNE chose,
 * pour un visiteur qui a un cookie de session : le rediriger vers son tableau de bord. Un visiteur anonyme n'y passe pas
 * (aucun cookie, aucun appel réseau) : les pages restent statiques et mises en cache.
 */
export const AUTH_PAGE_SEGMENTS = ['login', 'signup'] as const;

const authPagePattern = new RegExp(`^/(?:${locales.join('|')})/(?:${AUTH_PAGE_SEGMENTS.join('|')})/?$`);

/** Vrai si le chemin est la page de connexion ou d'inscription (par exemple « /fr/login »). */
export function isAuthPagePath(pathname: string): boolean {
  return authPagePattern.test(pathname);
}

/**
 * Fichiers de public/ rangés dans un sous-dossier. Leur premier segment n'a pas de point : sans cette liste, la réécriture ci-dessous
 * (évaluée avant les fichiers) les rendrait introuvables. La liste est EXACTE : toute adresse inventée sous « /icons » reste réécrite.
 * Un test relit public/ : un nouveau fichier rangé dans un sous-dossier doit être ajouté ici.
 */
const NESTED_PUBLIC_FILES = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];

/** Fichiers du plan de site (prompt 24, src/app/sitemap.ts) : « /sitemap/0.xml ». Expression régulière, numéro borné. */
const SITEMAP_FILES_PATTERN = 'sitemap/\\d{1,4}\\.xml';

/**
 * Premier segment d'une adresse qui n'est ni une langue, ni « api », ni « _next » (prompt 17). Depuis que le gabarit de langue ne ferme
 * plus ses paramètres (`dynamicParams`), une adresse comme « /zz/restaurants/x » serait produite à la demande puis MISE EN CACHE : n'importe
 * qui pourrait remplir le cache en inventant des premiers segments. Une RÉÉCRITURE de next.config.ts (évaluée par le routeur avant tout
 * fichier, sans invoquer le proxy ni une fonction) envoie ces adresses vers la page « introuvable » de la langue par défaut, page
 * dynamique : aucune génération, aucune entrée de cache. Les fichiers (un point dans le premier segment : icônes, `robots.txt`...), la
 * racine, les langues, `api` et `_next` ne sont pas touchés.
 *
 * (Ce n'est PAS le proxy : ajouter une entrée à son matcher changeait le traitement des requêtes d'action serveur rediffusées par
 * redirection — constaté par le test « sans session » de tests/e2e/profile.spec.ts.)
 */
export const UNKNOWN_FIRST_SEGMENT_SOURCE = `/:segment((?!(?:${[...locales, 'api', '_next'].join('|')})(?:/|$)|(?:${[
  ...NESTED_PUBLIC_FILES.map((file) => file.replaceAll('.', '\\.')),
  SITEMAP_FILES_PATTERN,
].join('|')})$)[^/.]+)/:path*`;
export const UNKNOWN_FIRST_SEGMENT_DESTINATION = `/${defaultLocale}/introuvable`;

/**
 * En-tête que le proxy ajoute à la requête transmise aux espaces privés : le chemin demandé. Les gabarits et les pages
 * s'en servent pour construire l'adresse de retour (`returnTo`) quand ils redirigent vers la connexion ; le proxy le
 * REMPLACE toujours (une valeur envoyée par le navigateur n'est jamais transmise), et la valeur lue est revalidée.
 */
export const PATHNAME_HEADER = 'x-nearesto-pathname';

/**
 * Page « mot de passe oublié » (précédée de la langue) : la SEULE page publique qui peut charger le défi Cloudflare Turnstile
 * (docs/security.md, section 6.3). Elle a sa propre CSP statique, qui autorise en plus l'origine de Cloudflare pour les scripts
 * et les cadres ; aucune autre page ne l'autorise.
 */
export const CHALLENGE_SEGMENT = 'forgot-password';

/** Origine unique de Cloudflare Turnstile (script du widget et cadre du défi). */
export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

/** Source de l'en-tête CSP statique de la page « mot de passe oublié » (même forme que celle des routes de Next.js). */
export const CHALLENGE_PAGES_SOURCE = `/:locale(${locales.join('|')})/${CHALLENGE_SEGMENT}`;

/**
 * Source de l'en-tête CSP statique de next.config.ts : toute page SAUF les routes API, les fichiers de Next.js, les
 * espaces privés (dont le proxy pose sa propre CSP : deux en-têtes CSP se cumuleraient et se contrediraient) et la page du défi
 * (qui a sa propre CSP, pour la même raison).
 */
export const PUBLIC_PAGES_SOURCE = `/((?!api/|_next/|(?:${locales.join('|')})/(?:${PRIVATE_SEGMENTS.join('|')}|${CHALLENGE_SEGMENT})(?:/|$)).*)`;

export type CspOptions = {
  /** Nonce de la requête (espaces privés). Absent : politique des pages publiques. */
  nonce?: string;
  /** NEXT_PUBLIC_SUPABASE_URL : seule origine externe autorisée (API, stockage, temps réel). */
  supabaseUrl: string;
  /** NEXT_PUBLIC_SITE_URL : « upgrade-insecure-requests » n'est demandé que pour un site en HTTPS. */
  siteUrl: string;
  /** Page du défi Turnstile : autorise l'origine de Cloudflare pour les scripts et les cadres, et rien d'autre. */
  challenge?: boolean;
};

function origins(url: string): string[] {
  try {
    const parsed = new URL(url);
    const secure = parsed.protocol === 'https:';
    // L'API Supabase et son temps réel (WebSocket) partagent la même origine.
    return [parsed.origin, `${secure ? 'wss' : 'ws'}://${parsed.host}`];
  } catch {
    return [];
  }
}

/**
 * Politique de sécurité des contenus. Toujours : `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`,
 * `form-action 'self'`, `frame-ancestors 'none'`, jamais 'unsafe-eval'. Les images, les connexions et les polices ne
 * viennent que de notre origine et de celle de Supabase.
 */
export function buildContentSecurityPolicy(options: CspOptions): string {
  const supabase = origins(options.supabaseUrl);
  const [supabaseOrigin] = supabase;

  const challenge = options.challenge ? ` ${TURNSTILE_ORIGIN}` : '';
  const scriptSrc = options.nonce
    ? `script-src 'self' 'nonce-${options.nonce}' 'strict-dynamic'${challenge}`
    : `script-src 'self' 'unsafe-inline'${challenge}`;
  // Les attributs « style="…" de React ne se couvrent pas par un nonce : style-src-attr les autorise seuls.
  const styleSrc = options.nonce
    ? `style-src 'self' 'nonce-${options.nonce}'; style-src-attr 'unsafe-inline'`
    : "style-src 'self' 'unsafe-inline'";

  const directives = [
    "default-src 'self'",
    scriptSrc,
    styleSrc,
    `img-src 'self' data: blob:${supabaseOrigin ? ` ${supabaseOrigin}` : ''}`,
    "font-src 'self'",
    `connect-src 'self'${supabase.length > 0 ? ` ${supabase.join(' ')}` : ''}`,
    "manifest-src 'self'",
    "media-src 'self'",
    "worker-src 'self'",
    options.challenge ? `frame-src ${TURNSTILE_ORIGIN}` : "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (options.siteUrl.startsWith('https://')) directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

/** CSP des routes API : elles ne servent ni page ni ressource. */
export const API_CONTENT_SECURITY_POLICY = "default-src 'none'; frame-ancestors 'none'";

export type HeaderEntry = { key: string; value: string };

/**
 * En-têtes de sécurité communs à TOUTES les réponses (pages publiques, espaces privés, routes API).
 *  - Strict-Transport-Security : un an, sous-domaines compris ; le préchargement ne se demande qu'après validation ;
 *  - X-Content-Type-Options : le navigateur ne devine pas le type des fichiers ;
 *  - Referrer-Policy : seule l'origine part vers d'autres sites ;
 *  - Permissions-Policy : géolocalisation limitée à NOTRE origine, tout le reste coupé ;
 *  - X-Frame-Options : doublon de `frame-ancestors 'none'` pour les navigateurs anciens ;
 *  - Cross-Origin-Opener-Policy : isole la fenêtre des autres sites.
 */
export const BASE_SECURITY_HEADERS: readonly HeaderEntry[] = [
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value:
      'geolocation=(self), camera=(), microphone=(), payment=(), usb=(), accelerometer=(), gyroscope=(), magnetometer=(), interest-cohort=()',
  },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

/** Applique les en-têtes de sécurité communs (et la CSP donnée) à une réponse construite par le proxy. */
export function applySecurityHeaders(headers: Headers, csp: string): void {
  for (const { key, value } of BASE_SECURITY_HEADERS) headers.set(key, value);
  headers.set('Content-Security-Policy', csp);
}
