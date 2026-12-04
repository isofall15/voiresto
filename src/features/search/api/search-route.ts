import 'server-only';
import { NotFoundError, ValidationError } from '@/lib/security/errors';
import { readApproximateLocation, type ApproximateLocation } from '@/lib/security/client-geo';
import { logger } from '@/lib/security/logger';
import { applyRateLimit } from '@/lib/security/pipeline';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeRoute } from '@/lib/security/safe-route';
import { getHmacKey, getRequestContext } from '@/lib/security/services';
import type { LatLng } from '@/lib/utils/coordinates';
import { searchRestaurants, type SearchQuery } from '../queries/search-restaurants';
import { searchParamsSchema, type SearchParams } from '../schemas/search';
import { decodeCursor, encodeCursor, type SearchFingerprint } from '../services/cursor';
import {
  SEARCH_MAX_DEPTH,
  SEARCH_PAGE_SIZE,
  type SearchPageView,
  type SearchResultView,
} from '../types/search';

/**
 * GET /api/search : API PUBLIQUE de la recherche géographique (docs/security.md, section 25).
 *
 *  - paramètres validés par un schéma strict (position arrondie à trois décimales, nom, zone, curseur, taille de page) ;
 *  - limitation de débit par adresse IP : toutes les recherches (`publicSearch`) ET, en plus, les pages suivantes (`searchPages`),
 *    contre l'énumération de la plateforme page après page ;
 *  - réponse MINIMALE : au plus dix restaurants, sept champs chacun (plus « sponsored » sur la place sponsorisée),
 *    curseur signé ; aucune donnée privée ;
 *  - place sponsorisée : demandée seulement pour une position précise, jamais pour la localisation par adresse IP (le rayon
 *    n'aurait pas de sens) ;
 *  - cache : `public, s-maxage` court avec `stale-while-revalidate` (les visiteurs d'un même quartier partagent la même réponse,
 *    car la position est arrondie) ; jamais de cookie dans la réponse. La localisation par adresse IP, elle, dépend du visiteur :
 *    `private, no-store` ;
 *  - AUCUNE coordonnée dans les journaux : seul un événement sans position (mode, nombre de résultats, durée) est écrit.
 */

/**
 * Cache du réseau de diffusion : trente secondes, puis servie périmée jusqu'à soixante secondes de plus pendant la relecture. Un
 * restaurant suspendu ou échu peut donc rester visible 90 secondes au plus dans une réponse en cache (l'éligibilité est contrôlée
 * par la base à chaque requête qui l'atteint).
 */
export const SEARCH_CACHE_CONTROL = 'public, s-maxage=30, stale-while-revalidate=60';
const PRIVATE_CACHE_CONTROL = 'private, no-store';

type Origin = { position: LatLng | null; approximate: ApproximateLocation | null };

/** Point de départ de la recherche : position arrondie du visiteur, localisation approximative (en-têtes de Vercel) ou aucun. */
function resolveOrigin(input: SearchParams, request: Request): Origin {
  if (input.origin === 'ip') {
    const approximate = readApproximateLocation(request.headers);
    if (!approximate) throw new NotFoundError('Localisation approximative indisponible');
    return {
      position: { latitude: approximate.latitude, longitude: approximate.longitude },
      approximate,
    };
  }
  if (input.lat !== undefined && input.lng !== undefined) {
    return { position: { latitude: input.lat, longitude: input.lng }, approximate: null };
  }
  return { position: null, approximate: null };
}

/** Les critères normalisés : ils entrent dans la signature du curseur. */
function fingerprintOf(input: SearchParams, origin: Origin): SearchFingerprint {
  return {
    latitude: origin.position?.latitude ?? null,
    longitude: origin.position?.longitude ?? null,
    approximate: origin.approximate !== null,
    q: input.q ?? null,
    country: input.country ?? null,
    area: input.area ?? null,
    neighborhood: input.neighborhood ?? null,
  };
}

/** Curseur de la page suivante : signé, nul si la page est incomplète (fin des résultats) ou la profondeur maximale atteinte. */
function nextCursorFor(
  rows: readonly SearchResultView[],
  limit: number,
  delivered: number,
  ranked: 'distance' | 'name',
  fingerprint: SearchFingerprint,
): string | null {
  const last = rows.at(-1);
  if (!last || rows.length < limit) return null;
  const position =
    ranked === 'distance'
      ? last.distanceMeters === null
        ? null
        : { delivered: delivered + rows.length, id: last.id, distance: last.distanceMeters }
      : { delivered: delivered + rows.length, id: last.id, name: last.name };
  return position ? encodeCursor(fingerprint, position, getHmacKey()) : null;
}

export async function handleSearch(input: SearchParams, request: Request): Promise<Response> {
  const started = Date.now();
  const origin = resolveOrigin(input, request);
  const fingerprint = fingerprintOf(input, origin);
  const ranked = origin.position ? 'distance' : 'name';

  let after = null;
  if (input.cursor !== undefined) {
    // Page suivante : compteur de pages distinct (protection contre l'énumération), puis vérification de la signature.
    await applyRateLimit(await getRequestContext(), RATE_LIMIT_RULES.searchPages, 'search.pages');
    after = decodeCursor(fingerprint, input.cursor, getHmacKey());
    // Un curseur qui ne correspond pas au classement de CETTE recherche est refusé comme une falsification.
    const sameRanking = after !== null && (ranked === 'distance' ? after.distance !== undefined : after.name !== undefined);
    if (!after || !sameRanking) throw new ValidationError({ cursor: ['invalid_cursor'] });
  }

  const delivered = after?.delivered ?? 0;
  // Taille de page : jamais plus de dix, et jamais au-delà de la profondeur maximale.
  const limit = Math.min(input.limit ?? SEARCH_PAGE_SIZE, SEARCH_PAGE_SIZE, SEARCH_MAX_DEPTH - delivered);

  const query: SearchQuery = {
    position: origin.position,
    q: input.q ?? null,
    country: input.country ?? null,
    area: input.area ?? null,
    neighborhood: input.neighborhood ?? null,
    limit,
    after,
    ...(origin.position && !origin.approximate ? { withSponsored: true } : {}),
  };
  // Plafond imposé une dernière fois ici : même si la base renvoyait trop de lignes, la réponse n'en contient jamais plus que `limit`.
  const rows = (await searchRestaurants(query)).slice(0, limit);
  const nextCursor = nextCursorFor(rows, limit, delivered, ranked, fingerprint);

  // Localisation approximative : JAMAIS de distance affichée (une adresse IP ne situe pas à quelques centaines de mètres).
  const results = origin.approximate ? rows.map((row) => ({ ...row, distanceMeters: null })) : [...rows];

  const body: SearchPageView = {
    results,
    nextCursor,
    ...(origin.approximate ? { approximate: { city: origin.approximate.city } } : {}),
  };

  // Aucune position, aucune adresse IP : seulement de quoi mesurer la latence et le débit.
  logger.info('search_served', {
    mode: origin.approximate ? 'approximate' : origin.position ? 'position' : 'area',
    nearbyOnly: input.q === undefined && input.country === undefined && input.area === undefined,
    page: after ? 'next' : 'first',
    resultCount: results.length,
    durationMs: Date.now() - started,
  });

  return Response.json(body, {
    headers: { 'Cache-Control': origin.approximate ? PRIVATE_CACHE_CONTROL : SEARCH_CACHE_CONTROL },
  });
}

export const searchRoute = safeRoute({
  name: 'search',
  method: 'GET',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.publicSearch,
  schema: searchParamsSchema,
  handler: ({ input, request }) => handleSearch(input, request),
});
