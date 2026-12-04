import { getTranslations } from 'next-intl/server';
import { buildManifest } from '@/features/offline/services/manifest';
import { isSupportedLocale, locales } from '@/i18n/config';

// Un manifeste par langue, produit à la construction (prompt 25).
export const dynamic = 'force-static';

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }): Promise<Response> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return new Response(null, { status: 404 });
  const t = await getTranslations({ locale, namespace: 'seo' });
  return new Response(JSON.stringify(buildManifest(locale, t('defaultDescription'))), {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' },
  });
}
