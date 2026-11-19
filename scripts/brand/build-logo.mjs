#!/usr/bin/env node
/**
 * Génère, de façon reproductible, les variantes du logo et les icônes de l'application à partir de
 * docs/brand/charte-graphique.jpg.
 *
 * Les fichiers .ai, .pdf et .svg de docs/brand/source/ ne contiennent aucun tracé vectoriel : leur seul
 * contenu est la même image raster de 1 024 × 1 024 px. Les variantes sont donc des WebP raster
 * recadrés (repli prévu par la charte) : voir docs/brand/charte.md.
 *
 * Variantes produites dans src/components/brand/assets/ :
 *  - logo-full.webp        logo complet (repère, contour de l'Afrique, logotype), sans cadre, ombre ni signature ;
 *  - logo-icon.webp        icône seule (repère et couverts, sans le contour de l'Afrique) ;
 *  - logo-horizontal.webp  icône et logotype « nearesto » côte à côte ;
 *  - logo-white.webp       variante monochrome blanche (horizontale), transparente, pour fonds foncés.
 * Icônes : src/app/icon.png, src/app/apple-icon.png, public/icons/*.png, src/app/opengraph-image.jpg.
 *
 * Usage :
 *   node scripts/brand/build-logo.mjs                  génère tous les fichiers
 *   node scripts/brand/build-logo.mjs --check          vérifie que les fichiers versionnés sont à jour
 *   node scripts/brand/build-logo.mjs --update-golden  met à jour les images de référence des tests
 *   node scripts/brand/build-logo.mjs --fidelity       écrit docs/brand/fidelite-logo.jpg et affiche les écarts
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { hexToRgb } from './lib/color.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = join(root, 'docs', 'brand', 'charte-graphique.jpg');
const ASSETS = join(root, 'src', 'components', 'brand', 'assets');
const GOLDEN = join(root, 'src', 'components', 'brand', '__tests__', 'golden');

/** Zones du logo dans la charte (pixels de l'image 1 024 × 1 024, repérées par mesure de l'emprise). */
export const BOXES = {
  // Logo complet sans signature : contenu x 227–797, y 205–790, plus 6 px de marge.
  full: { left: 221, top: 199, width: 582, height: 598 },
  // Logotype « nearesto » : contenu x 227–797, y 701–790, plus 6 px de marge.
  wordmark: { left: 221, top: 695, width: 582, height: 101 },
  // Repère (anneau doré, corps vert, couverts) avec un peu du contour de l'Afrique à retirer.
  pin: { left: 410, top: 228, width: 262, height: 362 },
};

/** Paramètres de codage et plafonds de poids, en octets (documentés dans docs/brand/charte.md). */
export const SETTINGS = {
  full: { width: 400, quality: 80, maxBytes: 15 * 1024 },
  icon: { height: 240, quality: 82, maxBytes: 12 * 1024 },
  horizontal: { height: 96, wordmarkHeight: 38, gap: 14, quality: 84, maxBytes: 12 * 1024 },
  white: { quality: 85, alphaQuality: 90, maxBytes: 8 * 1024 },
};

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

async function readRegion(box) {
  const { data, info } = await sharp(SOURCE)
    .extract(box)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Filtre minimum ou maximum sur un masque binaire (érosion ou dilatation, noyau carré). */
function morph(mask, width, height, radius, mode) {
  const pass = (input, horizontal) => {
    const out = new Uint8Array(input.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let acc = mode === 'erode' ? 1 : 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = horizontal ? x + k : x;
          const yy = horizontal ? y : y + k;
          const value =
            xx < 0 || yy < 0 || xx >= width || yy >= height ? 0 : input[yy * width + xx];
          acc = mode === 'erode' ? acc & value : acc | value;
        }
        out[y * width + x] = acc;
      }
    }
    return out;
  };
  return pass(pass(mask, true), false);
}

