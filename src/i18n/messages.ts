import type fr from '../messages/fr.json';
import { defaultLocale, type Locale } from './config';

/** Forme des messages : celle du français, langue de référence. */
export type Messages = typeof fr;

type Loader = () => Promise<{ default: unknown }>;

// Un chargeur explicite par langue : le bundleur ne charge que le fichier demandé.
const loaders: Record<Locale, Loader> = {
  fr: () => import('../messages/fr.json'),
  en: () => import('../messages/en.json'),
  es: () => import('../messages/es.json'),
  pt: () => import('../messages/pt.json'),
  ar: () => import('../messages/ar.json'),
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Superpose les messages d'une langue (possiblement incomplets) à ceux de la langue de référence.
 * Toute clé absente ou vide dans `override` garde la valeur de `base`. Les cinq langues sont
 * complètes et contrôlées (scripts/check-translations.mjs) : ce repli sur le français reste un
 * filet de sécurité.
 */
export function mergeWithFallback<T>(base: T, override: unknown): T {
  // Un texte n'est remplacé que par un autre texte non vide.
  if (typeof base === 'string') {
    return typeof override === 'string' && override.trim() !== '' ? (override as T) : base;
  }
  // Une forme différente de celle du français (par exemple un texte à la place d'un sous-objet)
  // est ignorée : le français est conservé.
  if (!isPlainObject(base) || !isPlainObject(override)) return base;

  const result: Record<string, unknown> = {};
  for (const [key, baseValue] of Object.entries(base)) {
    result[key] = key in override ? mergeWithFallback(baseValue, override[key]) : baseValue;
  }
  return result as T;
}

/** Charge les messages d'une langue, complétés par le français pour toute clé manquante. */
export async function loadMessages(locale: Locale): Promise<Messages> {
  const reference = (await loaders[defaultLocale]()).default as Messages;
  if (locale === defaultLocale) return reference;
  return mergeWithFallback(reference, (await loaders[locale]()).default);
}
