#!/usr/bin/env node
/**
 * Mesure par échantillonnage les couleurs du logo (docs/brand/source/logo-voiresto.webp).
 *
 * Le logo fourni ne contient aucun tracé vectoriel (une seule image raster) : cette mesure est la source
 * des couleurs de l'interface (voir docs/brand/charte.md).
 *
 * Le logo est fait de dégradés : une seule valeur ne le résume pas. Pour chaque famille (vert, or), les
 * pixels opaques et saturés sont rangés du plus foncé au plus clair, puis la couleur est relevée à cinq
 * positions (10, 25, 50, 75 et 90 % de l'échelle), en moyenne sur une tranche de 6 % autour de chacune.
 *
 * Usage : node scripts/brand/sample-colors.mjs [--image <fichier>] [--json]
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { rgbToHex } from './lib/color.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_IMAGE = join(root, 'docs', 'brand', 'source', 'logo-voiresto.webp');

/** Positions relevées dans chaque famille, du plus foncé au plus clair. */
export const POSITIONS = [0.1, 0.25, 0.5, 0.75, 0.9];

const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Teinte (degrés), saturation et valeur (0 à 1). */
function hsv([r, g, b]) {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let hue = 0;
  if (delta) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue = (hue * 60 + 360) % 360;
  }
  return [hue, max ? delta / max : 0, max / 255];
}

const FAMILIES = {
  green: ([h, s, v]) => h >= 130 && h <= 185 && s > 0.6 && v > 0.12 && v < 0.75,
  gold: ([h, s, v]) => h >= 30 && h <= 52 && s > 0.65 && v > 0.45,
};

/** Couleurs relevées dans chaque famille : { green: { count, colors }, gold: { count, colors } }. */
export async function sampleColors(imagePath = DEFAULT_IMAGE) {
  const { data, info } = await sharp(imagePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = { green: [], gold: [] };
  for (let i = 0; i < info.width * info.height; i++) {
    // Les bords adoucis (transparence partielle) ne sont pas mesurés.
    if (data[i * 4 + 3] < 250) continue;
    const pixel = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
    const color = hsv(pixel);
    for (const [name, belongs] of Object.entries(FAMILIES)) if (belongs(color)) pixels[name].push(pixel);
  }
  return Object.fromEntries(
    Object.entries(pixels).map(([name, family]) => {
      family.sort((a, b) => luminance(a) - luminance(b));
      const colors = POSITIONS.map((position) => {
        const slice = family.slice(
          Math.floor(family.length * (position - 0.03)),
          Math.floor(family.length * (position + 0.03)),
        );
        const mean = [0, 1, 2].map((channel) =>
          Math.round(slice.reduce((sum, p) => sum + p[channel], 0) / slice.length),
        );
        return rgbToHex(mean);
      });
      return [name, { count: family.length, colors }];
    }),
  );
}

async function main() {
  const args = process.argv.slice(2);
  const image = args.includes('--image') ? args[args.indexOf('--image') + 1] : DEFAULT_IMAGE;
  const report = await sampleColors(image);
  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  for (const [name, { count, colors }] of Object.entries(report)) {
    const values = colors.map((color, i) => `${POSITIONS[i] * 100} % ${color}`).join('  ');
    console.log(`${name === 'green' ? 'Vert' : 'Or'} (${count} pixels) : ${values}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
