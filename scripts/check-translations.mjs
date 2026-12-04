#!/usr/bin/env node
/**
 * Vérifie les fichiers de traduction de src/messages (fr, en, es, pt, ar).
 *
 * Contrôles :
 *  - clés manquantes (par rapport au français, langue de référence) ;
 *  - valeurs vides ou non textuelles ;
 *  - clés orphelines (présentes dans une langue mais absentes du français) ;
 *  - arguments « {nom} » identiques dans toutes les langues ;
 *  - formes plurielles propres à chaque langue (dont celles de l'arabe) ;
 *  - ponctuation propre à chaque langue (anglais, espagnol, portugais, arabe) ;
 *  - présence des espaces de noms obligatoires ;
 *  - règles typographiques françaises dans fr.json (espace insécable avant « : ; ? ! »,
 *    guillemets « », points de suspension « … »).
 *
 * Politique (depuis le prompt 23) : les cinq langues sont obligatoires pour chaque nouveau texte
 * (STRICT_LOCALES activé). STRICT_LOCALES=false rend es, pt et ar facultatifs le temps d'un
 * développement (avertissement, repli sur le français), jamais dans l'intégration continue.
 *
 * Usage : node scripts/check-translations.mjs [--dir <dossier>] [--strict]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { flatten } from './lib/messages-shape.mjs';

export { flatten };

/** Langue de référence : chaque nouveau texte y est écrit en premier. */
export const BASE_LOCALE = 'fr';
/** Langues toujours obligatoires, même avec STRICT_LOCALES=false. */
export const REQUIRED_LOCALES = ['fr', 'en'];
/** Langues facultatives seulement avec STRICT_LOCALES=false. */
export const OPTIONAL_LOCALES = ['es', 'pt', 'ar'];
/** Espaces de noms obligatoires dans la langue de référence. */
export const REQUIRED_NAMESPACES = [
  'common',
  'nav',
  'home',
  'auth',
  'dashboard',
  'restaurant',
  'menu',
  'search',
  'subscription',
  'admin',
  'errors',
  'seo',
];

function parseBoolean(value, fallback) {
  if (value === undefined) return fallback;
  if (['true', '1'].includes(value.toLowerCase())) return true;
  if (['false', '0'].includes(value.toLowerCase())) return false;
  return fallback;
}

/**
 * Indicateur STRICT_LOCALES : activé depuis le prompt 23 (traduction complète). es, pt et ar sont
 * obligatoires comme fr et en, sauf avec la variable d'environnement STRICT_LOCALES=false.
 */
export const STRICT_LOCALES = parseBoolean(process.env.STRICT_LOCALES, true);

/** Formes plurielles que chaque langue doit écrire (règles CLDR ; « =1 » vaut « one », « =2 » vaut « two »). */
export const PLURAL_CATEGORIES = {
  fr: ['one', 'other'],
  en: ['one', 'other'],
  es: ['one', 'other'],
  pt: ['one', 'other'],
  ar: ['one', 'two', 'few', 'many', 'other'],
};

const EXACT_FORMS = { '=1': 'one', '=2': 'two' };

