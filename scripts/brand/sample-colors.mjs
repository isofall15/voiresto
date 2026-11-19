#!/usr/bin/env node
/**
 * Mesure par échantillonnage les couleurs de la charte (docs/brand/charte-graphique.jpg).
 *
 * Les fichiers .ai, .pdf et .svg de docs/brand/source/ ne contiennent aucun tracé vectoriel (une seule
 * image raster intégrée) : cette mesure est donc la source des couleurs (voir docs/brand/charte.md).
 *
 * Pour chaque zone, on retient la couleur médiane des pixels « plats » (hors anti-crénelage) :
 *  - zones unies (lettres, trait, fond) : médiane des pixels les plus francs ;
 *  - dégradés (repère vert, anneau doré, couverts) : trois zones, sombre (10e centile de luminance),
 *    moyenne (50e) et claire (90e).
 * Chaque mesure est comparée à la valeur de départ par la distance ΔE 2000 : sous 6, on conserve la
 * valeur de départ ; sinon on retient la valeur mesurée.
 *
 * Usage : node scripts/brand/sample-colors.mjs [--image <fichier>] [--overlay <sortie.png>] [--json]
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { deltaE2000Hex, rgbToHex } from './lib/color.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_IMAGE = join(root, 'docs', 'brand', 'charte-graphique.jpg');

/** Écart maximal, par canal, entre un pixel et ses voisins pour le considérer comme « intérieur ». */
const MAX_LOCAL_DIFFERENCE = 14;

/** Seuil de décision de la charte : sous 6, la valeur de départ est conservée. */
export const DELTA_E_THRESHOLD = 6;

/** Valeurs de départ, estimées visuellement (prompt P04). */
export const STARTING_VALUES = {
  greenPrimary: '#0F6B4A', // contour de l'Afrique, corps du repère
  greenLogotype: '#0B4D36', // lettres « nearesto »
  goldMain: '#C9A24B', // anneau, couverts
  goldLight: '#E0C676', // reflets
  goldSignature: '#B8963F', // signature (non utilisée dans l'interface)
  background: '#FFFFFF',
};

const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const isGreen = ([r, g, b]) => g > r + 8 && g >= b;
const isGold = ([r, g, b]) => r > g && g > b && r - b > 45;

/**
 * Zones mesurées, en pixels de l'image 1 024 × 1 024 (repère choisi sur la charte).
 * `pixel` retient les pixels de la zone ; `stat` indique comment résumer (voir plus bas).
 */
export const ZONES = [
  {
    id: 'wordmark',
    label: 'Lettres du logotype « nearesto »',
    box: [225, 705, 800, 795],
    pixel: (p) => isGreen(p) && luminance(p) < 110,
    stat: { kind: 'flat' },
    compareTo: ['greenLogotype'],
  },
  {
    id: 'africa',
    label: "Trait du contour de l'Afrique",
    box: [296, 200, 722, 685],
    exclude: [[418, 238, 655, 575]],
    pixel: (p) => isGreen(p) && luminance(p) < 120,
    stat: { kind: 'flat' },
    compareTo: ['greenPrimary'],
  },
  {
    id: 'pin-green',
    label: 'Corps du repère (vert)',
    box: [440, 300, 640, 575],
    pixel: (p) => isGreen(p),
    stat: { kind: 'gradient' },
    compareTo: { mid: 'greenPrimary' },
  },
  {
    id: 'ring-gold',
    label: 'Anneau doré',
    box: [425, 238, 655, 420],
    pixel: (p) => isGold(p),
    stat: { kind: 'gradient' },
    compareTo: { mid: 'goldMain', light: 'goldLight' },
  },
  {
    id: 'cutlery',
    label: 'Couverts dorés',
    box: [495, 312, 575, 420],
    pixel: (p) => isGold(p),
    stat: { kind: 'gradient' },
    compareTo: { mid: 'goldMain' },
  },
  {
    id: 'signature',
    label: 'Lettres de la signature (non utilisée dans l’interface)',
    box: [225, 808, 800, 840],
    pixel: (p) => isGold(p) && luminance(p) < 215,
    stat: { kind: 'flat' },
    compareTo: ['goldSignature'],
  },
  {
    id: 'frame',
    label: 'Trait du cadre (ne fait pas partie du logo)',
    box: [200, 139, 820, 152],
    pixel: (p) => isGold(p) && luminance(p) < 225,
    stat: { kind: 'flat' },
    compareTo: [],
  },
  {
    id: 'background',
    label: 'Fond à l’intérieur du cadre',
    box: [180, 170, 290, 280],
    pixel: () => true,
    stat: { kind: 'flat' },
    compareTo: ['background'],
  },
];

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const medianColor = (pixels) => [0, 1, 2].map((channel) => median(pixels.map((p) => p[channel])));

