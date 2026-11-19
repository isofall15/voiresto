import 'server-only';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { isSupportedLocale, type Locale } from './config';

/** Paramètres d'une page ou d'un layout de src/app/[locale]. */
export type LocaleParams = { params: Promise<{ locale: string }> };

/**
 * Valide le paramètre [locale] reçu (non fiable) contre la liste blanche : une langue inconnue
 * renvoie une erreur 404. Active aussi le rendu statique pour la langue retenue.
 * À appeler en tête de chaque layout et de chaque page de src/app/[locale].
 */
export async function requireLocale(params: LocaleParams['params']): Promise<Locale> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) notFound();

  setRequestLocale(locale);
  return locale;
}
