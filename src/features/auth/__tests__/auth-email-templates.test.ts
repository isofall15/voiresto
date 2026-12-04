import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n/config';

// E-mails d'authentification dans les cinq langues (prompt 23) : les modèles et les objets choisissent la langue d'après la
// métadonnée « locale » du compte, avec le français en repli. Le rendu réel par le service d'authentification a été vérifié
// en local (Mailpit) ; ce test garde la structure des fichiers.

const read = (...path: string[]) => readFileSync(join(process.cwd(), 'supabase', ...path), 'utf8');
const OTHERS = locales.filter((locale) => locale !== 'fr');
const ACTION = /\{\{\s*(.*?)\s*\}\}/g;

/** Branches du modèle : une par langue, la dernière (« else ») étant le français. */
function branches(source: string): Record<string, string> {
  const parts = source.split(/\{\{ (?:if|else if) eq \(printf "%v" \.Data\.locale\) "(\w+)" \}\}|\{\{ else \}\}/);
  const found: Record<string, string> = {};
  for (let index = 1; index < parts.length; index += 2) {
    found[parts[index] ?? 'fr'] = (parts[index + 1] ?? '').replace(/\{\{ end \}\}\s*$/, '');
  }
  return found;
}

describe.each([
  ['confirmation', true],
  ['recovery', true],
  ['password_changed_notification', false],
] as const)('modèle « %s »', (name, hasCode) => {
  const source = read('templates', `${name}.html`);
  const byLocale = branches(source);

  it('a une branche par langue, avec la langue et le sens de lecture', () => {
    expect(Object.keys(byLocale).sort()).toEqual([...locales].sort());
    for (const locale of locales) {
      const direction = locale === 'ar' ? 'rtl' : 'ltr';
      expect(byLocale[locale], locale).toContain(`<html lang="${locale}" dir="${direction}">`);
      expect(byLocale[locale], locale).toContain('Voiresto');
    }
  });

  it(hasCode ? 'donne le code dans chaque langue, de gauche à droite, sans aucun lien' : 'ne contient ni code ni lien', () => {
    for (const locale of locales) {
      expect(byLocale[locale]?.match(/\{\{ \.Token \}\}/g)?.length ?? 0, locale).toBe(hasCode ? 1 : 0);
      if (hasCode) expect(byLocale[locale], locale).toContain('<strong dir="ltr"');
    }
    expect(source).not.toMatch(/ConfirmationURL|<a\s|https?:/);
  });

  it('n’affiche aucune donnée du compte : la métadonnée sert seulement à choisir la branche', () => {
    const actions = [...source.matchAll(ACTION)].map((match) => match[1] ?? '');
    for (const action of actions) {
      expect(action).toMatch(/^(?:(?:else )?if eq \(printf "%v" \.Data\.locale\) "(?:en|es|pt|ar)"|else|end|\.Token)$/);
    }
  });

  it('en français : espace insécable avant les deux-points', () => {
    const text = (byLocale.fr ?? '').replace(/<[^>]+>/g, '\n');
    expect(text).not.toMatch(/ [:;!?»]|« /);
  });
});

describe('objets des e-mails (supabase/config.toml)', () => {
  const subjects = [...read('config.toml').matchAll(/^subject = '(\{\{ if [^']*)'$/gm)].map((match) => match[1] ?? '');

  it('les trois objets choisissent la langue et retombent sur le français', () => {
    expect(subjects).toHaveLength(3);
    for (const subject of subjects) {
      for (const locale of OTHERS) expect(subject).toContain(`eq (printf "%v" .Data.locale) "${locale}"`);
      expect(subject).toMatch(/\{\{ else \}\}Votre [^{]+ Voiresto[^{]*\{\{ end \}\}$/);
      expect(subject.match(/Voiresto/g)).toHaveLength(locales.length);
    }
  });
});
