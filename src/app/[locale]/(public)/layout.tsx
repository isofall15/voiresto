import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type PublicLayoutProps = LocaleParams & { children: ReactNode };

// Gabarit des pages publiques : en-tête, page, pied de page. Aucune lecture de cookies ni
// d'en-têtes, pour que les pages restent statiques et mises en cache.
export default async function PublicLayout({ children, params }: PublicLayoutProps) {
  await requireLocale(params);

  return (
    <>
      <Header />
      {children}
      <Footer />
    </>
  );
}
