import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { BRAND_NAME } from '@/components/brand/brand';
import colors from '@/components/brand/brand-colors.json';
import { AppNotices } from '@/features/offline/components/AppNotices';
import { OfflineBanner } from '@/features/offline/components/OfflineBanner';
import { manifestPath } from '@/features/offline/services/manifest';
import { defaultLocale, getDirection, isSupportedLocale, locales } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { clientEnv } from '@/lib/env/client';
import { getEnabledLocales } from '@/lib/platform/public-settings';
import '../globals.css';

// Couleur de la barre du navigateur et de l’application installée (charte).
export const viewport: Viewport = { themeColor: colors.themeColor };

// Seules les langues de la liste blanche sont générées au build. Le gabarit ne déclare PLUS `dynamicParams = false` (prompt 17) : pour
// Next.js, un seul segment qui ferme ses paramètres ferme TOUTE la route, donc les pages de restaurants (/restaurants/[slug]), qui
// doivent se produire à la première visite (ISR à la demande), auraient répondu 404 à tout identifiant jamais généré. La langue
// reste validée par `requireLocale` (liste blanche) dans CHAQUE gabarit et CHAQUE page : toute autre valeur renvoie une erreur 404
// avant toute lecture de donnée (test : tests/e2e/i18n.spec.ts et tests/e2e/public-pages.spec.ts).
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};

  const t = await getTranslations({ locale, namespace: 'seo' });
  // Valeurs de repli. Chaque page publique écrit les siennes (features/seo) ; les espaces privés et d'authentification sont
  // déclarés « noindex » par leurs gabarits.
  return {
    metadataBase: new URL(clientEnv.NEXT_PUBLIC_SITE_URL),
    title: t('defaultTitle'),
    description: t('defaultDescription'),
    // Application installable (prompt 25) : un manifeste par langue.
    manifest: manifestPath(locale),
    appleWebApp: { capable: true, title: BRAND_NAME, statusBarStyle: 'default' },
  };
}

type LocaleLayoutProps = LocaleParams & { children: ReactNode };

// Layout racine : renseigne la langue et le sens d'écriture (rtl pour l'arabe, ltr sinon).
export default async function LocaleLayout({ children, params }: LocaleLayoutProps) {
  const locale = await requireLocale(params);
  // Une langue désactivée par l'administration renvoie à l'accueil en français (jamais désactivé : aucune boucle).
  if (!(await getEnabledLocales()).includes(locale)) redirect(`/${defaultLocale}`);
  // Seul ce petit extrait part au navigateur : les textes de la page d'erreur (src/app/[locale]/error.tsx), un composant
  // client qui doit pouvoir s'afficher même quand le reste de la page a échoué.
  const { errors, pwa } = await getMessages();

  return (
    <html lang={locale} dir={getDirection(locale)}>
      <body className="flex min-h-screen flex-col">
        {/* Aucun message n'est envoyé au navigateur par défaut : on n'y transmet que ce dont
            un composant client a besoin, pour garder les pages légères. */}
        <NextIntlClientProvider
          locale={locale}
          messages={{
            errors: { boundary: errors.boundary },
            pwa: { banner: pwa.banner, update: pwa.update, install: pwa.install, saved: pwa.saved, recent: pwa.recent },
          }}
        >
          <OfflineBanner />
          {children}
          <AppNotices />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
