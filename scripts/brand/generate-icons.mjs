#!/usr/bin/env node
/**
 * Génère src/components/ui/icon-data.ts à partir de fichiers SVG de deux sources vérifiées :
 *  - Lucide (paquet npm « lucide-static », licence ISC) pour les pictogrammes génériques ;
 *  - Simple Icons (paquet npm « simple-icons », licence CC0-1.0) pour le pictogramme WhatsApp.
 *
 * Ces paquets ne sont PAS des dépendances du projet : on n'en copie que quelques tracés SVG, écrits
 * ensuite dans le code (aucun SVG chargé depuis l'extérieur à l'exécution).
 *
 * Usage :
 *   npm pack lucide-static simple-icons        (dans un dossier temporaire)
 *   node scripts/brand/generate-icons.mjs --lucide <dossier>/package/icons --simple <dossier>/package/icons
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Nom de l'icône dans Nearesto → fichier source, avec son style (trait ou remplissage). */
const ICONS = {
  whatsapp: { source: 'simple', file: 'whatsapp', style: 'fill' },
  phone: { source: 'lucide', file: 'phone' },
  location: { source: 'lucide', file: 'map-pin' },
  menu: { source: 'lucide', file: 'menu' },
  restaurant: { source: 'lucide', file: 'chef-hat' },
  cutlery: { source: 'lucide', file: 'utensils' },
  clock: { source: 'lucide', file: 'clock' },
  basket: { source: 'lucide', file: 'shopping-basket' },
  user: { source: 'lucide', file: 'user' },
  mail: { source: 'lucide', file: 'mail' },
  lock: { source: 'lucide', file: 'lock' },
  logout: { source: 'lucide', file: 'log-out', directional: true },
  settings: { source: 'lucide', file: 'settings' },
  alert: { source: 'lucide', file: 'triangle-alert' },
  success: { source: 'lucide', file: 'circle-check' },
  error: { source: 'lucide', file: 'circle-x' },
  help: { source: 'lucide', file: 'circle-help' },
  info: { source: 'lucide', file: 'info' },
  arrowBack: { source: 'lucide', file: 'arrow-left', directional: true },
  arrowForward: { source: 'lucide', file: 'arrow-right', directional: true },
  chevronDown: { source: 'lucide', file: 'chevron-down' },
  close: { source: 'lucide', file: 'x' },
  check: { source: 'lucide', file: 'check' },
  eye: { source: 'lucide', file: 'eye' },
  eyeOff: { source: 'lucide', file: 'eye-off' },
  plus: { source: 'lucide', file: 'plus' },
  spinner: { source: 'lucide', file: 'loader-circle' },
  // Menus (prompt 15) : un pictogramme par service de repas, et les commandes de la gestion des menus.
  coffee: { source: 'lucide', file: 'coffee' },
  sun: { source: 'lucide', file: 'sun' },
  cookie: { source: 'lucide', file: 'cookie' },
  moon: { source: 'lucide', file: 'moon' },
  sunrise: { source: 'lucide', file: 'sunrise' },
  trash: { source: 'lucide', file: 'trash-2' },
  camera: { source: 'lucide', file: 'camera' },
  pencil: { source: 'lucide', file: 'pencil' },
  arrowUp: { source: 'lucide', file: 'arrow-up' },
  arrowDown: { source: 'lucide', file: 'arrow-down' },
  // Recherche (prompt 16) : la loupe, et la position de l'appareil (« autour de moi »).
  search: { source: 'lucide', file: 'search' },
  locate: { source: 'lucide', file: 'locate-fixed' },
  // Application installable (prompt 25) : « mettre à jour » et « installer ». Tracés propres au projet, écrits ici (aucun
  // fichier à récupérer).
  refresh: {
    source: 'own',
    shapes: [
      ['path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }],
      ['path', { d: 'M21 3v6h-6' }],
    ],
  },
  download: {
    source: 'own',
    shapes: [
      ['path', { d: 'M12 3v12' }],
      ['path', { d: 'm7 10 5 5 5-5' }],
      ['path', { d: 'M5 21h14' }],
    ],
  },
  // Pages publiques (prompt 17) : l'absence de connexion.
  wifiOff: { source: 'lucide', file: 'wifi-off' },
  // Abonnements et paiements (prompt 18) : payer, et attendre la confirmation.
  creditCard: { source: 'lucide', file: 'credit-card' },
  hourglass: { source: 'lucide', file: 'hourglass' },
  // Notifications (prompt 19) : la cloche du centre de notifications.
  bell: { source: 'lucide', file: 'bell' },
};

function parseShapes(svg) {
  const shapes = [];
  for (const match of svg.matchAll(
    /<(path|circle|line|polyline|polygon|rect|ellipse)\b([^>]*?)\/?>/g,
  )) {
    const attrs = {};
    for (const attr of match[2].matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) {
      if (attr[1] === 'class' || attr[1] === 'key') continue;
      attrs[attr[1]] = attr[2];
    }
    shapes.push([match[1], attrs]);
  }
  if (shapes.length === 0) throw new Error('Aucun tracé trouvé dans le SVG');
  return shapes;
}

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  if (index < 0 || !args[index + 1]) throw new Error(`Option manquante : ${name}`);
  return resolve(args[index + 1]);
};
const directories = { lucide: option('--lucide'), simple: option('--simple') };