/** Lit l'image en RVB brut, sans gestion de couleur : les valeurs mesurées sont celles du fichier. */
async function readPixels(imagePath) {
  const { data, info } = await sharp(imagePath)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function collect(image, zone) {
  const [x0, y0, x1, y1] = zone.box;
  const inExcluded = (x, y) =>
    (zone.exclude ?? []).some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
  const at = (x, y) => {
    const i = (y * image.width + x) * 3;
    return [image.data[i], image.data[i + 1], image.data[i + 2]];
  };
  const selected = (x, y) =>
    x >= x0 && x <= x1 && y >= y0 && y <= y1 && !inExcluded(x, y) && zone.pixel(at(x, y));
  // Pixel « intérieur » : lui et ses 8 voisins appartiennent à la zone et ont une couleur voisine.
  // Cela écarte les bords adoucis par l'anti-crénelage et le bruit de compression du JPEG.
  const isInterior = (x, y) => {
    const center = at(x, y);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!selected(x + dx, y + dy)) return false;
        const p = at(x + dx, y + dy);
        if (Math.max(...p.map((value, k) => Math.abs(value - center[k]))) > MAX_LOCAL_DIFFERENCE)
          return false;
      }
    }
    return true;
  };
  const pixels = [];
  const positions = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (selected(x, y) && isInterior(x, y)) {
        pixels.push(at(x, y));
        positions.push([x, y]);
      }
    }
  }
  return { pixels, positions };
}

/** Résume les pixels d'une zone : une couleur médiane, ou trois (sombre, moyenne, claire). */
function summarize(zone, pixels) {
  if (pixels.length < 30) return { count: pixels.length, error: 'trop peu de pixels dans la zone' };
  const byLuminance = [...pixels].sort((a, b) => luminance(a) - luminance(b));
  if (zone.stat.kind === 'flat') {
    return { count: pixels.length, median: rgbToHex(medianColor(pixels)) };
  }
  const band = (from, to) => {
    const slice = byLuminance.slice(
      Math.floor(byLuminance.length * from),
      Math.ceil(byLuminance.length * to),
    );
    return rgbToHex(medianColor(slice));
  };
  return {
    count: pixels.length,
    dark: band(0.05, 0.15),
    mid: band(0.45, 0.55),
    light: band(0.85, 0.95),
  };
}

/** Mesure toutes les zones et compare chaque mesure à sa valeur de départ. */
export async function sampleColors(imagePath = DEFAULT_IMAGE) {
  const image = await readPixels(imagePath);
  const results = ZONES.map((zone) => {
    const { pixels, positions } = collect(image, zone);
    const summary = summarize(zone, pixels);
    const comparisons = [];
    const targets = Array.isArray(zone.compareTo)
      ? zone.compareTo.map((name) => ({ part: 'median', name }))
      : Object.entries(zone.compareTo).map(([part, name]) => ({ part, name }));
    for (const { part, name } of targets) {
      const measured = summary[part];
      if (!measured) continue;
      const start = STARTING_VALUES[name];
      const deltaE = deltaE2000Hex(measured, start);
      comparisons.push({
        part,
        reference: name,
        start,
        measured,
        deltaE: Number(deltaE.toFixed(2)),
        decision: deltaE < DELTA_E_THRESHOLD ? 'départ conservé' : 'mesure retenue',
      });
    }
    return { id: zone.id, label: zone.label, box: zone.box, ...summary, comparisons, positions };
  });
  return { image: imagePath, width: image.width, height: image.height, results };
}

/** Image de contrôle : cadres des zones et pixels retenus teintés en magenta. */
async function writeOverlay(imagePath, report, outputPath) {
  const { data, info } = await sharp(imagePath)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = Buffer.from(data);
  const paint = (x, y, [r, g, b]) => {
    const i = (y * info.width + x) * 3;
    pixels[i] = r;
    pixels[i + 1] = g;
    pixels[i + 2] = b;
  };
  for (const result of report.results) {
    for (const [x, y] of result.positions) paint(x, y, [255, 0, 200]);
    const [x0, y0, x1, y1] = result.box;
    for (let x = x0; x <= x1; x++) {
      paint(x, y0, [0, 120, 255]);
      paint(x, y1, [0, 120, 255]);
    }
    for (let y = y0; y <= y1; y++) {
      paint(x0, y, [0, 120, 255]);
      paint(x1, y, [0, 120, 255]);
    }
  }
  await sharp(pixels, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png()
    .toFile(outputPath);
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const report = await sampleColors(option('--image') ?? DEFAULT_IMAGE);

  const overlay = option('--overlay');
  if (overlay) await writeOverlay(report.image, report, resolve(overlay));

  const printable = report.results.map((result) =>
    Object.fromEntries(Object.entries(result).filter(([key]) => key !== 'positions')),
  );
  if (args.includes('--json')) {
    console.log(JSON.stringify({ ...report, results: printable }, null, 2));
    return;
  }
  console.log(`Image : ${report.image} (${report.width} × ${report.height})`);
  for (const r of printable) {
    console.log(`\n${r.label} [${r.id}] : ${r.count} pixels retenus`);
    if (r.error) console.log(`  ${r.error}`);
    else if (r.median) console.log(`  médiane : ${r.median}`);
    else console.log(`  sombre ${r.dark} | moyenne ${r.mid} | claire ${r.light}`);
    for (const c of r.comparisons) {
      console.log(
        `  ${c.reference} (${c.part}) : départ ${c.start}, mesure ${c.measured}, ΔE 2000 = ${c.deltaE} → ${c.decision}`,
      );
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
