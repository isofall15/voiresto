import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { getDirection, isSupportedLocale, locales } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import '../globals.css';

// Seules les langues de la liste blanche sont générées ; toute autre valeur renvoie une erreur 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};

  const t = await getTranslations({ locale, namespace: 'seo' });
  return {
    title: t('defaultTitle'),
    description: t('defaultDescription'),
    // Pages provisoires : ne pas les faire indexer par les moteurs de recherche.
    robots: { index: false, follow: false },
  };
}

type LocaleLayoutProps = LocaleParams & { children: ReactNode };

// Layout racine : renseigne la langue et le sens d'écriture (rtl pour l'arabe, ltr sinon).
export default async function LocaleLayout({ children, params }: LocaleLayoutProps) {
  const locale = await requireLocale(params);
  // Seul ce petit extrait part au navigateur : les textes de la page d'erreur (src/app/[locale]/error.tsx), un composant
  // client qui doit pouvoir s'afficher même quand le reste de la page a échoué.
  const { errors } = await getMessages();

  return (
    <html lang={locale} dir={getDirection(locale)}>
      <body className="flex min-h-screen flex-col">
        {/* Aucun message n'est envoyé au navigateur par défaut : on n'y transmet que ce dont
            un composant client a besoin, pour garder les pages légères. */}
        <NextIntlClientProvider
          locale={locale}
          messages={{ errors: { boundary: errors.boundary } }}
        >
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
