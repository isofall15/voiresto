import 'server-only';
import { z } from 'zod';
import type { Locale } from '@/i18n/config';
import { createPublicClient } from '@/lib/supabase/public';
import { AD_BUCKET, type AdPlacement, type PublicAd } from '../services/placements';
import { parseTargetUrl } from '../services/target-url';

/**
 * Une publicité à montrer, lue avec le rôle « anon » : la base ne rend que les publicités actives dont la période est en
 * cours, et l'image n'est lisible que pour elles. Le ciblage facultatif (pays du visiteur, langue de la page) est appliqué
 * ici, puis une publicité est tirée au sort : une seule à la fois.
 */
const CANDIDATES_MAX = 50;
const SIGNED_URL_SECONDS = 60 * 60;
const READ_TIMEOUT_MS = 4000;

const row = z.object({
  advertiser_name: z.string(),
  image_path: z.string().nullable(),
  target_url: z.string(),
  locale: z.string().nullable(),
  countries: z.object({ iso2: z.string() }).nullable(),
});

export type AdRequest = { placement: AdPlacement; locale: Locale; country: string | null };

export async function pickAd(
  { placement, locale, country }: AdRequest,
  random: () => number = Math.random,
): Promise<PublicAd | null> {
  const client = createPublicClient();
  const { data, error } = await client
    .from('advertisements')
    .select('advertiser_name, image_path, target_url, locale, countries(iso2)')
    .eq('placement_code', placement)
    .limit(CANDIDATES_MAX)
    .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
  if (error) throw new Error(`Lecture des publicités impossible (code ${error.code})`);

  const matching = z
    .array(row)
    .parse(data)
    .flatMap((ad) => {
      const href = parseTargetUrl(ad.target_url);
      const shown =
        ad.image_path !== null &&
        href !== null &&
        (ad.locale === null || ad.locale === locale) &&
        (ad.countries === null || ad.countries.iso2 === country);
      return shown ? [{ advertiser: ad.advertiser_name, path: ad.image_path as string, href: href as string }] : [];
    });

  const chosen = matching[Math.floor(random() * matching.length)];
  if (!chosen) return null;

  const signed = await client.storage.from(AD_BUCKET).createSignedUrl(chosen.path, SIGNED_URL_SECONDS);
  if (signed.error || !signed.data) return null;
  return { advertiser: chosen.advertiser, imageUrl: signed.data.signedUrl, href: chosen.href };
}
