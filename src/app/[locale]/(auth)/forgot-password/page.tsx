import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ForgotPasswordScreen } from '@/features/auth/components/ForgotPasswordScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'auth.forgot' });
  return { title: t('title') };
}

// Seules les langues de la liste blanche existent pour cette page statique : toute autre valeur répond 404 sans rien générer. (Le
// gabarit de langue ne ferme plus ses paramètres depuis la phase 17 : un segment fermé ferme toute la route, y compris les fiches de
// restaurants qui doivent se produire à la demande.)
export const dynamicParams = false;

// Page « mot de passe oublié » : STATIQUE (aucun cookie lu, aucun paramètre lu côté serveur), donc mise en cache. Sa politique de
// sécurité des contenus est propre à cette page (elle autorise le défi Cloudflare Turnstile : src/lib/security/headers.ts). Le
// défi n'est jamais décidé ici : le serveur l'exige au moment de l'envoi, après des demandes répétées.
export default async function ForgotPasswordPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <ForgotPasswordScreen locale={locale} />;
}
