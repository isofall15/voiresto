import { posix } from 'node:path';

/**
 * Détection des imports qui casseraient le build Vercel (incident du 01/12/2026) : `.vercelignore` retire du build les dossiers
 * docs/, prompts/, tests/ et .github/. Un fichier qui RESTE dans le build (par exemple playwright.config.ts, vu par `tsc` car
 * tsconfig.json inclut « **\/*.ts ») ne doit donc jamais importer un fichier retiré : le build échoue avec « Cannot find module »
 * alors que tout fonctionne en local, où le dossier est présent.
 */

/** Extensions essayées, dans l'ordre, pour retrouver le fichier visé par un import relatif écrit sans extension. */
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.json'] as const;

/** Fichiers lus par le build : tout TypeScript (tsconfig.json inclut « **\/*.ts ») et le JavaScript de src/. */
const BUILT_FILE = /\.(?:[cm]?ts|tsx)$/;
const BUILT_SCRIPT = /^src\/.*\.(?:[cm]?js|jsx)$/;

/** Spécificateurs RELATIFS (« ./x », « ../x ») cités par un fichier : import, export … from, import() et require(). */
export function extractRelativeSpecifiers(source: string): string[] {
  const found = new Set<string>();
  const patterns = [
    /\bfrom\s*['"](\.{1,2}\/[^'"\n]*)['"]/g,
    /\bimport\s*['"](\.{1,2}\/[^'"\n]*)['"]/g,
    /\b(?:import|require)\s*\(\s*['"](\.{1,2}\/[^'"\n]*)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (match[1]) found.add(match[1]);
    }
  }
  return [...found];
}

/** Chemins (relatifs à la racine, séparés par « / ») que peut désigner un import relatif depuis `importer`. */
export function resolveCandidates(importer: string, specifier: string): string[] {
  const base = posix.normalize(posix.join(posix.dirname(importer), specifier));
  // TypeScript accepte « ./x.js » pour désigner « ./x.ts ».
  const asTypeScript = base.replace(/\.[cm]?js$/, (ext) => ext.replace('js', 'ts'));
  return [
    base,
    asTypeScript,
    ...EXTENSIONS.map((ext) => `${base}${ext}`),
    ...EXTENSIONS.map((ext) => posix.join(base, `index${ext}`)),
  ];
}

export type VercelImportScan = {
  /** Tous les fichiers suivis par Git (chemins relatifs à la racine, séparés par « / »). */
  tracked: readonly string[];
  /** Fichiers suivis que `.vercelignore` retire du build. */
  excluded: ReadonlySet<string>;
  /** Lecture du contenu d'un fichier suivi. */
  read: (path: string) => string;
};

/** Liste les imports d'un fichier qui reste dans le build vers un fichier que `.vercelignore` retire. */
export function findImportsIntoExcluded({ tracked, excluded, read }: VercelImportScan): string[] {
  const problems: string[] = [];
  for (const file of tracked) {
    if (excluded.has(file) || !(BUILT_FILE.test(file) || BUILT_SCRIPT.test(file))) continue;
    for (const specifier of extractRelativeSpecifiers(read(file))) {
      const target = resolveCandidates(file, specifier).find((candidate) =>
        excluded.has(candidate),
      );
      if (target) {
        problems.push(`${file} importe « ${specifier} » (${target}), fichier exclu par .vercelignore`);
      }
    }
  }
  return problems.sort();
}
