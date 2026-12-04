import 'server-only';
import type { MetadataRoute } from 'next';
import { unstable_cache } from 'next/cache';
import { logger } from '@/lib/security/logger';
import { getEnabledLocales } from '@/lib/platform/public-settings';
import { readSitemapPage, type SitemapPage } from '../queries/load-sitemap';
import { publicOrigin } from './page-seo';
import { robotsRules } from './robots';
import { SITEMAP_RESTAURANTS_PER_FILE, sitemapEntries, sitemapFileCount } from './sitemap';

/**
 * Contenu du plan de site et du fichier des robots (prompt 24). Les deux sont régénérés au plus tôt toutes les heures : un
 * restaurant devenu inéligible quitte le plan de site dans ce délai (sa page, elle, répond déjà « introuvable »).
 *
 * Pendant une CONSTRUCTION sans base joignable (intégration continue), le plan de site ne contient que les pages fixes. En
 * service, un échec de lecture est propagé : la version précédente reste servie.
 */

export const SITE_FILES_REVALIDATE_SECONDS = 3600;

function isBuilding(): boolean {
  return process.env.NEXT_PHASE === 'phase-production-build';
}

const cachedPage = unstable_cache(readSitemapPage, ['sitemap-page'], { revalidate: SITE_FILES_REVALIDATE_SECONDS });

async function page(offset: number, limit: number): Promise<SitemapPage> {
  try {
    return await cachedPage(offset, limit);
  } catch (error) {
    if (!isBuilding()) throw error;
    logger.warn('seo.sitemap_unavailable_at_build', { reason: error instanceof Error ? error.name : 'unknown' });
    return { restaurants: [], total: 0 };
  }
}

/** Identifiants des fichiers du plan de site : 0, 1, 2… */
export async function sitemapIds(): Promise<number[]> {
  const { total } = await page(0, 1);
  return Array.from({ length: sitemapFileCount(total) }, (_, id) => id);
}

export async function sitemapFile(id: number): Promise<MetadataRoute.Sitemap> {
  const { restaurants } = await page(id * SITEMAP_RESTAURANTS_PER_FILE, SITEMAP_RESTAURANTS_PER_FILE);
  return sitemapEntries({
    origin: publicOrigin(),
    locales: await getEnabledLocales(),
    restaurants,
    includeStaticPages: id === 0,
  });
}

export async function robotsFile(): Promise<MetadataRoute.Robots> {
  return robotsRules(publicOrigin(), await sitemapIds());
}