/** Formes plurielles manquantes d'un message (liste vide pour un message sans pluriel). */
export function missingPluralForms(text, locale) {
  if (!/\{\s*\w+\s*,\s*plural\s*,/.test(text)) return [];
  const found = new Set();
  for (const match of text.matchAll(/(=\d+|\b(?:zero|one|two|few|many|other))\s*\{/g)) {
    found.add(EXACT_FORMS[match[1]] ?? match[1]);
  }
  return (PLURAL_CATEGORIES[locale] ?? []).filter((category) => !found.has(category));
}

/** Texte affiché d'un message : la syntaxe ICU (arguments, en-têtes et formes des pluriels) est retirée. */
function visibleText(text) {
  return text
    .replace(/\{\s*\w+\s*,\s*(?:plural|select|selectordinal)\s*,/g, ' ')
    .replace(/(?:=\d+|\b(?:zero|one|two|few|many|other))\s*\{/g, ' ')
    .replace(/\{\s*\w+\s*\}/g, '§');
}

const count = (text, sign) => text.split(sign).length - 1;

/** Ponctuation des langues autres que le français. Retourne la liste des problèmes. */
export function localeTypographyIssues(text, locale) {
  if (locale === BASE_LOCALE) return [];
  const issues = [];
  const shown = visibleText(text);

  if (/\.\.\./.test(shown)) issues.push('trois points : utiliser le caractère « … »');
  const spaced = shown.match(/[   ]([:;?!،؛؟])(?=\s|$)/);
  if (spaced) issues.push(`pas d'espace avant « ${spaced[1]} » dans cette langue`);

  if (locale === 'en' && /[«»]/.test(shown)) issues.push('guillemets français : utiliser “ et ”');
  if (locale === 'es') {
    if (count(shown, '?') !== count(shown, '¿')) issues.push('chaque « ? » espagnol s’ouvre par « ¿ »');
    if (count(shown, '!') !== count(shown, '¡')) issues.push('chaque « ! » espagnol s’ouvre par « ¡ »');
  }
  if (locale === 'ar') {
    if (shown.includes('?')) issues.push('point d’interrogation latin : utiliser « ؟ »');
    if (/[؀-ۿ]\s?,/.test(shown)) issues.push('virgule latine : utiliser « ، »');
    if (/[؀-ۿ]\s?;/.test(shown)) issues.push('point-virgule latin : utiliser « ؛ »');
  }
  return issues;
}

const NBSP = ' ';
const NARROW_NBSP = ' ';
const ANY_SPACE = `\\s${NBSP}${NARROW_NBSP}`;

/** Arguments simples d'un message, par exemple « {nom} » ou « {nombre, plural, ...} ». */
export function placeholders(text) {
  const names = new Set();
  for (const match of text.matchAll(/\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:,|\})/g))
    names.add(match[1]);
  return names;
}

/** Règles typographiques françaises (CLAUDE.md, section 7). Retourne la liste des problèmes. */
export function frenchTypographyIssues(text) {
  const issues = [];

  const ordinarySpace = text.match(/ ([:;?!»])/);
  if (ordinarySpace) {
    issues.push(`espace ordinaire avant « ${ordinarySpace[1]} » : utiliser une espace insécable`);
  }
  if (/« /.test(text)) issues.push('espace ordinaire après « : utiliser une espace insécable');

  const missing = new RegExp(`([^${ANY_SPACE}])([:;?!]+)(?=[${ANY_SPACE}»]|$)`, 'g');
  for (const match of text.matchAll(missing)) {
    issues.push(`espace insécable manquante avant « ${match[2]} »`);
  }

  if (new RegExp(`«[^${ANY_SPACE}]`).test(text)) {
    issues.push('espace insécable manquante après « ');
  }
  if (new RegExp(`[^${ANY_SPACE}]»`).test(text)) {
    issues.push('espace insécable manquante avant » ');
  }
  const opening = (text.match(/«/g) ?? []).length;
  const closing = (text.match(/»/g) ?? []).length;
  if (opening !== closing) issues.push('guillemets « » non appariés');

  if (/["“”]/.test(text)) issues.push('guillemets droits ou anglais : utiliser « et »');
  if (/\.\.\./.test(text)) issues.push('trois points : utiliser le caractère « … »');

  return issues;
}

function loadLocale(messagesDir, locale, errors) {
  const file = join(messagesDir, `${locale}.json`);
  if (!existsSync(file)) return { file, exists: false };
  try {
    return { file, exists: true, data: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (error) {
    errors.push(`[${locale}] JSON invalide : ${error.message}`);
    return { file, exists: true, invalid: true };
  }
}

/**
 * Contrôle l'ensemble des traductions d'un dossier.
 * @param {{ messagesDir: string, strictLocales?: boolean }} options
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function checkTranslations({ messagesDir, strictLocales = STRICT_LOCALES }) {
  const errors = [];
  const warnings = [];
  const required = strictLocales ? [...REQUIRED_LOCALES, ...OPTIONAL_LOCALES] : REQUIRED_LOCALES;

  // Langue de référence.
  const base = loadLocale(messagesDir, BASE_LOCALE, errors);
  if (!base.exists) {
    errors.push(`[${BASE_LOCALE}] fichier absent : ${base.file}`);
    return { errors, warnings };
  }
  if (base.invalid) return { errors, warnings };

  const baseProblems = [];
  const baseFlat = flatten(base.data, '', baseProblems).flat;
  for (const problem of baseProblems) errors.push(`[${BASE_LOCALE}] ${problem}`);

  for (const namespace of REQUIRED_NAMESPACES) {
    if (!(namespace in base.data))
      errors.push(`[${BASE_LOCALE}] espace de noms absent : ${namespace}`);
  }
  for (const [key, text] of baseFlat) {
    for (const issue of frenchTypographyIssues(text)) {
      errors.push(`[${BASE_LOCALE}] typographie, ${key} : ${issue}`);
    }
  }

  // Toutes les langues.
  for (const locale of [...REQUIRED_LOCALES, ...OPTIONAL_LOCALES]) {
    const isRequired = required.includes(locale);
    const report = isRequired ? errors : warnings;
    const loaded = locale === BASE_LOCALE ? base : loadLocale(messagesDir, locale, errors);

    if (!loaded.exists) {
      report.push(`[${locale}] fichier absent : repli complet sur le français`);
      continue;
    }
    if (loaded.invalid) continue;

    const problems = [];
    const flat = locale === BASE_LOCALE ? baseFlat : flatten(loaded.data, '', problems).flat;
    for (const problem of problems) errors.push(`[${locale}] ${problem}`);

    for (const [key, text] of flat) {
      if (text.trim() === '') errors.push(`[${locale}] valeur vide : ${key}`);
      if (!baseFlat.has(key)) {
        errors.push(`[${locale}] clé orpheline (absente du français) : ${key}`);
        continue;
      }
      const forms = missingPluralForms(text, locale);
      if (forms.length > 0) errors.push(`[${locale}] forme(s) plurielle(s) manquante(s), ${key} : ${forms.join(', ')}`);
      for (const issue of localeTypographyIssues(text, locale)) {
        errors.push(`[${locale}] typographie, ${key} : ${issue}`);
      }
      const expected = [...placeholders(baseFlat.get(key))].sort().join(',');
      const actual = [...placeholders(text)].sort().join(',');
      if (expected !== actual) {
        errors.push(
          `[${locale}] arguments différents du français, ${key} : {${expected}} attendu, {${actual}} trouvé`,
        );
      }
    }
    if (locale !== BASE_LOCALE) {
      for (const key of baseFlat.keys()) {
        if (!flat.has(key)) report.push(`[${locale}] clé manquante : ${key}`);
      }
    }
  }

  return { errors, warnings };
}

function main() {
  const args = process.argv.slice(2);
  const dirIndex = args.indexOf('--dir');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const messagesDir =
    dirIndex >= 0 ? resolve(args[dirIndex + 1] ?? '') : join(root, 'src', 'messages');
  const strictLocales = args.includes('--strict') || STRICT_LOCALES;

  const { errors, warnings } = checkTranslations({ messagesDir, strictLocales });

  // Les clés manquantes d'une même langue sont regroupées sur une ligne, pour rester lisible.
  const missingByLocale = new Map();
  for (const warning of warnings) {
    const match = warning.match(/^\[(\w+)\] clé manquante : (.+)$/);
    if (match) {
      missingByLocale.set(match[1], [...(missingByLocale.get(match[1]) ?? []), match[2]]);
    } else {
      console.warn(`AVERTISSEMENT ${warning}`);
    }
  }
  for (const [locale, keys] of missingByLocale) {
    console.warn(
      `AVERTISSEMENT [${locale}] ${keys.length} clé(s) manquante(s), repli sur le français : ${keys.join(', ')}`,
    );
  }
  for (const error of errors) console.error(`ERREUR ${error}`);

  const mode = strictLocales
    ? 'strict (les cinq langues obligatoires)'
    : 'assoupli (fr et en obligatoires)';
  if (errors.length > 0) {
    console.error(
      `\nTraductions : ${errors.length} erreur(s), ${warnings.length} avertissement(s), mode ${mode}.`,
    );
    process.exit(1);
  }
  console.log(`Traductions : aucune erreur, ${warnings.length} avertissement(s), mode ${mode}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
