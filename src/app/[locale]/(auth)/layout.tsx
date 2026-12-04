import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { OfflineGuard } from '@/features/offline/components/OfflineGuard';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type AuthLayoutProps = LocaleParams & { children: ReactNode };

// Pages d'authentification : jamais indexées par les moteurs de recherche (prompt 24).
export const metadata: Metadata = { robots: { index: false, follow: false } };

// Gabarit des pages d'authentification : en-tête, page, pied de page. Les formulaires sont des composants clients : ils
// reçoivent leurs textes (« auth ») et les erreurs (« errors »), et seulement eux, pour garder les pages légères.
export default async function AuthLayout({ children, params }: AuthLayoutProps) {
  const locale = await requireLocale(params);
  const { auth, errors, pwa } = await getMessages();

  return (
    <NextIntlClientProvider locale={locale} messages={{ auth, errors, pwa: { guard: pwa.guard } }}>
      <Header />
      <OfflineGuard>{children}</OfflineGuard>
      <Footer />
    </NextIntlClientProvider>
  );
}
