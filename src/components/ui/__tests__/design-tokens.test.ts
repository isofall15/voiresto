import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  deltaE2000Hex,
  parseColorTokens,
} from '../../../../scripts/brand/lib/color.mjs';
import { sampleColors } from '../../../../scripts/brand/sample-colors.mjs';
import { contrastPairs, MINIMUM_RATIO } from './contrast-pairs';

const root = process.cwd();
const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
const charter = readFileSync(join(root, 'docs', 'brand', 'charte.md'), 'utf8');
const tokens = parseColorTokens(css);

/** Jetons de couleur du tableau de docs/brand/charte.md : lignes « | `nom` | #RRGGBB | rôle | ». */
function charterTokens(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const match of charter.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|\s*(#[0-9A-Fa-f]{6})\s*\|/gm)) {
    result[match[1] as string] = (match[2] as string).toUpperCase();
  }
  return result;
}

describe('jetons de couleur et charte (docs/brand/charte.md)', () => {
  it('définit tous les jetons attendus', () => {
    const scale = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900'];
    for (const step of [...scale, '950'])
      expect(tokens, `green-${step}`).toHaveProperty(`green-${step}`);
    for (const step of scale) expect(tokens, `gold-${step}`).toHaveProperty(`gold-${step}`);
    for (const name of ['white', 'surface', 'ink', 'ink-muted', 'line', 'field']) {
      expect(tokens, name).toHaveProperty(name);
    }
    for (const kind of ['success', 'warning', 'error', 'info']) {
      for (const part of ['text', 'bg', 'border'])
        expect(tokens, `${kind}-${part}`).toHaveProperty(`${kind}-${part}`);
    }
  });

  it('a le même ensemble de jetons dans le CSS et dans la charte', () => {
    expect(Object.keys(charterTokens()).sort()).toEqual(Object.keys(tokens).sort());
  });

  it('a la même valeur pour chaque jeton : une dérive silencieuse de la charte fait échouer la suite', () => {
    const fromCharter = charterTokens();
    for (const [name, value] of Object.entries(tokens)) {
      expect(fromCharter[name], `jeton ${name}`).toBe(value);
    }
  });

  it('repose sur les couleurs mesurées du logo (verts et ors de ses dégradés)', () => {
    // Valeurs retenues dans docs/brand/charte.md, section 4 (logo Voiresto).
    expect(tokens['green-700']).toBe('#024935');
    expect(tokens['green-800']).toBe('#023D2D');
    expect(tokens['gold-500']).toBe('#EAA921');
    expect(tokens['gold-400']).toBe('#F4BC38');
    expect(tokens['white']).toBe('#FFFFFF');
  });

  it('reste identique à la mesure refaite sur la source du logo', async () => {
    const { green, gold } = await sampleColors();
    // Positions mesurées : 10, 25, 50, 75 et 90 % de l'échelle, du plus foncé au plus clair.
    expect([tokens['green-800'], tokens['green-700'], tokens['green-600'], tokens['green-500']]).toEqual(
      green.colors.slice(1),
    );
    expect([tokens['gold-700'], tokens['gold-600'], tokens['gold-500'], tokens['gold-400']]).toEqual(
      gold.colors.slice(1),
    );
  }, 60_000);

  it('range les nuances du plus clair au plus foncé', () => {
    const lightness = (hex: string) => contrastRatio(hex, '#000000');
    for (const family of ['green', 'gold']) {
      const steps = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900'];
      const values = steps.map((step) => lightness(tokens[`${family}-${step}`] as string));
      for (let i = 1; i < values.length; i++) {
        expect(
          values[i] as number,
          `${family}-${steps[i]} plus foncé que ${family}-${steps[i - 1]}`,
        ).toBeLessThan(values[i - 1] as number);
      }
    }
  });

  it('distingue le vert de succès du vert de marque et de son fond clair', () => {
    expect(
      deltaE2000Hex(tokens['success-text'] as string, tokens['green-600'] as string),
    ).toBeGreaterThan(10);
    expect(
      deltaE2000Hex(tokens['success-bg'] as string, tokens['green-50'] as string),
    ).toBeGreaterThan(1.5);
  });
});

