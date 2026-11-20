import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type DashboardLayoutProps = LocaleParams & { children: ReactNode };

// Gabarit de l'espace restaurateur : en-tête, page, pied de page. Chaque page appelle elle-même la garde d'authentification
// (le proxy ne fait que compléter, il ne remplace jamais la garde de la page).
export default async function DashboardLayout({ children, params }: DashboardLayoutProps) {
  await requireLocale(params);

  return (
    <>
      <Header />
      {children}
      <Footer />
    </>
  );
}
