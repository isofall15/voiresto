import type { MetadataRoute } from 'next';
import { robotsFile } from '@/features/seo/services/site-files';

// « /robots.txt » : il cite les fichiers du plan de site, dont le nombre dépend du nombre de restaurants. La valeur doit être un
// littéral.
export const revalidate = 3600;

export default function robots(): Promise<MetadataRoute.Robots> {
  return robotsFile();
}
