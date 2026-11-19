import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  deltaE2000,
  deltaE2000Hex,
  hexToRgb,
  parseColorTokens,
  rgbToHex,
  rgbToLab,
} from '../lib/color.mjs';

describe('conversions de couleur', () => {
  it('convertit l’hexadécimal en RVB et inversement', () => {
    expect(hexToRgb('#0F6B4A')).toEqual([15, 107, 74]);
    expect(hexToRgb('#ffffff')).toEqual([255, 255, 255]);
    expect(rgbToHex([15, 107, 74])).toBe('#0F6B4A');
    expect(() => hexToRgb('0F6B4A')).toThrow();
    expect(() => hexToRgb('#FFF')).toThrow();
  });

  it('place le blanc et le noir aux extrémités de CIELAB', () => {
    const [lWhite, aWhite, bWhite] = rgbToLab([255, 255, 255]);
    expect(lWhite).toBeCloseTo(100, 1);
    expect(aWhite).toBeCloseTo(0, 1);
    expect(bWhite).toBeCloseTo(0, 1);
    expect(rgbToLab([0, 0, 0])[0]).toBeCloseTo(0, 5);
  });
});

describe('rapport de contraste WCAG', () => {
  it('vaut 21 entre le noir et le blanc et 1 entre deux couleurs identiques', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#0F6B4A', '#0F6B4A')).toBeCloseTo(1, 5);
  });

  it('retrouve des valeurs de référence connues', () => {
    // Gris #777777 sur blanc : 4,48:1 (valeur classique du WCAG).
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
    // Gris #595959 sur blanc : 7,00:1.
    expect(contrastRatio('#595959', '#FFFFFF')).toBeCloseTo(7.0, 1);
  });
});

describe('ΔE 2000 (CIEDE2000)', () => {
  // Jeu de données de Sharma, Wu et Dalal (2005), couples publiés avec leur résultat.
  const sharma: Array<{
    lab1: [number, number, number];
    lab2: [number, number, number];
    de: number;
  }> = [
    { lab1: [50, 2.6772, -79.7751], lab2: [50, 0, -82.7485], de: 2.0425 },
    { lab1: [50, 3.1571, -77.2803], lab2: [50, 0, -82.7485], de: 2.8615 },
    { lab1: [50, 2.8361, -74.02], lab2: [50, 0, -82.7485], de: 3.4412 },
    { lab1: [50, -1, 2], lab2: [50, 0, 0], de: 2.3669 },
    { lab1: [50, 2.49, -0.001], lab2: [50, -2.49, 0.0009], de: 7.1792 },
    { lab1: [50, 2.5, 0], lab2: [73, 25, -18], de: 27.1492 },
    { lab1: [50, 2.5, 0], lab2: [61, -5, 29], de: 22.8977 },
    { lab1: [50, 2.5, 0], lab2: [56, -27, -3], de: 31.903 },
    { lab1: [60.2574, -34.0099, 36.2677], lab2: [60.4626, -34.1751, 39.4387], de: 1.2644 },
    { lab1: [2.0776, 0.0795, -1.135], lab2: [0.9033, -0.0636, -0.5514], de: 0.9082 },
  ];

  it('reproduit les résultats publiés de Sharma et al.', () => {
    for (const { lab1, lab2, de } of sharma) {
      expect(deltaE2000(lab1, lab2), JSON.stringify({ lab1, lab2 })).toBeCloseTo(de, 3);
    }
  });

  it('est symétrique, nul pour deux couleurs identiques et croissant avec l’écart', () => {
    expect(deltaE2000Hex('#0F6B4A', '#0F6B4A')).toBeCloseTo(0, 8);
    expect(deltaE2000Hex('#0F6B4A', '#0B4D36')).toBeCloseTo(deltaE2000Hex('#0B4D36', '#0F6B4A'), 6);
    expect(deltaE2000Hex('#0F6B4A', '#0F6D4C')).toBeLessThan(deltaE2000Hex('#0F6B4A', '#1B7A58'));
    expect(deltaE2000Hex('#000000', '#FFFFFF')).toBeCloseTo(100, 0);
  });
});

describe('lecture des jetons CSS', () => {
  it('extrait les couleurs hexadécimales de --color-*', () => {
    const css = `@theme { --color-green-700: #0c5a3e; --color-white: #FFFFFF; --radius-lg: 0.5rem; --color-x: var(--a); }`;

    expect(parseColorTokens(css)).toEqual({ 'green-700': '#0C5A3E', white: '#FFFFFF' });
  });
});
