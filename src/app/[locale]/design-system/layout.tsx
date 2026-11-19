import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// Page de démonstration : jamais indexée.
export const metadata: Metadata = { robots: { index: false, follow: false } };

type DesignSystemLayoutProps = LocaleParams & { children: ReactNode };

// La page de démonstration du design system n'existe qu'en développement : en production, toute
// adresse sous /[locale]/design-system renvoie une erreur 404 (la page porte la même garde).
export default async function DesignSystemLayout({ children, params }: DesignSystemLayoutProps) {
  if (process.env.NODE_ENV === 'production') notFound();
  await requireLocale(params);

  return (
    <>
      <Header />
      {children}
      <Footer />
    </>
  );
}