/** Composantes connexes (8 voisins) d'un masque binaire : { labels, sizes, sums } par composante. */
function labelComponents(mask, width, height) {
  const labels = new Int32Array(mask.length).fill(-1);
  const components = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start] !== -1) continue;
    const id = components.length;
    const stack = [start];
    labels[start] = id;
    let size = 0;
    let sumX = 0;
    let sumY = 0;
    while (stack.length) {
      const index = stack.pop();
      const x = index % width;
      const y = (index - x) / width;
      size++;
      sumX += x;
      sumY += y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (mask[next] && labels[next] === -1) {
            labels[next] = id;
            stack.push(next);
          }
        }
      }
    }
    components.push({ size, cx: sumX / size, cy: sumY / size });
  }
  return { labels, components };
}

/** Garde le plus grand élément et ceux dont le centre est à l'intérieur de sa silhouette. */
function keepPinComponents(mask, width, height) {
  const { labels, components } = labelComponents(mask, width, height);
  if (components.length === 0) return new Uint8Array(mask.length);
  const largest = components.reduce((best, c, i) => (c.size > components[best].size ? i : best), 0);

  // Silhouette pleine du repère : tout ce qui n'est pas atteint depuis le bord sans traverser le repère.
  const outside = new Uint8Array(mask.length);
  const stack = [];
  const push = (x, y) => {
    const i = y * width + x;
    if (!outside[i] && labels[i] !== largest) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < width; x++) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    push(0, y);
    push(width - 1, y);
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % width;
    const y = (i - x) / width;
    if (x > 0) push(x - 1, y);
    if (x < width - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < height - 1) push(x, y + 1);
  }

  const keep = components.map((c, i) => {
    if (i === largest) return true;
    const inside = !outside[Math.round(c.cy) * width + Math.round(c.cx)];
    return inside && c.size >= 30;
  });
  const result = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) if (labels[i] >= 0 && keep[labels[i]]) result[i] = 1;
  return result;
}

/**
 * Isole le repère : le contour de l'Afrique (trait vert fin) est retiré, le corps vert, l'anneau doré
 * et les couverts sont conservés. Retourne les pixels RVB et un masque d'opacité (0 à 255).
 */
async function extractPin() {
  const { data, width, height } = await readRegion(BOXES.pin);
  const count = width * height;
  const green = new Uint8Array(count);
  const nonWhite = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    green[i] = g > r + 8 && g >= b && lum(r, g, b) < 150 ? 1 : 0;
    nonWhite[i] = lum(r, g, b) < 238 ? 1 : 0;
  }
  // Ouverture (érosion puis dilatation) : supprime les traits plus fins que le noyau, c'est-à-dire
  // le contour de l'Afrique (environ 6 px), et garde le corps du repère. Une dilatation de 3 px
  // récupère l'extrémité effilée du repère.
  const opened = morph(morph(green, width, height, 4, 'erode'), width, height, 4, 'dilate');
  const bodyZone = morph(opened, width, height, 3, 'dilate');
  const candidate = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const isContour = green[i] === 1 && bodyZone[i] === 0;
    candidate[i] = nonWhite[i] === 1 && !isContour ? 1 : 0;
  }
  // Retire les fragments isolés du contour : on garde le plus grand élément (le repère) et tout
  // élément situé à l'intérieur de sa silhouette (les couverts), et on écarte le reste.
  const kept = keepPinComponents(candidate, width, height);
  const alpha = new Uint8Array(count);
  for (let i = 0; i < count; i++) alpha[i] = kept[i] ? 255 : 0;
  // Adoucit légèrement les bords du masque (un pixel) pour éviter l'effet d'escalier.
  const soft = await sharp(Buffer.from(alpha), { raw: { width, height, channels: 1 } })
    .blur(0.8)
    .extractChannel(0) // sharp renvoie 3 canaux identiques après un flou : on n'en garde qu'un
    .raw()
    .toBuffer();
  if (soft.length !== count) throw new Error('Masque du repère : taille inattendue');
  return { rgb: data, alpha: soft, width, height };
}

