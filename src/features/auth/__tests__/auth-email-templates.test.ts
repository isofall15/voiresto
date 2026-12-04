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
  const subjects = [...read('config.toml').matchAll(/^subject = '(\{\{[^']*)'$/gm)].map((match) => match[1] ?? '');

  // Le tableau de bord Supabase refuse un objet plus long (« Too big: expected string to have <=255 characters », constaté en
  // production le 04/12/2026) alors que la pile locale l'accepte.
  it('chaque objet tient dans les 255 caractères acceptés par le tableau de bord Supabase', () => {
    expect(subjects).toHaveLength(3);
    for (const subject of subjects) expect(subject.length, subject).toBeLessThanOrEqual(255);
  });

  /** Objet obtenu pour la métadonnée « locale » d'un compte : une branche par langue, le français pour toute autre valeur. */
  function render(subject: string, locale: string | undefined): string {
    const shape = /^\{\{\$l:=print \.Data\.locale\}\}(.*)\{\{else\}\}([^{}]+)\{\{end\}\}([^{}]*)$/.exec(subject);
    expect(shape, subject).not.toBeNull();
    const [, conditions = '', fallback = '', suffix = ''] = shape ?? [];
    const branches = conditions.matchAll(/\{\{(?:else )?if eq \$l "(\w+)"\}\}([^{}]+)/g);
    const byLocale = new Map([...branches].map((match) => [match[1], match[2]]));
    expect([...byLocale.keys()].sort(), subject).toEqual([...OTHERS].sort());
    return `${byLocale.get(locale) ?? fallback}${suffix}`;
  }

  it('les trois objets choisissent la langue et retombent sur le français', () => {
    const rendered = [...locales, undefined, 'de'].map((locale) => subjects.map((subject) => render(subject, locale)));
    const french = [
      'Votre code de vérification Voiresto',
      'Votre code de réinitialisation Voiresto',
      'Votre mot de passe a changé sur Voiresto',
    ];
    expect(Object.fromEntries([...locales, 'aucune', 'inconnue'].map((locale, index) => [locale, rendered[index]]))).toEqual({
      fr: french,
      en: ['Your verification code for Voiresto', 'Your reset code for Voiresto', 'Password changed on Voiresto'],
      es: ['Código de verificación de Voiresto', 'Código de recuperación de Voiresto', 'Contraseña cambiada en Voiresto'],
      pt: ['Código de verificação do Voiresto', 'Código de redefinição do Voiresto', 'Palavra-passe alterada no Voiresto'],
      ar: ['رمز التحقق من Voiresto', 'رمز إعادة التعيين من Voiresto', 'تغيّرت كلمة مرورك في Voiresto'],
      aucune: french,
      inconnue: french,
    });
  });
});
