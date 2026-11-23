import { z } from 'zod';
import { decodeSigned, encodeSigned } from '@/lib/security/signed-value';
import { SEARCH_MAX_DEPTH, SEARCH_NAME_MAX_LENGTH } from '../types/search';

/**
 * Curseur de pagination de la recherche : la position de la DERNIÈRE ligne vue, SIGNÉE par le serveur (HMAC-SHA256).
 *
 *  - Position : (distance, identifiant) pour un classement par distance, (nom, identifiant) pour un classement par nom. La page
 *    suivante reprend STRICTEMENT après cette clé : aucun doublon, aucune omission, même si des restaurants ont la même distance. La
 *    distance du curseur n'a pas besoin d'une précision parfaite : l'API ne garde que quinze chiffres significatifs, et la base relit
 *    la distance exacte de la dernière ligne par son identifiant (supabase/migrations/20261123160000_proximity_search.sql).
 *  - Profondeur `k` : le nombre de résultats déjà livrés. Le serveur refuse d'aller au-delà de SEARCH_MAX_DEPTH (cinquante).
 *  - Signature liée à la RECHERCHE : le domaine de la signature contient les paramètres (position arrondie, nom, zone...). Un
 *    curseur ne sert donc que pour la recherche qui l'a produit : impossible de le fabriquer ou de l'appliquer à une autre
 *    recherche pour franchir la profondeur maximale ou lire hors de la liste prévue.
 *
 * Le curseur ne contient que ce que la page précédente a déjà montré (distance et identifiant d'un restaurant public, nom
 * public) : le signer protège l'intégrité, pas un secret. Module pur : la clé est un paramètre.
 */

/** Critères de la recherche, dans une forme normalisée : ils entrent dans la signature. */
export type SearchFingerprint = {
  latitude: number | null;
  longitude: number | null;
  /** Localisation approximative par adresse IP (les coordonnées sont alors celles des en-têtes de la plateforme). */
  approximate: boolean;
  q: string | null;
  country: string | null;
  area: string | null;
  neighborhood: string | null;
};

export type CursorPosition = {
  /** Résultats déjà livrés (cette page comprise). */
  delivered: number;
  id: string;
  /** Distance en mètres (classement par distance). */
  distance?: number;
  /** Nom (classement par nom). */
  name?: string;
};

const payloadSchema = z.strictObject({
  k: z.number().int().min(1).max(SEARCH_MAX_DEPTH - 1),
  i: z.uuid(),
  d: z.number().finite().min(0).optional(),
  // Un nom de restaurant : 120 caractères au plus en base ; la borne ici évite un curseur démesuré.
  n: z.string().min(1).max(Math.max(120, SEARCH_NAME_MAX_LENGTH)).optional(),
});

function domainFor(fingerprint: SearchFingerprint): string {
  return `search-cursor:${JSON.stringify([
    fingerprint.latitude,
    fingerprint.longitude,
    fingerprint.approximate,
    fingerprint.q,
    fingerprint.country,
    fingerprint.area,
    fingerprint.neighborhood,
  ])}:`;
}

/** Curseur signé pour la page suivante, ou nul si la profondeur maximale est atteinte. */
export function encodeCursor(
  fingerprint: SearchFingerprint,
  position: CursorPosition,
  key: string,
): string | null {
  if (position.delivered >= SEARCH_MAX_DEPTH) return null;
  const payload = {
    k: position.delivered,
    i: position.id,
    ...(position.distance !== undefined ? { d: position.distance } : {}),
    ...(position.name !== undefined ? { n: position.name } : {}),
  };
  return encodeSigned(domainFor(fingerprint), payload, key);
}

/** Position lue dans un curseur, ou nulle s'il est falsifié, mal formé ou produit par une autre recherche. */
export function decodeCursor(
  fingerprint: SearchFingerprint,
  token: string,
  key: string,
): CursorPosition | null {
  const payload = decodeSigned(domainFor(fingerprint), token, key, payloadSchema);
  if (!payload) return null;
  // Exactement UNE clé de tri : la distance ou le nom.
  if ((payload.d === undefined) === (payload.n === undefined)) return null;
  return {
    delivered: payload.k,
    id: payload.i,
    ...(payload.d !== undefined ? { distance: payload.d } : {}),
    ...(payload.n !== undefined ? { name: payload.n } : {}),
  };
}
