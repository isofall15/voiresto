import { localizedName } from '@/features/geography/services/localize';
import type { Locale } from '@/i18n/config';
import type { PublicRestaurantSnapshot } from '../types/public-pages';

/**
 * Localisation d'un restaurant en TEXTE (la page n'affiche aucune carte interactive) : du plus fin au plus large, dans la langue
 * de la page — quartier, village ou ville, commune, arrondissement, département, région, pays. Une partie absente, vide ou déjà
 * citée (le nom d'un département identique à celui de sa région) n'est écrite qu'une fois. Module PUR.
 */

const SEPARATORS: Partial<Record<Locale, string>> = { ar: '، ' };

/** Liste des parties de la localisation, de la plus fine à la plus large, sans doublon ni valeur vide. */
export function locationParts(snapshot: PublicRestaurantSnapshot, locale: Locale): string[] {
  const { place } = snapshot;
  const named = (value: { name: string; translations: Record<string, unknown> } | null) =>
    value ? localizedName(value.name, value.translations, locale) : null;

  const candidates = [
    snapshot.neighborhood,
    named(place.locality) ?? snapshot.manualLocality,
    named(place.commune),
    named(place.arrondissement),
    named(place.department),
    named(place.region),
    named(place.country),
  ];

  const seen = new Set<string>();
  const parts: string[] = [];
  for (const candidate of candidates) {
    const text = candidate?.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const key = text.toLocaleLowerCase(locale);
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(text);
  }
  return parts;
}

/** Localisation sur une ligne (« Plateau, Dakar, Sénégal »), avec la virgule de la langue. */
export function locationText(snapshot: PublicRestaurantSnapshot, locale: Locale): string {
  return locationParts(snapshot, locale).join(SEPARATORS[locale] ?? ', ');
}
