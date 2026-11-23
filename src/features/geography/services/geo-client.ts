import type { Locale } from '@/i18n/config';
import {
  HIERARCHY_LEVELS,
  type GeoCountry,
  type GeoLevel,
  type GeoOption,
} from '../types/geography';

/**
 * Accès du NAVIGATEUR aux lectures publiques de la géographie (`/api/geography/...`). L'interface est injectable (`GeoFetcher`) :
 * les tests de composants fournissent la leur. Les réponses sont contrôlées avant usage (jamais « présumées »), chaque
 * lecture a un délai (réseaux lents) et peut être annulée (l'utilisateur change de choix avant la réponse).
 */
export type GeoFetcher = {
  levels(countryId: string, locale: Locale, signal?: AbortSignal): Promise<GeoLevel[]>;
  children(
    countryId: string,
    parentId: string | null,
    locale: Locale,
    signal?: AbortSignal,
  ): Promise<GeoOption[]>;
};

/** Délai d'une lecture : au-delà, la liste est déclarée indisponible et l'utilisateur peut réessayer. */
export const GEO_FETCH_TIMEOUT_MS = 12_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseOptions(body: unknown): GeoOption[] {
  if (!isRecord(body) || !Array.isArray(body.options)) throw new Error('Réponse inattendue');
  return body.options.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.levelId !== 'string'
    ) {
      throw new Error('Réponse inattendue');
    }
    return { id: item.id, name: item.name, levelId: item.levelId };
  });
}

export function parseCountries(body: unknown): GeoCountry[] {
  if (!isRecord(body) || !Array.isArray(body.countries)) throw new Error('Réponse inattendue');
  return body.countries.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.iso2 !== 'string' ||
      typeof item.name !== 'string'
    ) {
      throw new Error('Réponse inattendue');
    }
    return { id: item.id, iso2: item.iso2, name: item.name };
  });
}

export function parseLevels(body: unknown): GeoLevel[] {
  if (!isRecord(body) || !Array.isArray(body.levels)) throw new Error('Réponse inattendue');
  return body.levels.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.depth !== 'number' ||
      typeof item.code !== 'string' ||
      typeof item.label !== 'string' ||
      typeof item.isRequired !== 'boolean'
    ) {
      throw new Error('Réponse inattendue');
    }
    const hierarchy = (HIERARCHY_LEVELS as readonly unknown[]).includes(item.hierarchyLevel)
      ? (item.hierarchyLevel as GeoLevel['hierarchyLevel'])
      : null;
    return {
      id: item.id,
      depth: item.depth,
      code: item.code,
      label: item.label,
      hierarchyLevel: hierarchy,
      isRequired: item.isRequired,
    };
  });
}

async function getJson(url: string, signal: AbortSignal | undefined): Promise<unknown> {
  const timeout = AbortSignal.timeout(GEO_FETCH_TIMEOUT_MS);
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(`Lecture impossible (${response.status})`);
  return response.json();
}

/** Lecteur par défaut : requêtes GET vers les routes publiques (mises en cache par le navigateur et le réseau de diffusion). */
export const httpGeoFetcher: GeoFetcher = {
  async levels(countryId, locale, signal) {
    const query = new URLSearchParams({ country: countryId, locale });
    return parseLevels(await getJson(`/api/geography/levels?${query}`, signal));
  },
  async children(countryId, parentId, locale, signal) {
    const query = new URLSearchParams({ country: countryId, locale });
    if (parentId) query.set('parent', parentId);
    return parseOptions(await getJson(`/api/geography/children?${query}`, signal));
  },
};

/** Pays ouverts, dans la langue de la page (page publique statique : la liste est chargée par le navigateur). */
export async function fetchGeoCountries(locale: Locale, signal?: AbortSignal): Promise<GeoCountry[]> {
  const query = new URLSearchParams({ locale });
  return parseCountries(await getJson(`/api/geography/countries?${query}`, signal));
}
