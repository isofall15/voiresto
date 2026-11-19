import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseColorTokens } from '../../../../scripts/brand/lib/color.mjs';

const root = process.cwd();
const sourceRoot = join(root, 'src');
const tokens = parseColorTokens(readFileSync(join(sourceRoot, 'app', 'globals.css'), 'utf8'));

/** Fichiers de composants et de pages : tout src, sauf les tests, les types et les données générées. */
function sourceFiles(dir = sourceRoot): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['__tests__', 'golden', 'assets', 'messages'].includes(entry.name)) continue;
      files.push(...sourceFiles(full));
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.(test|spec)\.|\.d\.ts$|icon-data\.ts$/.test(entry.name)
    ) {
      files.push(full);
    }
  }
  return files;
}

/** Contenu d'un fichier sans commentaires (les commentaires peuvent citer des classes à titre d'exemple). */
function code(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const files = sourceFiles();
const rel = (file: string) => relative(root, file).replaceAll('\\', '/');

/** Cherche un motif dans le code de chaque fichier et retourne « fichier : extrait » pour chaque trouvaille. */
function findAll(
  pattern: RegExp,
  allow: (file: string, match: string) => boolean = () => false,
): string[] {
  const found: string[] = [];
  for (const file of files) {
    for (const match of code(file).matchAll(pattern)) {
      if (!allow(rel(file), match[0])) found.push(`${rel(file)} : ${match[0]}`);
    }
  }
  return found;
}

describe('règles du design system appliquées à tous les composants et pages', () => {
  it('analyse bien un grand nombre de fichiers', () => {
    expect(files.length).toBeGreaterThan(40);
    expect(files.some((file) => rel(file).startsWith('src/components/ui/'))).toBe(true);
    expect(files.some((file) => rel(file).startsWith('src/app/'))).toBe(true);
  });

  it('ne contient aucun code de couleur hexadécimal (ils sont tous dans les jetons)', () => {
    expect(findAll(/#[0-9a-fA-F]{3,8}\b(?![-\w])/g)).toEqual([]);
  });

  it('ne contient aucune fonction de couleur (rgb, hsl, oklch, color-mix)', () => {
    expect(findAll(/\b(rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(/g)).toEqual([]);
  });

  it('ne contient aucune valeur arbitraire de classe (valeur entre crochets)', () => {
    expect(findAll(/(^|[\s"'`:!])-?[a-z][a-z0-9]*(?:-[a-z0-9]+)*-\[[^\]\s]+\]/g)).toEqual([]);
  });

  it('ne contient aucune classe physique interdite (ml-, mr-, pl-, pr-, left-, right-, etc.)', () => {
    expect(
      findAll(
        /(^|[\s"'`:!])-?(m[lr]|p[lr]|scroll-m[lr]|scroll-p[lr]|left|right)-[\w/.-]+|(^|[\s"'`:!])(text-(left|right)|float-(left|right)|clear-(left|right)|border-[lr]|rounded-(l|r|tl|tr|bl|br))(?=[\s"'`-]|$)/g,
      ),
    ).toEqual([]);
  });

  it('n’utilise que des couleurs qui sont des jetons', () => {
    const palette = Object.keys(tokens);
    const defaultPalette =
      'red|orange|amber|yellow|lime|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|black';
    // Une couleur est « famille-nuance » (green-700), « nom » (ink), ou une couleur par défaut de Tailwind (interdite).
    const pattern = new RegExp(
      `(?:^|[\\s"'\`:!])(?:-)?(?:bg|text|border|outline|ring|fill|stroke|accent|decoration|placeholder|from|to|via|divide|caret|shadow)-((?:${defaultPalette})(?:-\\d+)?|(?:green|gold)-\\d+|[a-z]+(?:-[a-z]+)*)(?:/\\d+)?(?=[\\s"'\`]|$)`,
      'g',
    );
    const builtIn = new Set([
      'transparent',
      'current',
      'inherit',
      'none',
      'auto',
      'sm',
      'base',
      'lg',
      'xl',
      '2xl',
      '4xl',
      'left',
      'right',
      'center',
      'start',
      'end',
      'justify',
      'solid',
      'dashed',
      'dotted',
      'double',
      'hidden',
      'collapse',
      'wrap',
      'nowrap',
      'balance',
      'pretty',
      'ellipsis',
      'clip',
      'underline',
      'overline',
      'spacing',
      'x',
      'y',
      'inherit',
      'initial',
      'revert',
    ]);
    const problems: string[] = [];
    for (const file of files) {
      for (const match of code(file).matchAll(pattern)) {
        const name = match[1] as string;
        if (palette.includes(name) || builtIn.has(name)) continue;
        // Mots qui suivent « text- », « border- », etc. sans être des couleurs : tailles, alignements, largeurs.
        if (/^(\d|xs|md|2|3|1|0)/.test(name)) continue;
        if (new RegExp(`^(${defaultPalette})`).test(name) || /^(green|gold)-\d+$/.test(name)) {
          problems.push(`${rel(file)} : « ${match[0].trim()} » n’est pas un jeton de couleur`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('n’utilise que les tailles de texte, rayons, ombres et graisses de l’échelle', () => {
    expect(findAll(/(^|[\s"'`:!])text-(xs|3xl|5xl|6xl|7xl|8xl|9xl)(?=[\s"'`]|$)/g)).toEqual([]);
    expect(findAll(/(^|[\s"'`:!])rounded-(sm|md|2xl|3xl|none|xs)(?=[\s"'`]|$)/g)).toEqual([]);
    expect(findAll(/(^|[\s"'`:!])shadow-(xs|md|lg|xl|2xl|inner|none)(?=[\s"'`]|$)/g)).toEqual([]);
    expect(
      findAll(/(^|[\s"'`:!])font-(thin|extralight|light|medium|extrabold|black)(?=[\s"'`]|$)/g),
    ).toEqual([]);
  });

  it('n’emploie aucune majuscule forcée : casse de phrase partout', () => {
    expect(findAll(/(^|[\s"'`:!])(uppercase|capitalize|lowercase)(?=[\s"'`]|$)/g)).toEqual([]);
  });

  it('réserve le texte doré à la nuance or 900, sauf les liens or 300 sur fond vert 900 du pied de page', () => {
    const allowed = (file: string, match: string) =>
      file === 'src/components/layout/Footer.tsx' && /text-gold-(300|200)/.test(match);
    expect(
      findAll(/(^|[\s"'`:!])(hover:|focus-visible:)?text-gold-(?!900)\d+(?=[\s"'`]|$)/g, allowed),
    ).toEqual([]);
  });

  it('n’emploie jamais dangerouslySetInnerHTML (aucun HTML brut injecté)', () => {
    expect(findAll(/dangerouslySetInnerHTML|innerHTML\s*=/g)).toEqual([]);
  });

  it('n’emploie jamais la signature anglaise du logo dans l’interface', () => {
    expect(findAll(/RESTAURANT MAPS/gi)).toEqual([]);
  });

  it('charge le logo uniquement par le composant Logo (jamais un fichier directement)', () => {
    const outside = findAll(
      /assets\/logo-[a-z]+\.webp/g,
      (file) => file === 'src/components/brand/Logo.tsx',
    );
    expect(outside).toEqual([]);
  });
});