/** Image RVBA du repère, recadrée sur son contenu, avec une marge. */
async function pinRgba(margin = 6) {
  const { rgb, alpha, width, height } = await extractPin();
  const rgba = Buffer.alloc(width * height * 4);
  let minX = width,
    minY = height,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      rgba[i * 4] = rgb[i * 3];
      rgba[i * 4 + 1] = rgb[i * 3 + 1];
      rgba[i * 4 + 2] = rgb[i * 3 + 2];
      rgba[i * 4 + 3] = alpha[i];
      if (alpha[i] > 40) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const left = Math.max(0, minX - margin);
  const top = Math.max(0, minY - margin);
  const cropW = Math.min(width, maxX + margin + 1) - left;
  const cropH = Math.min(height, maxY + margin + 1) - top;
  return sharp(rgba, { raw: { width, height, channels: 4 } }).extract({
    left,
    top,
    width: cropW,
    height: cropH,
  });
}

const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

/** Les trois variantes colorées en mémoire, avant codage, plus les tampons sources. */
async function composeVariants() {
  // Logo complet : simple recadrage, redimensionné.
  const full = sharp(SOURCE)
    .extract(BOXES.full)
    .resize({ width: SETTINGS.full.width, kernel: 'lanczos3' });

  // Icône : repère sans le contour, sur fond blanc.
  const pin = await pinRgba();
  const pinOnWhite = pin.clone().flatten({ background: WHITE });
  const iconBuffer = await pinOnWhite
    .resize({ height: SETTINGS.icon.height, kernel: 'lanczos3' })
    .png()
    .toBuffer();

  // Horizontale : icône à gauche, logotype à droite, centré verticalement.
  const h = SETTINGS.horizontal;
  const iconSmall = await sharp(await pinOnWhite.png().toBuffer())
    .resize({ height: h.height, kernel: 'lanczos3' })
    .png()
    .toBuffer();
  const iconMeta = await sharp(iconSmall).metadata();
  const wordmark = await sharp(SOURCE)
    .extract(BOXES.wordmark)
    .resize({ height: h.wordmarkHeight, kernel: 'lanczos3' })
    .png()
    .toBuffer();
  const wordMeta = await sharp(wordmark).metadata();
  const canvasWidth = iconMeta.width + h.gap + wordMeta.width;
  const horizontal = sharp({
    create: { width: canvasWidth, height: h.height, channels: 3, background: WHITE },
  }).composite([
    { input: iconSmall, left: 0, top: 0 },
    {
      input: wordmark,
      left: iconMeta.width + h.gap,
      top: Math.round((h.height - wordMeta.height) / 2),
    },
  ]);

  return { full, icon: sharp(iconBuffer), horizontal, pin };
}

/** Variante monochrome blanche transparente : l'opacité suit la densité du logo sur fond blanc. */
async function whiteFromHorizontal(horizontalPng) {
  const { data, info } = await sharp(horizontalPng)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0; i < info.width * info.height; i++) {
    const distance = 255 - Math.min(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]);
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 255;
    rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(((distance - 10) / 50) * 255)));
  }
  return sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } });
}

const webp = (image, quality, extra = {}) =>
  image.webp({ quality, effort: 6, smartSubsample: true, ...extra }).toBuffer();

