/**
 * Protection CSRF des routes API qui MODIFIENT l'état (docs/security.md, menace M11).
 *
 *  - les actions serveur de Next.js comparent déjà « Origin » à l'hôte de l'application (voir la documentation de
 *    la version installée, « serverActions.allowedOrigins ») ; `safeAction` y ajoute le refus d'une requête que le
 *    navigateur déclare « cross-site » (en-tête Fetch Metadata) ;
 *  - pour les routes API, ce module vérifie « Origin » contre NOTRE domaine (NEXT_PUBLIC_SITE_URL) et contre l'origine
 *    de la requête elle-même (déploiements de prévisualisation, serveur de test), et exige le type de contenu attendu.
 *
 * Un navigateur envoie toujours « Origin » (ou « Sec-Fetch-Site ») sur une requête POST entre sites, et un script
 * d'une autre origine ne peut ni les modifier ni les supprimer : c'est la base de ce contrôle. Les webhooks et les
 * tâches planifiées sont des appels de serveur à serveur, authentifiés par signature ou secret : ils en sont exemptés.
 */

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isMutatingMethod(method: string): boolean {
  return MUTATING_METHODS.has(method.toUpperCase());
}

/** Chemins d'API appelés de serveur à serveur (signature ou secret), sans navigateur : pas de contrôle d'origine. */
const SERVER_TO_SERVER_PREFIXES = ['/api/webhooks/', '/api/cron/'];

export function isServerToServerPath(pathname: string): boolean {
  return SERVER_TO_SERVER_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/** Origine (schéma, hôte et port) d'une URL ; `null` si l'URL est invalide. */
export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export type OriginCheckInput = {
  /** En-tête « Origin » reçu (peut être absent ou valoir « null »). */
  origin: string | null;
  /** En-tête « Sec-Fetch-Site » (envoyé par les navigateurs modernes). */
  fetchSite: string | null;
  /** Origine de la requête vue par le serveur. */
  requestOrigin: string;
  /** NEXT_PUBLIC_SITE_URL : notre domaine. */
  siteUrl: string;
};

export type OriginCheck = { ok: true } | { ok: false; reason: string };

/**
 * Décide si une requête MODIFIANTE vient de notre origine.
 *  - « Origin » présent : doit être exactement notre origine ou celle de la requête (jamais « null », jamais
 *    un sous-domaine ou un autre port) ;
 *  - « Origin » absent : accepté seulement si le navigateur déclare « same-origin » ou « none » (action de
 *    l'utilisateur) ;
 *  - ni l'un ni l'autre : refusé (aucun navigateur légitime n'envoie une requête modifiante sans ces en-têtes).
 */
export function checkOrigin(input: OriginCheckInput): OriginCheck {
  if (input.origin !== null) {
    const trusted = new Set([originOf(input.siteUrl), input.requestOrigin]);
    return trusted.has(input.origin)
      ? { ok: true }
      : { ok: false, reason: 'Origin étrangère à notre domaine' };
  }
  if (input.fetchSite === 'same-origin' || input.fetchSite === 'none') return { ok: true };
  return { ok: false, reason: 'Ni Origin ni Sec-Fetch-Site same-origin' };
}

/** Type de média d'un en-tête « Content-Type » (sans paramètres, en minuscules), ou `null` si absent. */
export function mediaType(contentType: string | null): string | null {
  if (!contentType) return null;
  return contentType.split(';')[0]?.trim().toLowerCase() || null;
}

/** Vrai si le type de contenu reçu est l'un des types attendus (« application/json » par défaut). */
export function hasExpectedContentType(
  contentType: string | null,
  expected: readonly string[] = ['application/json'],
): boolean {
  const received = mediaType(contentType);
  return received !== null && expected.includes(received);
}
