// Fichier généré par scripts/brand/generate-icons.mjs : ne pas modifier à la main.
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
  whatsapp: {
    style: 'fill',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z',
        },
      ],
    ],
  },
  phone: {
    style: 'stroke',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384',
        },
      ],
    ],
  },
  location: {
    style: 'stroke',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0',
        },
      ],
      ['circle', { cx: '12', cy: '10', r: '3' }],
    ],
  },
  menu: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M4 5h16' }],
      ['path', { d: 'M4 12h16' }],
      ['path', { d: 'M4 19h16' }],
    ],
  },
  restaurant: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M10 11v5' }],
      ['path', { d: 'M14 11v5' }],
      [
        'path',
        {
          d: 'M6 12.65c0-.457-.316-.844-.727-1.041A4 4 0 017.52 4.034a1.53 1.53 0 001.367-.547 4 4 0 016.225 0 1.53 1.53 0 001.367.547 4 4 0 012.248 7.575c-.411.197-.727.584-.727 1.04V19a2 2 0 01-2 2H8a2 2 0 01-2-2z',
        },
      ],
      ['path', { d: 'M6 16h12' }],
    ],
  },
  cutlery: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2' }],
      ['path', { d: 'M7 2v20' }],
      ['path', { d: 'M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7' }],
    ],
  },
  clock: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['circle', { cx: '12', cy: '12', r: '10' }],
      ['path', { d: 'M12 6v6l4 2' }],
    ],
  },
  basket: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'm15 11-1 9' }],
      ['path', { d: 'm19 11-4-7' }],
      ['path', { d: 'M2 11h20' }],
      ['path', { d: 'm3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4' }],
      ['path', { d: 'M4.5 15.5h15' }],
      ['path', { d: 'm5 11 4-7' }],
      ['path', { d: 'm9 11 1 9' }],
    ],
  },
  user: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2' }],
      ['circle', { cx: '12', cy: '7', r: '4' }],
    ],
  },
  mail: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'm22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7' }],
      ['rect', { x: '2', y: '4', width: '20', height: '16', rx: '2' }],
    ],
  },
  lock: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['rect', { width: '18', height: '11', x: '3', y: '11', rx: '2', ry: '2' }],
      ['path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }],
    ],
  },
  logout: {
    style: 'stroke',
    directional: true,
    shapes: [
      ['path', { d: 'm16 17 5-5-5-5' }],
      ['path', { d: 'M21 12H9' }],
      ['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }],
    ],
  },
  settings: {
    style: 'stroke',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915',
        },
      ],
      ['circle', { cx: '12', cy: '12', r: '3' }],
    ],
  },
  alert: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' }],
      ['path', { d: 'M12 9v4' }],
      ['path', { d: 'M12 17h.01' }],
    ],
  },
  success: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['circle', { cx: '12', cy: '12', r: '10' }],
      ['path', { d: 'm16 9-5.5 5.5L8 12' }],
    ],
  },
  error: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['circle', { cx: '12', cy: '12', r: '10' }],
      ['path', { d: 'm15 9-6 6' }],
      ['path', { d: 'm9 9 6 6' }],
    ],
  },
  help: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['circle', { cx: '12', cy: '12', r: '10' }],
      ['path', { d: 'M9 9.5a3 2.5 0 016 0c0 2-2 2-3 3.5' }],
      ['path', { d: 'M12 17h.01' }],
    ],
  },
  info: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['circle', { cx: '12', cy: '12', r: '10' }],
      ['path', { d: 'M12 16v-4' }],
      ['path', { d: 'M12 8h.01' }],
    ],
  },
  arrowBack: {
    style: 'stroke',
    directional: true,
    shapes: [
      ['path', { d: 'm12 19-7-7 7-7' }],
      ['path', { d: 'M19 12H5' }],
    ],
  },
  arrowForward: {
    style: 'stroke',
    directional: true,
    shapes: [
      ['path', { d: 'M5 12h14' }],
      ['path', { d: 'm12 5 7 7-7 7' }],
    ],
  },
  chevronDown: {
    style: 'stroke',
    directional: false,
    shapes: [['path', { d: 'm6 9 6 6 6-6' }]],
  },
  close: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M18 6 6 18' }],
      ['path', { d: 'm6 6 12 12' }],
    ],
  },
  check: {
    style: 'stroke',
    directional: false,
    shapes: [['path', { d: 'M20 6 9 17l-5-5' }]],
  },
  eye: {
    style: 'stroke',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0',
        },
      ],
      ['circle', { cx: '12', cy: '12', r: '3' }],
    ],
  },
  eyeOff: {
    style: 'stroke',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49',
        },
      ],
      ['path', { d: 'M14.084 14.158a3 3 0 0 1-4.242-4.242' }],
      [
        'path',
        {
          d: 'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143',
        },
      ],
      ['path', { d: 'm2 2 20 20' }],
    ],
  },
  plus: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M5 12h14' }],
      ['path', { d: 'M12 5v14' }],
    ],
  },
  spinner: {
    style: 'stroke',
    directional: false,
    shapes: [['path', { d: 'M21 12a9 9 0 1 1-6.219-8.56' }]],
  },
  coffee: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M10 2v2' }],
      ['path', { d: 'M14 2v2' }],
      [
        'path',
        {
          d: 'M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1',
        },
      ],
      ['path', { d: 'M6 2v2' }],
    ],
  },
  sun: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['circle', { cx: '12', cy: '12', r: '4' }],
      ['path', { d: 'M12 2v2' }],
      ['path', { d: 'M12 20v2' }],
      ['path', { d: 'm4.93 4.93 1.41 1.41' }],
      ['path', { d: 'm17.66 17.66 1.41 1.41' }],
      ['path', { d: 'M2 12h2' }],
      ['path', { d: 'M20 12h2' }],
      ['path', { d: 'm6.34 17.66-1.41 1.41' }],
      ['path', { d: 'm19.07 4.93-1.41 1.41' }],
    ],
  },
  cookie: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M11 17h.01' }],
      [
        'path',
        {
          d: 'M11.496 2c.324-.016.558.292.529.615a4 4 0 004.235 4.368.713.713 0 01.758.757 4 4 0 004.366 4.237c.323-.03.63.204.614.527a10 10 0 01-2.915 6.566A1 1 0 114.93 4.918 10 10 0 0111.496 2',
        },
      ],
      ['path', { d: 'M12 12h.01' }],
      ['path', { d: 'M16 16h.01' }],
      ['path', { d: 'M16 3h.01' }],
      ['path', { d: 'M21 4h.01' }],
      ['path', { d: 'M21 8h.01' }],
      ['path', { d: 'M7 14h.01' }],
      ['path', { d: 'M9 8h.01' }],
    ],
  },
  moon: {
    style: 'stroke',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401',
        },
      ],
    ],
  },
  sunrise: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M12 2v8' }],
      ['path', { d: 'm4.93 10.93 1.41 1.41' }],
      ['path', { d: 'M2 18h2' }],
      ['path', { d: 'M20 18h2' }],
      ['path', { d: 'm19.07 10.93-1.41 1.41' }],
      ['path', { d: 'M22 22H2' }],
      ['path', { d: 'm8 6 4-4 4 4' }],
      ['path', { d: 'M16 18a4 4 0 0 0-8 0' }],
    ],
  },
  trash: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M10 11v6' }],
      ['path', { d: 'M14 11v6' }],
      ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }],
      ['path', { d: 'M3 6h18' }],
      ['path', { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }],
    ],
  },
  camera: {
    style: 'stroke',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z',
        },
      ],
      ['circle', { cx: '12', cy: '13', r: '3' }],
    ],
  },
  pencil: {
    style: 'stroke',
    directional: false,
    shapes: [
      [
        'path',
        {
          d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
        },
      ],
      ['path', { d: 'm15 5 4 4' }],
    ],
  },
  arrowUp: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'm5 12 7-7 7 7' }],
      ['path', { d: 'M12 19V5' }],
    ],
  },
  arrowDown: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M12 5v14' }],
      ['path', { d: 'm19 12-7 7-7-7' }],
    ],
  },
  search: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'm21 21-4.34-4.34' }],
      ['circle', { cx: '11', cy: '11', r: '8' }],
    ],
  },
  locate: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['line', { x1: '2', x2: '5', y1: '12', y2: '12' }],
      ['line', { x1: '19', x2: '22', y1: '12', y2: '12' }],
      ['line', { x1: '12', x2: '12', y1: '2', y2: '5' }],
      ['line', { x1: '12', x2: '12', y1: '19', y2: '22' }],
      ['circle', { cx: '12', cy: '12', r: '7' }],
      ['circle', { cx: '12', cy: '12', r: '3' }],
    ],
  },
  refresh: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }],
      ['path', { d: 'M21 3v6h-6' }],
    ],
  },
  download: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M12 3v12' }],
      ['path', { d: 'm7 10 5 5 5-5' }],
      ['path', { d: 'M5 21h14' }],
    ],
  },
  wifiOff: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M12 20h.01' }],
      ['path', { d: 'M8.5 16.429a5 5 0 0 1 7 0' }],
      ['path', { d: 'M5 12.859a10 10 0 0 1 5.17-2.69' }],
      ['path', { d: 'M19 12.859a10 10 0 0 0-2.007-1.523' }],
      ['path', { d: 'M2 8.82a15 15 0 0 1 4.177-2.643' }],
      ['path', { d: 'M22 8.82a15 15 0 0 0-11.288-3.764' }],
      ['path', { d: 'm2 2 20 20' }],
    ],
  },
  creditCard: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['rect', { width: '20', height: '14', x: '2', y: '5', rx: '2' }],
      ['line', { x1: '2', x2: '22', y1: '10', y2: '10' }],
      ['path', { d: 'M6 14h2' }],
    ],
  },
  hourglass: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M5 22h14' }],
      ['path', { d: 'M5 2h14' }],
      [
        'path',
        { d: 'M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22' },
      ],
      ['path', { d: 'M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2' }],
    ],
  },
  bell: {
    style: 'stroke',
    directional: false,
    shapes: [
      ['path', { d: 'M10.268 21a2 2 0 0 0 3.464 0' }],
      [
        'path',
        {
          d: 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326',
        },
      ],
    ],
  },
} as const satisfies Record<string, IconDefinition>;

export type IconName = keyof typeof iconData;