describe('contrastes des paires texte/fond de la charte', () => {
  it('déclare les paires exigées par la charte', () => {
    const declared = new Set(contrastPairs.map((pair) => `${pair.foreground}/${pair.background}`));
    for (const required of [
      'white/green-700', // blanc sur vert 700
      'green-950/gold-400', // vert 950 sur or 400
      'gold-900/gold-100', // texte or 900 sur or 100
      'white/green-900', // blanc sur vert 900
      'gold-300/green-900', // or 300 sur vert 900
      'green-800/white', // vert 800 sur blanc
      'ink/white',
      'ink/surface',
      'ink-muted/white',
      'ink-muted/surface',
      'success-text/success-bg',
      'warning-text/warning-bg',
      'error-text/error-bg',
      'info-text/info-bg',
      'field/white', // bordure des champs sur blanc
    ]) {
      expect(declared.has(required), required).toBe(true);
    }
  });

  it('réussit le seuil de chaque paire : 7:1 (texte), 4,5:1 (grand texte), 3:1 (interface)', () => {
    const failures: string[] = [];
    for (const pair of contrastPairs) {
      const foreground = tokens[pair.foreground];
      const background = tokens[pair.background];
      if (!foreground || !background) {
        failures.push(`jeton absent : ${pair.foreground} ou ${pair.background}`);
        continue;
      }
      const ratio = contrastRatio(foreground, background);
      const minimum = MINIMUM_RATIO[pair.kind];
      if (ratio < minimum) {
        failures.push(
          `${pair.usage} : ${pair.foreground} sur ${pair.background} = ${ratio.toFixed(2)}:1, minimum ${minimum}:1`,
        );
      }
    }
    expect(failures).toEqual([]);
  });

  it('détecte une paire insuffisante (le test ne laisse pas passer n’importe quoi)', () => {
    // Or 500 sur blanc : jamais assez contrasté pour du texte courant.
    expect(contrastRatio(tokens['gold-500'] as string, tokens['white'] as string)).toBeLessThan(
      MINIMUM_RATIO.texte,
    );
    expect(contrastRatio(tokens['gold-300'] as string, tokens['white'] as string)).toBeLessThan(
      MINIMUM_RATIO.interface,
    );
  });
});

describe('échelles : typographie, rayons, ombres', () => {
  it('remet à zéro les valeurs par défaut de Tailwind pour n’autoriser que les jetons', () => {
    for (const reset of [
      '--color-*: initial',
      '--text-*: initial',
      '--radius-*: initial',
      '--shadow-*: initial',
      '--font-weight-*: initial',
    ]) {
      expect(css, reset).toContain(reset);
    }
  });

  it('n’offre que les tailles de la charte : 14, 16, 18, 20, 24 et 36 px', () => {
    const sizes = [...css.matchAll(/--text-([a-z0-9]+)\s*:\s*([0-9.]+)rem/g)].map((m) => [
      m[1],
      Number(m[2]) * 16,
    ]);

    expect(Object.fromEntries(sizes)).toEqual({
      sm: 14,
      base: 16,
      lg: 18,
      xl: 20,
      '2xl': 24,
      '4xl': 36,
    });
  });

  it('n’offre que trois rayons (lg, xl, full) et une seule ombre (sm)', () => {
    expect([...css.matchAll(/--radius-([a-z0-9]+)\s*:/g)].map((m) => m[1])).toEqual([
      'lg',
      'xl',
      'full',
    ]);
    expect([...css.matchAll(/--shadow-([a-z0-9]+)\s*:/g)].map((m) => m[1])).toEqual(['sm']);
  });

  it('n’emploie que deux graisses : 400 et 700', () => {
    const weights = [...css.matchAll(/--font-weight-([a-z]+)\s*:\s*(\d+)/g)].map((m) =>
      Number(m[2]),
    );

    expect(new Set(weights)).toEqual(new Set([400, 700]));
  });

  it('utilise une pile de polices système, sans téléchargement', () => {
    expect(css).toMatch(/--font-sans:\s*system-ui/);
    expect(css).not.toMatch(/@font-face|fonts\.googleapis|next\/font/);
  });

  it('respecte prefers-reduced-motion et n’a pas de thème sombre', () => {
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).not.toMatch(/prefers-color-scheme:\s*dark/);
  });
});
