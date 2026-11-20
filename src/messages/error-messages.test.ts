import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@/lib/security/errors';
import ar from './ar.json';
import en from './en.json';
import es from './es.json';
import fr from './fr.json';
import pt from './pt.json';
import globalAr from './global-error/ar.json';
import globalEn from './global-error/en.json';
import globalEs from './global-error/es.json';
import globalFr from './global-error/fr.json';
import globalPt from './global-error/pt.json';

const NBSP = ' ';
const catalogues = { fr, en, es, pt, ar };
const globals = { fr: globalFr, en: globalEn, es: globalEs, pt: globalPt, ar: globalAr };

describe('messages d’erreur : codes et page d’erreur dans les cinq langues', () => {
  it.each(Object.entries(catalogues))(
    '%s : un message non vide pour chaque code d’erreur',
    (_locale, messages) => {
      for (const code of ERROR_CODES) {
        const text = (messages.errors.codes as Record<string, string>)[code];
        expect(text, code).toBeTypeOf('string');
        expect(text!.trim().length, code).toBeGreaterThan(0);
      }
      expect(Object.keys(messages.errors.codes).sort()).toEqual([...ERROR_CODES].sort());
    },
  );

  it.each(Object.entries(catalogues))(
    '%s : textes de la page d’erreur et référence avec {errorId}',
    (_locale, messages) => {
      const boundary = messages.errors.boundary;

      for (const key of ['title', 'description', 'retry', 'reference', 'backHome'] as const) {
        expect(boundary[key].trim().length, key).toBeGreaterThan(0);
      }
      expect(boundary.reference).toContain('{errorId}');
    },
  );

  it.each(Object.entries(globals))(
    '%s : la page d’erreur globale a les mêmes textes que la page d’erreur de langue',
    (locale, texts) => {
      const boundary = catalogues[locale as keyof typeof catalogues].errors.boundary;

      expect(Object.keys(texts).sort()).toEqual(['description', 'reference', 'retry', 'title']);
      for (const key of Object.keys(texts) as Array<keyof typeof texts>)
        expect(texts[key]).toBe(boundary[key]);
    },
  );

  it('aucun message d’erreur ne contient de détail technique', () => {
    const technical =
      /stack|exception|sql|postgres|supabase|token|jwt|undefined|\bnull\b|0x[0-9a-f]+/i;
    for (const messages of Object.values(catalogues)) {
      for (const text of [
        ...Object.values(messages.errors.codes),
        ...Object.values(messages.errors.boundary),
      ]) {
        expect(text).not.toMatch(technical);
      }
    }
  });

  it('français : espace insécable avant « : » dans la référence de l’erreur', () => {
    expect(fr.errors.boundary.reference).toContain(`${NBSP}:`);
    expect(globalFr.reference).toContain(`${NBSP}:`);
  });
});
