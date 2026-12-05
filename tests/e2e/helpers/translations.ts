import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

// Vérification d'une page traduite, partagée par les parcours multilingue (prompt 23) et des profils d'appareil (prompt 27).

export const LOCALES = ['fr', 'en', 'es', 'pt', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];
const direction = (locale: Locale) => (locale === 'ar' ? 'rtl' : 'ltr');

type Messages = Record<string, unknown>;
const messages = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    JSON.parse(readFileSync(join(process.cwd(), 'src', 'messages', `${locale}.json`), 'utf8')) as Messages,
  ]),
) as Record<Locale, Messages>;

export function text(locale: Locale, path: string): string {
  const value = path.split('.').reduce<unknown>((node, key) => (node as Messages)[key], messages[locale]);
  expect(typeof value, `${locale} : ${path}`).toBe('string');
  return value as string;
}

/** Une clé brute ressemble à « espace.cle » : on la reconnaît à son premier mot, l'un des espaces de noms des traductions. */
const RAW_KEY = new RegExp(`(?<![\\w@./-])(?:${Object.keys(messages.fr).join('|')})\\.[a-z][A-Za-z0-9_]*(?:\\.[A-Za-z0-9_]+)*`, 'g');

export async function expectTranslatedPage(page: Page, locale: Locale) {
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(page.locator('html')).toHaveAttribute('dir', direction(locale));

  const shown = await page.evaluate(() => {
    const attributes = [...document.querySelectorAll('[aria-label],[placeholder],[title],[alt]')].flatMap((element) =>
      ['aria-label', 'placeholder', 'title', 'alt'].map((name) => element.getAttribute(name) ?? ''),
    );
    return [document.title, document.body.innerText, ...attributes].join('\n');
  });
  expect(shown.match(RAW_KEY), `clé de traduction affichée (${locale}, ${page.url()})`).toBeNull();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `défilement horizontal (${locale}, ${page.url()})`).toBeLessThanOrEqual(0);
}
