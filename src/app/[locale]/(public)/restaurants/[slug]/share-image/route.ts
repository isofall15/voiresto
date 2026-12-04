import { loadPublicRestaurant } from '@/features/public-pages/queries/load-public-restaurant';
import { shareImageResponse } from '@/features/seo/services/share-image-response';
import { isSupportedLocale } from '@/i18n/config';

// Image d'aperçu d'un restaurant : même régime que sa page (produite à la demande, gardée dix minutes, étiquette du restaurant).
// La valeur doit être un littéral.
export const revalidate = 600;

export function generateStaticParams() {
  return [];
}

type Context = { params: Promise<{ locale: string; slug: string }> };

export async function GET(_: Request, { params }: Context): Promise<Response> {
  const { locale, slug } = await params;
  if (!isSupportedLocale(locale)) return new Response(null, { status: 404 });
  return shareImageResponse(await loadPublicRestaurant(slug));
}
