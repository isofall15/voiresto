import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { OfflineGuard } from '@/features/offline/components/OfflineGuard';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireUserOrRedirect } from '@/lib/security/page-guard';

type AdminLayoutProps = LocaleParams & { children: ReactNode };

// Espace privé d'administration : jamais indexé par les moteurs de recherche (prompt 24).
export const metadata: Metadata = { robots: { index: false, follow: false } };

// Gabarit commun à tout l'espace d'administration, y compris la page de double authentification : une session valable est
// exigée ici ; le compte d'administration, le second facteur et la permission le sont par le gabarit de la console et par
// CHAQUE page (le proxy ne fait que compléter). Les composants clients ne reçoivent que leurs textes.
export default async function AdminLayout({ children, params }: AdminLayoutProps) {
  const locale = await requireLocale(params);
  await requireUserOrRedirect(locale);
  const { admin, auth, errors, geography, subscriptions, pwa } = await getMessages();

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{
        admin,
        errors: { codes: errors.codes },
        auth: { signOut: auth.signOut, errors: auth.errors },
        // Listes en cascade : filtre des restaurants et rattachement d'une localité.
        geography: { select: geography.select },
        // Noms des moyens de paiement (page « Tarifs »).
        subscriptions: { methods: subscriptions.methods },
        pwa: { guard: pwa.guard },
      }}
    >
      <Header />
      <OfflineGuard>{children}</OfflineGuard>
      <Footer />
    </NextIntlClientProvider>
  );
}
