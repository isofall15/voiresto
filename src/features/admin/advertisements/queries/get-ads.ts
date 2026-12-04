import 'server-only';
import { z } from 'zod';
import { AD_BUCKET, AD_PLACEMENTS, type AdPlacement } from '@/features/advertisements/services/placements';
import type { Locale } from '@/i18n/config';
import { locales } from '@/i18n/config';
import type { DbClient } from '@/lib/security/identity';
import { ADS_PAGE_SIZE } from '../schemas/advertisement';
import { AD_STATUSES, type AdStatus } from '../services/ad-rules';

/** Publicités vues par l'administration (« ads:manage » : la RLS les lui montre toutes, quel que soit leur statut). */
export type AdminAd = {
  id: string;
  advertiserName: string;
  title: string;
  targetUrl: string;
  placement: AdPlacement;
  countryId: string | null;
  locale: Locale | null;
  startsAt: string;
  endsAt: string;
  status: AdStatus;
  imagePath: string | null;
};

const COLUMNS =
  'id, advertiser_name, title, target_url, placement_code, country_id, locale, starts_at, ends_at, status, image_path';
const OUT_OF_RANGE = 'PGRST103';
const PREVIEW_SECONDS = 60 * 60;

const row = z.object({
  id: z.string(),
  advertiser_name: z.string(),
  title: z.string(),
  target_url: z.string(),
  placement_code: z.enum(AD_PLACEMENTS).catch('home_bottom'),
  country_id: z.string().nullable(),
  locale: z.enum(locales).nullable(),
  starts_at: z.string(),
  ends_at: z.string(),
  status: z.enum(AD_STATUSES),
  image_path: z.string().nullable(),
});

function toAd(value: z.infer<typeof row>): AdminAd {
  return {
    id: value.id,
    advertiserName: value.advertiser_name,
    title: value.title,
    targetUrl: value.target_url,
    placement: value.placement_code,
    countryId: value.country_id,
    locale: value.locale,
    startsAt: value.starts_at,
    endsAt: value.ends_at,
    status: value.status,
    imagePath: value.image_path,
  };
}

/** « readAt » : heure de la lecture, pour dire si une publicité est à venir ou terminée. */
export type AdminAdPage = { ads: AdminAd[]; total: number; page: number; pageCount: number; readAt: number };

export async function listAds(supabase: DbClient, page: number): Promise<AdminAdPage> {
  const start = (page - 1) * ADS_PAGE_SIZE;
  const { data, error, count } = await supabase
    .from('advertisements')
    .select(COLUMNS, { count: 'exact' })
    .order('starts_at', { ascending: false })
    .order('id', { ascending: true })
    .range(start, start + ADS_PAGE_SIZE - 1);
  if (error) {
    if (error.code === OUT_OF_RANGE && page > 1) return listAds(supabase, 1);
    throw new Error(`Liste des publicités impossible (code ${error.code})`);
  }
  const total = count ?? 0;
  return {
    ads: z.array(row).parse(data).map(toAd),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / ADS_PAGE_SIZE)),
    readAt: Date.now(),
  };
}

/** Une publicité et l'adresse signée de son image, pour l'aperçu. */
export async function getAd(
  supabase: DbClient,
  adId: string,
): Promise<{ ad: AdminAd; imageUrl: string | null } | null> {
  const { data, error } = await supabase.from('advertisements').select(COLUMNS).eq('id', adId).maybeSingle();
  if (error) throw new Error(`Lecture de la publicité impossible (code ${error.code})`);
  if (!data) return null;

  const ad = toAd(row.parse(data));
  if (!ad.imagePath) return { ad, imageUrl: null };
  const signed = await supabase.storage.from(AD_BUCKET).createSignedUrl(ad.imagePath, PREVIEW_SECONDS);
  return { ad, imageUrl: signed.data?.signedUrl ?? null };
}
