import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { availableLocales, getDirection, isSupportedLocale } from '@/i18n/config';
import fr from '@/messages/fr.json';
import '../globals.css';

// Provisoire : les textes viennent directement de fr.json jusqu'à l'ajout de l'internationalisation.
export const metadata: Metadata = {
  title: fr.home.title,
  description: fr.home.description,
  // Page provisoire : ne pas la faire indexer par les moteurs de recherche.
  robots: { index: false, follow: false },
};

// Seules les langues disponibles sont générées ; toute autre valeur renvoie une erreur 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return availableLocales.map((locale) => ({ locale }));
}

type LocaleLayoutProps = {
  children: ReactNode;
  params: Promise<{ locale: string }>;
};

export default async function LocaleLayout({ children, params }: LocaleLayoutProps) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  return (
    <html lang={locale} dir={getDirection(locale)}>
      <body>{children}</body>
    </html>
  );
}
