import 'server-only';
import { z } from 'zod';
import { locales } from '@/i18n/config';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeRoute } from '@/lib/security/safe-route';
import { uuidSchema } from '@/lib/validation/identifiers';
import { listGeoChildren, listGeoCountries, listGeoLevels } from '../queries/geography-reads';

/**
 * Routes API PUBLIQUES en lecture de la géographie (listes déroulantes dépendantes). Enveloppe `safeRoute` : limitation de
 * débit par adresse IP, paramètres d'URL validés par un schéma strict, réponses d'erreur génériques. Elles ne donnent accès à
 * aucune donnée personnelle : seulement identifiants, noms et niveaux, comme la table elle-même pour un visiteur.
 *
 * Mise en cache : ces données changent rarement, la réponse est donc cachable par le navigateur (5 minutes) ET par le réseau
 * de diffusion (une heure, puis servie périmée pendant un jour le temps d'une relecture). Un import invalide le cache de
 * données du serveur (étiquette « geography ») ; le réseau de diffusion se rafraîchit à l'expiration.
 */
const CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

function cached(body: unknown): Response {
  return Response.json(body, { headers: { 'Cache-Control': CACHE_CONTROL } });
}

const localeSchema = z.enum(locales);

/**
 * GET /api/geography/countries?locale=<langue> : pays ouverts, triés par nom dans la langue demandée. Réponse minimale :
 * `{ countries: [{ id, iso2, name }] }`. Sert aux pages PUBLIQUES qui restent statiques (la recherche, prompt 16) : elles ne lisent pas
 * la base à la construction, le navigateur charge la liste par cette route (mise en cache par le réseau de diffusion).
 */
export const countriesRoute = safeRoute({
  name: 'geography.countries',
  method: 'GET',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.geographyRead,
  schema: z.strictObject({ locale: localeSchema }),
  handler: async ({ input }) => cached({ countries: await listGeoCountries(input.locale) }),
});

/** GET /api/geography/levels?country=<uuid>&locale=<langue> : niveaux administratifs d'un pays, dans l'ordre. */
export const levelsRoute = safeRoute({
  name: 'geography.levels',
  method: 'GET',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.geographyRead,
  schema: z.strictObject({ country: uuidSchema, locale: localeSchema }),
  handler: async ({ input }) =>
    cached({ levels: await listGeoLevels(input.country, input.locale) }),
});

/**
 * GET /api/geography/children?country=<uuid>&locale=<langue>[&parent=<uuid>] : enfants d'une unité, ou unités du premier niveau
 * sans `parent`. Réponse minimale : `{ options: [{ id, name, levelId }] }`, triée par nom dans la langue demandée.
 */
export const childrenRoute = safeRoute({
  name: 'geography.children',
  method: 'GET',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.geographyRead,
  schema: z.strictObject({
    country: uuidSchema,
    locale: localeSchema,
    parent: uuidSchema.optional(),
  }),
  handler: async ({ input }) =>
    cached({ options: await listGeoChildren(input.country, input.parent ?? null, input.locale) }),
});
