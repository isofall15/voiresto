import 'server-only';
import { z } from 'zod';
import { locales } from '@/i18n/config';
import { readApproximateLocation } from '@/lib/security/client-geo';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeRoute } from '@/lib/security/safe-route';
import { pickAd } from '../queries/pick-ad';
import { AD_PLACEMENTS } from '../services/placements';

/**
 * GET /api/ads?placement=<emplacement>&locale=<langue> : au plus UNE publicité, `{ ad: { advertiser, imageUrl, href } }` ou
 * `{ ad: null }`. Aucun cookie, aucun script tiers, aucune mesure d'audience. La réponse dépend du pays du visiteur : elle
 * ne se met en cache que dans SON navigateur (5 minutes). Une panne ne donne simplement aucune publicité.
 */
export const adsRoute = safeRoute({
  name: 'ads',
  method: 'GET',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.publicRead,
  schema: z.strictObject({ placement: z.enum(AD_PLACEMENTS), locale: z.enum(locales) }),
  handler: async ({ input, request }) => {
    const country = readApproximateLocation(request.headers)?.country ?? null;
    const ad = await pickAd({ ...input, country });
    return Response.json({ ad }, { headers: { 'Cache-Control': 'private, max-age=300' } });
  },
});
