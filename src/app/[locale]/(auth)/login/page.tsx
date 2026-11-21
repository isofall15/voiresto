import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LoginScreen } from '@/features/auth/components/LoginScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'auth.login' });
  return { title: t('title') };
}

// Page de connexion : STATIQUE (aucun cookie lu, aucun paramètre lu côté serveur), donc mise en cache. L'adresse de retour
// (`returnTo`) et le motif (`reason`) sont lus dans le navigateur par le formulaire ; un visiteur déjà connecté est redirigé
// vers son tableau de bord par le proxy.
export default async function LoginPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <LoginScreen locale={locale} />;
}
