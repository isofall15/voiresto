import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  buildAll,
  compareImages,
  decodeRgba,
  fileSize,
  readFile,
  referenceFull,
  SETTINGS,
} from '../../../../scripts/brand/build-logo.mjs';

const assets = {
  'logo-full': {
    path: 'src/components/brand/assets/logo-full.webp',
    maxBytes: SETTINGS.full.maxBytes,
  },
  'logo-icon': {
    path: 'src/components/brand/assets/logo-icon.webp',
    maxBytes: SETTINGS.icon.maxBytes,
  },
  'logo-horizontal': {
    path: 'src/components/brand/assets/logo-horizontal.webp',
    maxBytes: SETTINGS.horizontal.maxBytes,
  },
  'logo-white': {
    path: 'src/components/brand/assets/logo-white.webp',
    maxBytes: SETTINGS.white.maxBytes,
  },
} as const;

const goldenDirectory = join(process.cwd(), 'src', 'components', 'brand', '__tests__', 'golden');

// Tolérance du test visuel : écart moyen de 1 niveau (sur 255) par canal au plus, et moins de 0,5 % de
// pixels dont un canal diffère de plus de 24 niveaux. Dimensions identiques obligatoires.
const MAX_MEAN_DIFFERENCE = 1;
const MAX_RATIO_OVER = 0.005;

describe('poids des variantes du logo', () => {
  it('reste sous le plafond défini pour chaque variante (15 Ko au plus pour la plus lourde)', () => {
    for (const [name, { path, maxBytes }] of Object.entries(assets)) {
      expect(fileSize(path), name).toBeLessThanOrEqual(maxBytes);
      expect(fileSize(path), name).toBeLessThanOrEqual(15 * 1024);
    }
  });

  it('garde les icônes et l’image Open Graph légères', () => {
    const ceilings: Record<string, number> = {
      'src/app/icon.png': 6 * 1024,
      'src/app/apple-icon.png': 12 * 1024,
      'public/icons/icon-192.png': 14 * 1024,
      'public/icons/icon-512.png': 48 * 1024,
      'public/icons/icon-maskable-512.png': 40 * 1024,
      'src/app/opengraph-image.jpg': 60 * 1024,
    };
    for (const [path, ceiling] of Object.entries(ceilings)) {
      expect(fileSize(path), path).toBeLessThanOrEqual(ceiling);
    }
  });
});

describe('non-régression visuelle du logo', () => {
  for (const [name, { path }] of Object.entries(assets)) {
    it(`${name} correspond à son image de référence versionnée`, async () => {
      const current = await decodeRgba(readFile(path));
      const golden = await decodeRgba(join(goldenDirectory, `${name}.webp`));

      expect(current.width, 'largeur').toBe(golden.width);
      expect(current.height, 'hauteur').toBe(golden.height);
      const difference = compareImages(current, golden);
      expect(difference.meanAbs, 'écart moyen').toBeLessThanOrEqual(MAX_MEAN_DIFFERENCE);
      expect(difference.ratioOver, 'pixels très différents').toBeLessThanOrEqual(MAX_RATIO_OVER);
    });
  }

  it('détecte une dérive : un logo modifié ne passe pas la comparaison', async () => {
    const golden = await decodeRgba(join(goldenDirectory, 'logo-full.webp'));
    const darkened = await sharp(readFile(assets['logo-full'].path))
      .modulate({ brightness: 0.8 })
      .png()
      .toBuffer();

    const difference = compareImages(await decodeRgba(darkened), golden);

    expect(difference.meanAbs > MAX_MEAN_DIFFERENCE || difference.ratioOver > MAX_RATIO_OVER).toBe(
      true,
    );
  });
});

describe('fidélité à la charte', () => {
  it('le logo complet versionné est bien celui que la source redonne', async () => {
    const files = await buildAll();
    const generated = await decodeRgba(files[assets['logo-full'].path] as Buffer);
    const versioned = await decodeRgba(readFile(assets['logo-full'].path));

    // Les fichiers versionnés sont reproductibles à partir de la source (script scripts/brand/build-logo.mjs).
    const difference = compareImages(generated, versioned);
    expect(difference.meanAbs).toBeLessThanOrEqual(MAX_MEAN_DIFFERENCE);
    expect(difference.ratioOver).toBeLessThanOrEqual(MAX_RATIO_OVER);
  }, 60_000);

  it('le logo complet reste proche de la source, malgré le codage et le plafond de poids', async () => {
    const versioned = await decodeRgba(readFile(assets['logo-full'].path));

    const difference = compareImages(versioned, await referenceFull());

    // Mesuré à 1,96 sur 255 et 1,38 % (arêtes des liserés) : docs/brand/charte.md, section 9.
    expect(difference.sameSize).toBe(true);
    expect(difference.meanAbs).toBeLessThanOrEqual(3);
    expect(difference.ratioOver).toBeLessThanOrEqual(0.02);
  }, 60_000);

  it('aucune variante ne contient les slogans (le logo complet s’arrête au nom)', async () => {
    // Les slogans sont sous le nom dans la source : avec eux, le logo complet serait presque carré.
    const meta = await sharp(readFile(assets['logo-full'].path)).metadata();
    expect(meta.width).toBe(SETTINGS.full.width);
    // Dessin et nom occupent 939 px de haut pour 1 177 px de large dans la source : rapport proche de 0,80.
    expect((meta.height ?? 0) / (meta.width ?? 1)).toBeCloseTo(939 / 1177, 2);
  });
});
