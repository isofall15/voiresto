import type { MetadataRoute } from 'next';
import { sitemapFile, sitemapIds } from '@/features/seo/services/site-files';

// Plan de site « /sitemap/0.xml », « /sitemap/1.xml »… régénéré au plus tôt toutes les heures. La valeur doit être un littéral.
export const revalidate = 3600;

export async function generateSitemaps() {
  return (await sitemapIds()).map((id) => ({ id }));
}

export default async function sitemap({ id }: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  return sitemapFile(Number(await id));
}