const entries = Object.entries(ICONS).map(([name, spec]) => {
  const shapes =
    spec.source === 'own'
      ? spec.shapes
      : parseShapes(readFileSync(join(directories[spec.source], `${spec.file}.svg`), 'utf8'));
  return {
    name,
    style: spec.style ?? 'stroke',
    directional: spec.directional ?? false,
    shapes,
  };
});

const literal = (value) => JSON.stringify(value).replace(/"/g, "'");
const body = entries
  .map(
    (e) => `  ${e.name}: {
    style: '${e.style}',
    directional: ${e.directional},
    shapes: [
${e.shapes.map(([tag, attrs]) => `      ['${tag}', ${literal(attrs)}],`).join('\n')}
    ],
  },`,
  )
  .join('\n');

const output = `// Fichier généré par scripts/brand/generate-icons.mjs : ne pas modifier à la main.
//
// Tracés SVG internes (grille de 24 px). Sources :
//  - Lucide (https://lucide.dev), licence ISC, Copyright (c) 2026 Lucide Icons and Contributors.
//    Permission d'utiliser, de copier, de modifier et de distribuer ce logiciel, avec ou sans frais,
//    à condition que l'avis de droit d'auteur ci-dessus et cet avis de permission figurent dans
//    toutes les copies. Le logiciel est fourni « tel quel », sans aucune garantie.
//  - Simple Icons (https://simpleicons.org), licence CC0-1.0, pour le pictogramme WhatsApp.
//    « WhatsApp » est une marque de son propriétaire : le pictogramme n'est utilisé que pour
//    désigner le contact WhatsApp d'un restaurant.
// Versions utilisées : lucide-static 1.76.0 et simple-icons 16.38.0.
// « refresh » et « download » sont des tracés propres au projet (écrits dans le générateur).

export type ShapeTag = 'path' | 'circle' | 'line' | 'polyline' | 'polygon' | 'rect' | 'ellipse';
export type Shape = readonly [ShapeTag, Readonly<Record<string, string>>];

export type IconDefinition = {
  /** « stroke » : tracé de 2 px sans remplissage ; « fill » : forme pleine. */
  readonly style: 'stroke' | 'fill';
  /** Icône qui indique une direction : elle est inversée dans les langues écrites de droite à gauche. */
  readonly directional: boolean;
  readonly shapes: readonly Shape[];
};

export const iconData = {
${body}
} as const satisfies Record<string, IconDefinition>;

export type IconName = keyof typeof iconData;
`;

writeFileSync(join(root, 'src', 'components', 'ui', 'icon-data.ts'), output);
console.log(
  `src/components/ui/icon-data.ts : ${entries.length} icônes, ${(output.length / 1024).toFixed(1)} Ko`,
);
