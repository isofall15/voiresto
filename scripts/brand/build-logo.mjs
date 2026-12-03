#!/usr/bin/env node
/**
 * Génère, de façon reproductible, les variantes du logo et les icônes de l'application à partir de
 * docs/brand/source/logo-voiresto.webp.
 *
 * Le logo fourni (docs/brand/source/charte-graphique.pdf) ne contient aucun tracé vectoriel : son seul
 * contenu est une image raster de 1 254 × 1 254 px avec un masque de transparence. La source ci-dessus
 * en est la copie exacte, sans perte. Les variantes sont donc des WebP raster : voir docs/brand/charte.md.
 *
 * Le logo se découpe en trois groupes de formes (séparées par de la transparence) : le dessin (Afrique,
 * repère, cloche), le nom « Voiresto » (avec la toque) et les slogans. Les slogans ne figurent dans aucune
 * variante : ils sont écrits en texte, traduits, sur la page d'accueil.
 *
 * Variantes produites dans src/components/brand/assets/ :
 *  - logo-full.webp        dessin et nom, à leur place d'origine ;
 *  - logo-icon.webp        dessin seul ;
 *  - logo-horizontal.webp  dessin et nom côte à côte (en-tête) ;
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
const SOURCE = join(root, 'docs', 'brand', 'source', 'logo-voiresto.webp');
const ASSETS = join(root, 'src', 'components', 'brand', 'assets');
const GOLDEN = join(root, 'src', 'components', 'brand', '__tests__', 'golden');

/** Hauteurs (pixels de la source) qui séparent les trois groupes : une forme est classée par son bord haut. */
export const LAYOUT = {
  /** Une forme qui commence au-dessus appartient au dessin ; au-dessous, au nom. */
  wordmarkTop: 590,
  /** Une forme qui commence à partir d'ici appartient aux slogans (écartés). */
  sloganTop: 950,
};

/** Paramètres de codage et plafonds de poids, en octets (documentés dans docs/brand/charte.md). */
export const SETTINGS = {
  full: { width: 360, quality: 80, maxBytes: 15 * 1024 },
  icon: { height: 240, quality: 76, maxBytes: 12 * 1024 },
  horizontal: { height: 120, wordmarkHeight: 80, gap: 10, quality: 82, maxBytes: 12 * 1024 },
  white: { quality: 80, alphaQuality: 80, maxBytes: 8 * 1024 },
};

/** Transparence à partir de laquelle un pixel fait partie d'une forme (le reste est son bord adouci). */
const SHAPE_ALPHA = 40;
/** Largeur, en pixels de la source, du bord adouci conservé autour d'une forme. */
const EDGE = 4;

const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
const TRANSPARENT = { r: 255, g: 255, b: 255, alpha: 0 };

/** Composantes connexes (8 voisins) des pixels opaques : étiquette de chaque pixel et bord haut de chaque forme. */
function labelShapes(data, width, height) {
  const labels = new Int32Array(width * height).fill(-1);
  const tops = [];
  for (let start = 0; start < width * height; start++) {
    if (data[start * 4 + 3] <= SHAPE_ALPHA || labels[start] !== -1) continue;
    const id = tops.length;
    const stack = [start];
    labels[start] = id;
    // Le balayage va de haut en bas : le premier pixel d'une forme est sur sa ligne la plus haute.
    tops.push(Math.floor(start / width));
    while (stack.length) {
      const index = stack.pop();
      const x = index % width;
      const y = (index - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (labels[next] === -1 && data[next * 4 + 3] > SHAPE_ALPHA) {
            labels[next] = id;
            stack.push(next);
          }
        }
      }
    }
  }
  return { labels, tops };
}

/** Lit la source et attribue chaque pixel de forme à son groupe : 1 dessin, 2 nom, 3 slogans. */
async function readSource() {
  const { data, info } = await sharp(SOURCE)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const { labels, tops } = labelShapes(data, width, height);
  const kinds = tops.map((top) =>
    top >= LAYOUT.sloganTop ? 3 : top >= LAYOUT.wordmarkTop ? 2 : 1,
  );
  const groups = new Uint8Array(width * height);
  for (let i = 0; i < groups.length; i++) if (labels[i] >= 0) groups[i] = kinds[labels[i]];
  return { data, groups, width, height };
}

