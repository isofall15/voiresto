import 'server-only';
import { z } from 'zod';
import { signStoragePaths } from '@/features/restaurant-photos/queries/photo-views';
import { RESTAURANT_PHOTOS_BUCKET } from '@/features/restaurant-photos/services/register-photo';
import type { DbClient } from '@/lib/security/identity';
import { logger } from '@/lib/security/logger';
import { createPublicClient } from '@/lib/supabase/public';
import type { LatLng } from '@/lib/utils/coordinates';
import type { CursorPosition } from '../services/cursor';
import { SEARCH_PAGE_SIZE, type SearchResultView } from '../types/search';

/**
 * Lecture des résultats de recherche : les DEUX fonctions SQL de la base (`search_nearby_restaurants` et `search_restaurants`),
 * appelées par le client PUBLIC (rôle « anon », sans cookie ni session : la réponse est la même pour tout le monde, donc
 * cachable). Tout le calcul (distance, tri, filtres, éligibilité) se fait dans PostgreSQL/PostGIS : aucune distance n'est calculée
 * dans le serveur applicatif ni dans le navigateur.
 *
 * Recherche « près de moi » d'une position précise : `search_nearby_with_sponsored` ajoute AU PLUS un restaurant sponsorisé
 * proche, en deuxième place, marqué (docs/security.md). C'est la base qui décide : éligibilité, rayon, dates, place.
 *
 * La base renvoie exactement sept colonnes (huit avec le marquage « sponsored ») ; le schéma ci-dessous est STRICT : une colonne en plus (donc une fuite possible de donnée
 * privée après une modification de la fonction) fait échouer la requête plutôt que de partir vers le navigateur. Les miniatures sont
 * des chemins du seau privé ; leurs adresses signées (une heure) sont demandées en UNE requête pour toute la page.
 */

const RPC_TIMEOUT_MS = 4000;

const rowSchema = z.strictObject({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  thumbnail_path: z.string().nullable(),
  distance_m: z.number().nullable(),
  phone_country_code: z.string(),
  phone_number: z.string(),
  sponsored: z.boolean().optional(),
});

export type SearchQuery = {
  /** Point de départ (position arrondie du visiteur ou position approximative) ; nul sans position. */
  position: LatLng | null;
  q: string | null;
  country: string | null;
  area: string | null;
  neighborhood: string | null;
  /** Taille de page, déjà plafonnée (dix au plus) : la base la plafonne aussi. */
  limit: number;
  after: CursorPosition | null;
  /** Réserver la place sponsorisée (position précise seulement ; sans effet sur une recherche par nom ou par zone). */
  withSponsored?: boolean;
};

/** Vrai si la recherche ne porte que sur la proximité (aucun nom ni zone) : fonction de proximité, index GiST. */
export function isProximityOnly(query: SearchQuery): boolean {
  return (
    query.position !== null &&
    query.q === null &&
    query.country === null &&
    query.area === null &&
    query.neighborhood === null
  );
}

/** Appel de la fonction SQL qui convient aux critères, avec un délai propre à chaque appel. */
function callSearch(client: DbClient, query: SearchQuery, limit: number) {
  const signal = AbortSignal.timeout(RPC_TIMEOUT_MS);
  const after = query.after;

  return isProximityOnly(query)
    ? client
        .rpc(query.withSponsored ? 'search_nearby_with_sponsored' : 'search_nearby_restaurants', {
          p_latitude: query.position!.latitude,
          p_longitude: query.position!.longitude,
          p_limit: limit,
          ...(after ? { p_after_distance: after.distance ?? 0, p_after_id: after.id } : {}),
        })
        .abortSignal(signal)
    : client
        .rpc('search_restaurants', {
          ...(query.q !== null ? { p_query: query.q } : {}),
          ...(query.country !== null ? { p_country_id: query.country } : {}),
          ...(query.area !== null ? { p_area_id: query.area } : {}),
          ...(query.neighborhood !== null ? { p_neighborhood: query.neighborhood } : {}),
          ...(query.position
            ? { p_latitude: query.position.latitude, p_longitude: query.position.longitude }
            : {}),
          p_limit: limit,
          ...(after
            ? {
                p_after_id: after.id,
                ...(after.distance !== undefined ? { p_after_distance: after.distance } : {}),
                ...(after.name !== undefined ? { p_after_name: after.name } : {}),
              }
            : {}),
        })
        .abortSignal(signal);
}

export async function searchRestaurants(
  query: SearchQuery,
  client: DbClient = createPublicClient(),
): Promise<SearchResultView[]> {
  const limit = Math.min(Math.max(1, query.limit), SEARCH_PAGE_SIZE);

  let { data, error } = await callSearch(client, query, limit);
  // Une coupure de TRANSPORT (connexion refusée ou réinitialisée, délai dépassé : l'erreur n'a aucun code SQL) est rejouée UNE fois : la
  // recherche est une lecture sans effet de bord. Une erreur de la base (avec un code : délai d'instruction, entrée refusée) ne l'est jamais.
  if (error && !error.code) {
    logger.warn('search_rpc_transport_retry', { reason: String(error.message).slice(0, 120) });
    ({ data, error } = await callSearch(client, query, limit));
  }

  // Jamais le message de la base : il peut citer des noms d'objets. Le code suffit au journal.
  if (error) {
    if (!error.code) logger.error('search_rpc_transport_failed', { reason: String(error.message).slice(0, 120) });
    throw new Error(`Recherche impossible (code ${error.code})`);
  }
  const rows = z.array(rowSchema).max(SEARCH_PAGE_SIZE).parse(data);

  const paths = rows.flatMap((row) => (row.thumbnail_path ? [row.thumbnail_path] : []));
  const urls = await signStoragePaths(client, RESTAURANT_PHOTOS_BUCKET, paths);

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    thumbnailUrl: row.thumbnail_path ? (urls.get(row.thumbnail_path) ?? null) : null,
    distanceMeters: row.distance_m,
    phoneCountryCode: row.phone_country_code,
    phoneNumber: row.phone_number,
    ...(row.sponsored ? { sponsored: true as const } : {}),
  }));
}
