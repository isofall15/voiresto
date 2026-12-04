import 'server-only';
import { z } from 'zod';
import { createPublicClient } from '@/lib/supabase/public';
import { SITEMAP_RESTAURANTS_PER_FILE, type SitemapRestaurant } from '../services/sitemap';

/**
 * Restaurants du plan de site (prompt 24) : fonction « public_sitemap_restaurants », avec le client PUBLIC (rôle anonyme, aucun
 * cookie). La base ne rend que les restaurants ÉLIGIBLES : un restaurant expiré, suspendu, archivé ou brouillon n'y est pas.
 * Chaque ligne est validée par un schéma strict : une colonne en plus ferait échouer la lecture.
 */

const READ_TIMEOUT_MS = 8000;

const row = z.strictObject({
  slug: z.string().min(1),
  last_modified: z.iso.datetime({ offset: true }),
  total: z.number().int().nonnegative(),
});

export type SitemapPage = { restaurants: SitemapRestaurant[]; total: number };

export async function readSitemapPage(offset: number, limit: number = SITEMAP_RESTAURANTS_PER_FILE): Promise<SitemapPage> {
  const { data, error } = await createPublicClient()
    .rpc('public_sitemap_restaurants', { p_offset: offset, p_limit: limit })
    .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
  if (error) throw new Error(`Lecture du plan de site impossible (code ${error.code})`);
  const rows = z.array(row).parse(data);
  return {
    restaurants: rows.map((entry) => ({ slug: entry.slug, lastModified: entry.last_modified })),
    total: rows[0]?.total ?? 0,
  };
}