/**
 * Extrait un ou plusieurs groupes : les pixels du groupe et leur bord adouci, sans les formes voisines,
 * recadrés sur leur contenu avec la même marge. Aucune couleur n'est retouchée.
 */
function extractGroups(source, wanted) {
  const { data, groups, width, height } = source;
  const near = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!wanted.includes(groups[y * width + x])) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (let dy = -EDGE; dy <= EDGE; dy++) {
        for (let dx = -EDGE; dx <= EDGE; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height) near[ny * width + nx] = 1;
        }
      }
    }
  }
  if (maxX < 0) throw new Error(`Groupe introuvable dans la source du logo : ${wanted.join(', ')}`);
  const left = Math.max(0, minX - EDGE);
  const top = Math.max(0, minY - EDGE);
  const cropWidth = Math.min(width, maxX + EDGE + 1) - left;
  const cropHeight = Math.min(height, maxY + EDGE + 1) - top;
  const rgba = Buffer.alloc(cropWidth * cropHeight * 4);
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      const from = (top + y) * width + left + x;
      const foreign = groups[from] !== 0 && !wanted.includes(groups[from]);
      if (!near[from] || foreign) continue;
      data.copy(rgba, (y * cropWidth + x) * 4, from * 4, from * 4 + 4);
    }
  }
  return { data: rgba, width: cropWidth, height: cropHeight };
}

const toImage = ({ data, width, height }) => sharp(data, { raw: { width, height, channels: 4 } });

const resized = (part, options) =>
  toImage(part)
    .resize({ ...options, kernel: 'lanczos3' })
    .png()
    .toBuffer();

/** Les trois variantes colorées en mémoire, avant codage, plus les groupes extraits. */
async function composeVariants() {
  const source = await readSource();
  const full = extractGroups(source, [1, 2]);
  const mark = extractGroups(source, [1]);
  const wordmark = extractGroups(source, [2]);

  // Horizontale : dessin à gauche, nom à droite, centré verticalement.
  const h = SETTINGS.horizontal;
  const markSmall = await resized(mark, { height: h.height });
  const wordSmall = await resized(wordmark, { height: h.wordmarkHeight });
  const markMeta = await sharp(markSmall).metadata();
  const wordMeta = await sharp(wordSmall).metadata();
  const horizontal = await sharp({
    create: {
      width: markMeta.width + h.gap + wordMeta.width,
      height: h.height,
      channels: 4,
      background: TRANSPARENT,
    },
  })
    .composite([
      { input: markSmall, left: 0, top: 0 },
      {
        input: wordSmall,
        left: markMeta.width + h.gap,
        top: Math.round((h.height - wordMeta.height) / 2),
      },
    ])
    .png()
    .toBuffer();

  return {
    full: await resized(full, { width: SETTINGS.full.width }),
    icon: await resized(mark, { height: SETTINGS.icon.height }),
    horizontal,
    parts: { full, mark, wordmark },
  };
}

/**
 * Variante monochrome blanche : les parties vertes et dorées deviennent blanches, les parties blanches
 * du logo (contours, toque, couverts) deviennent transparentes et séparent ainsi les formes.
 */
async function whiteFromHorizontal(horizontalPng) {
  const { data, info } = await sharp(horizontalPng)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0; i < info.width * info.height; i++) {
    const ink = 255 - Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const cover = Math.max(0, Math.min(1, (ink - 40) / 90));
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 255;
    rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = Math.round(data[i * 4 + 3] * cover);
  }
  return sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } });
}

const webp = (image, quality, extra = {}) =>
  image.webp({ quality, effort: 6, smartSubsample: true, ...extra }).toBuffer();

/** Les variantes colorées sont posées sur du blanc : sans transparence à coder, elles sont bien plus légères. */
const onWhite = (png) => sharp(png).flatten({ background: WHITE });

