import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { NotificationsBar } from '@/features/notifications/components/NotificationsBar';
import { OfflineGuard } from '@/features/offline/components/OfflineGuard';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireUserOrRedirect } from '@/lib/security/page-guard';

type DashboardLayoutProps = LocaleParams & { children: ReactNode };

// Espace privé du restaurateur : jamais indexé par les moteurs de recherche (prompt 24).
export const metadata: Metadata = { robots: { index: false, follow: false } };

// Gabarit de l'espace restaurateur : en-tête, page, pied de page. Il appelle la garde d'authentification (`requireUser`, qui
// refuse aussi une session expirée) : sans session valable, redirection vers la connexion avec l'adresse de retour. Un gabarit
// n'est PAS rendu à chaque navigation à l'intérieur de l'espace : chaque page appelle donc aussi sa propre garde (le proxy ne
// fait que compléter, il ne remplace jamais la garde de la page).
//
// Les composants clients de l'espace (déconnexion, profil, géographie) ne reçoivent que leurs textes : « dashboard », « profile »,
// « geography » (listes en cascade et position GPS, phase 13), « manageRestaurants » et « restaurantPhotos » (assistant, archivage
// et photos des restaurants, phase 14), « menus » (gestion des menus, phase 15), « subscriptions » (paiement des abonnements, phase 18), les textes de la déconnexion, du changement de mot de passe et les messages d'erreur des
// formulaires. La cloche des notifications (phase 19) ne reçoit que ses propres textes (« notifications.bell », les boutons « marquer
// comme lu » et le message d'erreur) : les textes des messages et des e-mails restent côté serveur.
export default async function DashboardLayout({ children, params }: DashboardLayoutProps) {
  const locale = await requireLocale(params);
  const session = await requireUserOrRedirect(locale);
  const {
    dashboard,
    profile,
    auth,
    geography,
    manageRestaurants,
    restaurantPhotos,
    menus,
    subscriptions,
    notifications,
    pwa,
  } = await getMessages();

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{
        dashboard,
        profile,
        geography,
        manageRestaurants,
        restaurantPhotos,
        menus,
        subscriptions,
        notifications: {
          bell: notifications.bell,
          markRead: notifications.markRead,
          markAllRead: notifications.markAllRead,
          error: notifications.error,
        },
        auth: { signOut: auth.signOut, errors: auth.errors, changePassword: auth.changePassword },
        pwa: { guard: pwa.guard },
      }}
    >
      <Header />
      <OfflineGuard>
        <NotificationsBar supabase={session.supabase} userId={session.userId} />
        {children}
      </OfflineGuard>
      <Footer />
    </NextIntlClientProvider>
  );
}