/** Calcule tous les fichiers à produire : { chemin relatif: Buffer }. */
export async function buildAll() {
  const out = {};
  const variants = await composeVariants();

  out['src/components/brand/assets/logo-full.webp'] = await webp(
    variants.full,
    SETTINGS.full.quality,
  );
  out['src/components/brand/assets/logo-icon.webp'] = await webp(
    variants.icon,
    SETTINGS.icon.quality,
  );
  const horizontalPng = await variants.horizontal.png().toBuffer();
  out['src/components/brand/assets/logo-horizontal.webp'] = await webp(
    sharp(horizontalPng),
    SETTINGS.horizontal.quality,
  );
  const white = await whiteFromHorizontal(horizontalPng);
  out['src/components/brand/assets/logo-white.webp'] = await webp(white, SETTINGS.white.quality, {
    alphaQuality: SETTINGS.white.alphaQuality,
  });

  // Icônes : le repère avec transparence (favicon) ou sur fond blanc (Apple, PWA).
  const pin = variants.pin;
  const square = async (size, { background, scale = 0.86 }) => {
    const inner = Math.round(size * scale);
    const resized = await pin
      .clone()
      .resize({ width: inner, height: inner, fit: 'inside', kernel: 'lanczos3' })
      .png()
      .toBuffer();
    return sharp({ create: { width: size, height: size, channels: 4, background } })
      .composite([{ input: resized, gravity: 'centre' }])
      .png({ palette: true, quality: 90, effort: 10, compressionLevel: 9 })
      .toBuffer();
  };
  const transparent = { r: 255, g: 255, b: 255, alpha: 0 };
  out['src/app/icon.png'] = await square(64, { background: transparent, scale: 0.94 });
  out['src/app/apple-icon.png'] = await square(180, { background: WHITE, scale: 0.78 });
  out['public/icons/icon-192.png'] = await square(192, { background: WHITE, scale: 0.8 });
  out['public/icons/icon-512.png'] = await square(512, { background: WHITE, scale: 0.8 });
  // Icône masquable : fond plein et repère dans la zone de sécurité centrale (60 % du côté).
  out['public/icons/icon-maskable-512.png'] = await square(512, { background: WHITE, scale: 0.6 });

  // Image Open Graph par défaut : logo complet centré sur fond blanc, filet or en bas.
  const fullForOg = await sharp(SOURCE)
    .extract(BOXES.full)
    .resize({ height: 470, kernel: 'lanczos3' })
    .png()
    .toBuffer();
  const ogMeta = await sharp(fullForOg).metadata();
  const [gr, gg, gb] = hexToRgb('#D1B87D'); // or 500 (jeton --color-gold-500)
  const rule = await sharp({
    create: { width: 1200, height: 8, channels: 3, background: { r: gr, g: gg, b: gb } },
  })
    .png()
    .toBuffer();
  out['src/app/opengraph-image.jpg'] = await sharp({
    create: { width: 1200, height: 630, channels: 3, background: WHITE },
  })
    .composite([
      { input: fullForOg, left: Math.round((1200 - ogMeta.width) / 2), top: 60 },
      { input: rule, left: 0, top: 622 },
    ])
    .jpeg({ quality: 86, mozjpeg: true, chromaSubsampling: '4:2:0' })
    .toBuffer();

  return out;
}

