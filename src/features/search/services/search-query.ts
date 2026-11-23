import { roundCoordinate, type LatLng } from '@/lib/utils/coordinates';

/**
 * Ce que le visiteur cherche, côté navigateur, et l'adresse de la requête qui en découle (module PUR, sans Zod : il est embarqué
 * dans le navigateur ; le serveur revalide tout avec `searchParamsSchema`).
 *
 *  - `nearby` : autour d'une position (GPS ou mémorisée) ;
 *  - `approximate` : autour d'une position APPROXIMATIVE déduite de la connexion (le SERVEUR la lit : le navigateur n'envoie aucune
 *    coordonnée) ; jamais de distance affichée ;
 *  - `zone` : par pays, zone administrative, quartier et/ou nom ; classée par distance si une position est connue, sinon par nom.
 *
 * Les coordonnées sont ARRONDIES à trois décimales (environ 110 m) avant de quitter ce module : la position précise ne figure ni
 * dans l'adresse, ni dans les journaux de la plateforme, ni dans la clé de cache.
 */
export type SearchSpec =
  | { kind: 'nearby'; position: LatLng }
  | { kind: 'approximate' }
  | {
      kind: 'zone';
      position: LatLng | null;
      q: string;
      country: string;
      area: string;
      neighborhood: string;
    };

/**
 * Paramètres de la requête (sans curseur), dans un ORDRE FIXE : deux visiteurs qui cherchent la même chose produisent la même adresse,
 * donc partagent la même réponse en cache.
 */
export function buildSearchQuery(spec: SearchSpec): string {
  const params = new URLSearchParams();
  if (spec.kind === 'approximate') {
    params.set('origin', 'ip');
    return params.toString();
  }

  // Ordre alphabétique des noms de paramètres.
  if (spec.kind === 'zone') {
    if (spec.area !== '') params.set('area', spec.area);
    if (spec.country !== '') params.set('country', spec.country);
  }
  const position = spec.position;
  if (position) {
    params.set('lat', String(roundCoordinate(position.latitude)));
    params.set('lng', String(roundCoordinate(position.longitude)));
  }
  if (spec.kind === 'zone') {
    if (spec.neighborhood !== '') params.set('neighborhood', spec.neighborhood);
    if (spec.q !== '') params.set('q', spec.q);
  }
  return params.toString();
}

/** Adresse de la page suivante : la requête de la première page et le curseur reçu. */
export function withCursor(query: string, cursor: string): string {
  return `${query}&cursor=${encodeURIComponent(cursor)}`;
}