/** Calcule tous les fichiers à produire : { chemin relatif: Buffer }. */
export async function buildAll() {
  const out = {};
  const variants = await composeVariants();

  out['src/components/brand/assets/logo-full.webp'] = await webp(
    onWhite(variants.full),
    SETTINGS.full.quality,
  );
  out['src/components/brand/assets/logo-icon.webp'] = await webp(
    onWhite(variants.icon),
    SETTINGS.icon.quality,
  );
  out['src/components/brand/assets/logo-horizontal.webp'] = await webp(
    onWhite(variants.horizontal),
    SETTINGS.horizontal.quality,
  );
  const white = await whiteFromHorizontal(variants.horizontal);
  out['src/components/brand/assets/logo-white.webp'] = await webp(white, SETTINGS.white.quality, {
    alphaQuality: SETTINGS.white.alphaQuality,
  });

  // Icônes : le dessin avec transparence (favicon) ou sur fond blanc (Apple, PWA).
  const square = async (size, { background, scale, quality = 80 }) => {
    const inner = Math.round(size * scale);
    const drawing = await resized(variants.parts.mark, {
      width: inner,
      height: inner,
      fit: 'inside',
    });
    return sharp({ create: { width: size, height: size, channels: 4, background } })
      .composite([{ input: drawing, gravity: 'centre' }])
      .png({ palette: true, quality, effort: 10, compressionLevel: 9 })
      .toBuffer();
  };
  out['src/app/icon.png'] = await square(64, { background: TRANSPARENT, scale: 1 });
  out['src/app/apple-icon.png'] = await square(180, { background: WHITE, scale: 0.86 });
  out['public/icons/icon-192.png'] = await square(192, { background: WHITE, scale: 0.88 });
  out['public/icons/icon-512.png'] = await square(512, { background: WHITE, scale: 0.88, quality: 68 });
  // Icône masquable : fond plein et dessin dans la zone de sécurité centrale.
  out['public/icons/icon-maskable-512.png'] = await square(512, { background: WHITE, scale: 0.62 });

  // Image Open Graph par défaut : dessin et nom centrés sur fond blanc, filet or en bas.
  const forOg = await resized(variants.parts.full, { height: 540 });
  const ogMeta = await sharp(forOg).metadata();
  const [r, g, b] = hexToRgb('#EAA921'); // or 500 (jeton --color-gold-500)
  const rule = await sharp({
    create: { width: 1200, height: 8, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
  out['src/app/opengraph-image.jpg'] = await sharp({
    create: { width: 1200, height: 630, channels: 3, background: WHITE },
  })
    .composite([
      { input: forOg, left: Math.round((1200 - ogMeta.width) / 2), top: 40 },
      { input: rule, left: 0, top: 622 },
    ])
    .jpeg({ quality: 84, mozjpeg: true, chromaSubsampling: '4:2:0' })
    .toBuffer();

  return out;
}

/** Une image décodée en RVBA, pour la comparer à une référence. */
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

/** La référence du logo complet : les pixels de la source à la taille de la variante, sans codage avec perte. */
export async function referenceFull() {
  const { full } = await composeVariants();
  return decodeRgba(full);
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
  const full = await decodeRgba(files['src/components/brand/assets/logo-full.webp']);
  const reference = await referenceFull();
  const diff = compareImages(full, reference);
  const pixelsOnWhite = (image) =>
    toImage(image).flatten({ background: WHITE }).raw().toBuffer();
  const [a, b] = await Promise.all([pixelsOnWhite(reference), pixelsOnWhite(full)]);
  const amplified = Buffer.alloc(a.length);
  for (let i = 0; i < a.length; i++) amplified[i] = 255 - Math.min(255, Math.abs(a[i] - b[i]) * 8);
  const raw = { width: full.width, height: full.height, channels: 3 };
  const panels = await Promise.all(
    [a, b, amplified].map((pixels) => sharp(pixels, { raw }).png().toBuffer()),
  );
  const montage = await sharp({
    create: { width: full.width * 3 + 20, height: full.height, channels: 3, background: WHITE },
  })
    .composite(panels.map((input, i) => ({ input, left: i * (full.width + 10), top: 0 })))
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  write('docs/brand/fidelite-logo.jpg', montage);
  console.log(`docs/brand/fidelite-logo.jpg : ${(montage.length / 1024).toFixed(1)} Ko`);
  console.table([
    {
      variante: 'logo-full',
      'écart moyen (0-255)': diff.meanAbs.toFixed(2),
      'pixels > 24': `${(diff.ratioOver * 100).toFixed(2)} %`,
    },
  ]);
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