/** Les quatre variantes du logo décodées en RVBA, pour les comparer à des références. */
export async function decodeRgba(bufferOrPath) {
  const { data, info } = await sharp(bufferOrPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * Compare deux images RVBA de même taille, posées sur fond blanc :
 * écart moyen par canal (0 à 255) et part des pixels dont un canal diffère de plus de `threshold`.
 */
export function compareImages(a, b, threshold = 24) {
  if (a.width !== b.width || a.height !== b.height) {
    return { sameSize: false, meanAbs: Infinity, ratioOver: 1 };
  }
  let sum = 0;
  let over = 0;
  const pixels = a.width * a.height;
  for (let i = 0; i < pixels; i++) {
    const alphaA = a.data[i * 4 + 3] / 255;
    const alphaB = b.data[i * 4 + 3] / 255;
    let worst = 0;
    for (let c = 0; c < 3; c++) {
      const va = a.data[i * 4 + c] * alphaA + 255 * (1 - alphaA);
      const vb = b.data[i * 4 + c] * alphaB + 255 * (1 - alphaB);
      const d = Math.abs(va - vb);
      sum += d;
      worst = Math.max(worst, d);
    }
    if (worst > threshold) over++;
  }
  return { sameSize: true, meanAbs: sum / (pixels * 3), ratioOver: over / pixels };
}

function write(relativePath, buffer) {
  const file = join(root, relativePath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, buffer);
}

async function main() {
  const args = process.argv.slice(2);
  const files = await buildAll();

  if (args.includes('--check')) {
    let failures = 0;
    for (const [relativePath, buffer] of Object.entries(files)) {
      const file = join(root, relativePath);
      if (!existsSync(file)) {
        console.error(`ABSENT   ${relativePath}`);
        failures++;
        continue;
      }
      const diff = compareImages(await decodeRgba(buffer), await decodeRgba(file));
      const ok = diff.sameSize && diff.meanAbs <= 1 && diff.ratioOver <= 0.005;
      console.log(
        `${ok ? 'OK      ' : 'ÉCART   '} ${relativePath} (écart moyen ${diff.meanAbs.toFixed(3)}, pixels différents ${(diff.ratioOver * 100).toFixed(3)} %)`,
      );
      if (!ok) failures++;
    }
    process.exit(failures ? 1 : 0);
  }

  for (const [relativePath, buffer] of Object.entries(files)) {
    write(relativePath, buffer);
    console.log(`${relativePath} : ${(buffer.length / 1024).toFixed(1)} Ko`);
  }

  if (args.includes('--update-golden')) {
    for (const name of ['logo-full', 'logo-icon', 'logo-horizontal', 'logo-white']) {
      const lossless = await sharp(files[`src/components/brand/assets/${name}.webp`])
        .webp({ lossless: true, effort: 6 })
        .toBuffer();
      write(`src/components/brand/__tests__/golden/${name}.webp`, lossless);
      console.log(`golden ${name} : ${(lossless.length / 1024).toFixed(1)} Ko`);
    }
  }

  if (args.includes('--fidelity')) await writeFidelity(files);
}

/** Rendu côte à côte (référence, variante, différence amplifiée) et écarts chiffrés. */
async function writeFidelity(files) {
  const panels = [];
  const report = [];
  const reference = { full: BOXES.full, wordmark: BOXES.wordmark };
  const full = await decodeRgba(files['src/components/brand/assets/logo-full.webp']);
  const ref = await decodeRgba(
    await sharp(SOURCE)
      .extract(reference.full)
      .resize({ width: full.width, height: full.height, kernel: 'lanczos3' })
      .png()
      .toBuffer(),
  );
  const diff = compareImages(full, ref);
  report.push({ variante: 'logo-full', ...diff });
  const amplified = Buffer.alloc(full.width * full.height * 3);
  for (let i = 0; i < full.width * full.height; i++) {
    for (let c = 0; c < 3; c++)
      amplified[i * 3 + c] =
        255 - Math.min(255, Math.abs(full.data[i * 4 + c] - ref.data[i * 4 + c]) * 8);
  }
  panels.push(
    await sharp(
      await sharp(SOURCE)
        .extract(reference.full)
        .resize({ width: full.width, height: full.height })
        .png()
        .toBuffer(),
    )
      .jpeg({ quality: 85 })
      .toBuffer(),
    await sharp(files['src/components/brand/assets/logo-full.webp'])
      .flatten({ background: WHITE })
      .jpeg({ quality: 85 })
      .toBuffer(),
    await sharp(amplified, { raw: { width: full.width, height: full.height, channels: 3 } })
      .jpeg({ quality: 85 })
      .toBuffer(),
  );
  const montage = await sharp({
    create: { width: full.width * 3 + 20, height: full.height, channels: 3, background: WHITE },
  })
    .composite(panels.map((input, i) => ({ input, left: i * (full.width + 10), top: 0 })))
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  write('docs/brand/fidelite-logo.jpg', montage);
  console.log(`docs/brand/fidelite-logo.jpg : ${(montage.length / 1024).toFixed(1)} Ko`);
  console.table(
    report.map((r) => ({
      variante: r.variante,
      'écart moyen (0-255)': r.meanAbs.toFixed(2),
      'pixels > 24': `${(r.ratioOver * 100).toFixed(2)} %`,
    })),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

// Utilisé par les tests pour connaître les tailles de fichier et les chemins.
export const ASSET_DIRECTORY = ASSETS;
export const GOLDEN_DIRECTORY = GOLDEN;
export function fileSize(relativePath) {
  return statSync(join(root, relativePath)).size;
}
export function readFile(relativePath) {
  return readFileSync(join(root, relativePath));
}
