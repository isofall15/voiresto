import { APPROXIMATE_COORDINATE_DECIMALS, roundPosition } from '@/lib/utils/coordinates';
import { trustsPlatformHeaders } from './client-ip';

/**
 * Localisation APPROXIMATIVE du visiteur, lue UNIQUEMENT dans les en-têtes géographiques que Vercel ajoute aux requêtes :
 * `x-vercel-ip-latitude`, `x-vercel-ip-longitude`, `x-vercel-ip-city` (nom de la ville ; les caractères non ASCII sont encodés
 * selon la RFC 3986) et `x-vercel-ip-country` (code ISO 3166-1 alpha-2). Référence : documentation Vercel, « Request headers ».
 *
 * Précautions :
 *  - hors de Vercel (et du serveur de test local), ces en-têtes sont librement falsifiables : ils ne sont alors JAMAIS lus
 *    (même règle que l'adresse IP, voir client-ip.ts) ;
 *  - les coordonnées sont arrondies à deux décimales (environ 1,1 km) : c'est la précision d'une adresse IP, pas celle d'une
 *    position GPS, et elle ne sert qu'à CLASSER des restaurants, jamais à afficher une distance ;
 *  - toute valeur absente, mal formée ou hors bornes donne « aucune localisation » (jamais une valeur approximative inventée) ;
 *  - le nom de la ville est nettoyé (aucun caractère de contrôle, ni « < » ni « > ») et borné : il est affiché au visiteur, qui
 *    est l'auteur de la requête.
 */

export type ApproximateLocation = {
  latitude: number;
  longitude: number;
  city: string | null;
  country: string | null;
};

const DECIMAL = /^-?\d{1,3}(?:\.\d+)?$/;
const MAX_CITY_LENGTH = 80;

function readNumber(value: string | null, limit: number): number | null {
  if (value === null || !DECIMAL.test(value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

/** Nom de ville lisible : décodé (RFC 3986), sans caractère de contrôle ni chevron, borné ; nul s'il ne reste rien. */
function readCity(value: string | null): string | null {
  if (value === null) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  const clean = decoded
    .normalize('NFC')
    .replace(/[<>\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CITY_LENGTH);
  return clean === '' ? null : clean;
}

export function readApproximateLocation(
  headers: Pick<Headers, 'get'>,
  env: Record<string, string | undefined> = process.env,
): ApproximateLocation | null {
  if (!trustsPlatformHeaders(env)) return null;

  const latitude = readNumber(headers.get('x-vercel-ip-latitude'), 90);
  const longitude = readNumber(headers.get('x-vercel-ip-longitude'), 180);
  if (latitude === null || longitude === null) return null;
  // (0, 0) : valeur de repli d'une base de géolocalisation qui ne sait pas, en plein océan.
  if (latitude === 0 && longitude === 0) return null;

  const rounded = roundPosition({ latitude, longitude }, APPROXIMATE_COORDINATE_DECIMALS);
  const country = headers.get('x-vercel-ip-country')?.trim().toUpperCase() ?? null;

  return {
    ...rounded,
    city: readCity(headers.get('x-vercel-ip-city')),
    country: country !== null && /^[A-Z]{2}$/.test(country) ? country : null,
  };
}
