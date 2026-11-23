import { z } from 'zod';

/**
 * Textes bruts du restaurateur (nom, description, quartier...) : une seule définition pour les fonctionnalités qui les reçoivent.
 * Jamais de HTML : « < » et « > » sont refusés, comme les caractères de contrôle (mêmes règles que les contraintes de la base).
 * Les textes sont normalisés (forme Unicode NFC, espaces superflus retirés) avant d'être contrôlés.
 */

/** Texte sur une ligne : ni `<`, `>` ni caractère de contrôle. */
export const SINGLE_LINE_FORBIDDEN = /[<>\u0000-\u001f\u007f]/;
/** Texte sur plusieurs lignes : mêmes interdits, sauf le saut de ligne, le retour chariot et la tabulation. */
export const MULTI_LINE_FORBIDDEN = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export function normalizeSingleLine(value: string): string {
  return value.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function normalizeMultiLine(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Texte obligatoire sur une ligne, de 1 à `max` caractères. */
export function singleLineText(max: number) {
  return z
    .string()
    .transform(normalizeSingleLine)
    .pipe(
      z
        .string()
        .min(1)
        .max(max)
        .refine((value) => !SINGLE_LINE_FORBIDDEN.test(value), { error: 'invalid_characters' }),
    );
}

/** Texte facultatif sur plusieurs lignes : vide ou absent = `null` ; sinon `max` caractères au plus. */
export function optionalMultiLineText(max: number) {
  return z
    .preprocess(
      (value) => (typeof value === 'string' && normalizeMultiLine(value) === '' ? null : value),
      z
        .string()
        .transform(normalizeMultiLine)
        .pipe(
          z
            .string()
            .max(max)
            .refine((value) => !MULTI_LINE_FORBIDDEN.test(value), { error: 'invalid_characters' }),
        )
        .nullish(),
    )
    .transform((value) => value ?? null);
}
