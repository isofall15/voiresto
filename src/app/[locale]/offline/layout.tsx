import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// La page hors connexion n'est pas une page de contenu : hors du groupe public, jamais indexée (prompts 24 et 25).
export const metadata: Metadata = { robots: { index: false, follow: false } };

type OfflineLayoutProps = LocaleParams & { children: ReactNode };

export default async function OfflineLayout({ children, params }: OfflineLayoutProps) {
  await requireLocale(params);

  return (
    <>
      <Header />
      {children}
      <Footer />
    </>
  );
}
