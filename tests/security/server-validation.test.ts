import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Exigence NR-S03 (cahier, partie 16) : « Les API valident toutes les données côté serveur ».
//
// Les enveloppes `safeAction` et `safeRoute` valident l'entrée avec un schéma Zod STRICT (testé dans src/lib/security).
// Ce contrôle prouve qu'AUCUNE porte d'entrée ne les contourne : il lit le code de toutes les actions serveur et de toutes
// les routes. Une nouvelle action ou une nouvelle route sans enveloppe fait échouer la suite.

const ROOT = resolve(__dirname, '../..');
const SRC = join(ROOT, 'src');
const slashed = (path: string) => relative(ROOT, path).split(sep).join('/');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const parse = (path: string, text = readFileSync(path, 'utf8')) =>
  ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);

function isUseServer(file: ts.SourceFile): boolean {
  const first = file.statements[0];
  return (
    first !== undefined &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === 'use server'
  );
}

const isExported = (node: ts.Statement) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);

/** Vrai si l'expression ou le corps contient un appel à l'une des fonctions nommées. */
function calls(node: ts.Node, names: ReadonlySet<string>): boolean {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && names.has(node.expression.text)) return true;
  return node.getChildren().some((child) => calls(child, names));
}

/**
 * Exports d'un module « use server » qui ne passent PAS par `safeAction`. Sont acceptés : `safeAction(...)` directement ;
 * une fabrique locale qui renvoie `safeAction(...)` ; une fonction asynchrone qui délègue à l'une de ces actions.
 */
function unguardedExports(file: ts.SourceFile): string[] {
  const guarded = new Set(['safeAction']);
  const locals = file.statements.flatMap((statement): { name: string; node: ts.Node; exported: boolean }[] => {
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.map((declaration) => ({
        name: declaration.name.getText(),
        node: declaration.initializer ?? declaration,
        exported: isExported(statement),
      }));
    }
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) {
      return [{ name: statement.name.text, node: statement.body, exported: isExported(statement) }];
    }
    return [];
  });

  // Point fixe : une constante ou une fabrique construite sur une action protégée l'est aussi.
  for (let grew = true; grew; ) {
    grew = false;
    for (const local of locals) {
      if (!guarded.has(local.name) && calls(local.node, guarded)) {
        guarded.add(local.name);
        grew = true;
      }
    }
  }

  const reexports = file.statements.filter(
    (statement) => (ts.isExportDeclaration(statement) && !statement.isTypeOnly) || ts.isExportAssignment(statement),
  );
  return [
    ...locals.filter((local) => local.exported && !guarded.has(local.name)).map((local) => local.name),
    ...reexports.map((statement) => statement.getText()),
  ];
}

const actionFiles = sourceFiles(SRC).filter((path) => isUseServer(parse(path)));

describe('actions serveur : toutes passent par safeAction (schéma strict obligatoire)', () => {
  it('trouve les actions du projet (le contrôle n’est pas vide)', () => {
    expect(actionFiles.length).toBeGreaterThanOrEqual(45);
  });

  it('aucun export d’un fichier « use server » ne contourne l’enveloppe', () => {
    const offenders = actionFiles.flatMap((path) => unguardedExports(parse(path)).map((name) => `${slashed(path)} : ${name}`));
    expect(offenders).toEqual([]);
  });

  it('aucune directive « use server » placée dans le corps d’une fonction (action cachée dans un composant)', () => {
    const offenders = sourceFiles(SRC).filter((path) => {
      const file = parse(path);
      let found = false;
      const visit = (node: ts.Node) => {
        if (
          ts.isExpressionStatement(node) &&
          ts.isStringLiteral(node.expression) &&
          node.expression.text === 'use server' &&
          !ts.isSourceFile(node.parent)
        ) {
          found = true;
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
      return found;
    });
    expect(offenders.map(slashed)).toEqual([]);
  });

  it('le détecteur voit une action non protégée (preuve qu’il n’approuve pas tout)', () => {
    const sample = parse(
      'sample.ts',
      `'use server';
       import { safeAction } from '@/lib/security/safe-action';
       const inner = safeAction({});
       export const good = safeAction({});
       export async function wrapper(data: FormData) { await inner(data); }
       export async function bad(data: FormData) { return data.get('x'); }
       export const alsoBad = async () => 1;`,
    );
    expect(unguardedExports(sample)).toEqual(['bad', 'alsoBad']);
  });
});

/**
 * Routes HTTP du dossier src/app et façon dont chacune contrôle ce qu'elle reçoit. Toute nouvelle route doit être ajoutée ici
 * avec son contrôle : la liste est comparée au contenu réel du dossier.
 */
const ROUTES: Record<string, { guard: RegExp; source: string }> = {
  // Lectures publiques : safeRoute et son schéma strict.
  'src/app/api/ads/route.ts': { source: 'src/features/advertisements/api/ads-route.ts', guard: /safeRoute\(/ },
  'src/app/api/search/route.ts': { source: 'src/features/search/api/search-route.ts', guard: /safeRoute\(/ },
  'src/app/api/geography/countries/route.ts': { source: 'src/features/geography/api/geography-routes.ts', guard: /safeRoute\(/ },
  'src/app/api/geography/levels/route.ts': { source: 'src/features/geography/api/geography-routes.ts', guard: /safeRoute\(/ },
  'src/app/api/geography/children/route.ts': { source: 'src/features/geography/api/geography-routes.ts', guard: /safeRoute\(/ },
  // Route de santé (phase 31) : safeRoute, schéma strict vide, réponse minimale.
  'src/app/api/health/route.ts': { source: 'src/features/health/api/health-route.ts', guard: /safeRoute\(/ },
  // Serveur à serveur : secret de la tâche planifiée ; signature du prestataire sur le corps brut, puis schéma.
  'src/app/api/cron/expire-subscriptions/route.ts': {
    source: 'src/features/subscriptions/services/cron-route.ts',
    guard: /verifyCronSecret\(/,
  },
  'src/app/api/webhooks/payments/[provider]/route.ts': {
    source: 'src/features/subscriptions/services/webhook-route.ts',
    // Signature d'abord, puis seulement lecture et validation de l'événement.
    guard: /verifyWebhook\([\s\S]*paymentEventSchema\.parse\(/,
  },
  // Adresses publiques sans corps ni paramètre libre : le seul segment variable est comparé à une liste ou à un format.
  'src/app/[locale]/manifest.webmanifest/route.ts': {
    source: 'src/app/[locale]/manifest.webmanifest/route.ts',
    guard: /isSupportedLocale\(/,
  },
  'src/app/[locale]/(public)/restaurants/[slug]/share-image/route.ts': {
    source: 'src/app/[locale]/(public)/restaurants/[slug]/share-image/route.ts',
    guard: /isSupportedLocale\(/,
  },
};

describe('routes HTTP : chacune contrôle ce qu’elle reçoit', () => {
  it('la liste des routes est complète (aucune route non déclarée)', () => {
    const found = sourceFiles(join(SRC, 'app'))
      .filter((path) => /[\\/]route\.tsx?$/.test(path))
      .map(slashed)
      .sort();
    expect(found).toEqual(Object.keys(ROUTES).sort());
  });

  it.each(Object.entries(ROUTES))('%s applique son contrôle', (route, { source, guard }) => {
    // La route mène bien au module contrôlé (même fichier, ou import de ce module).
    if (route !== source) {
      const specifier = source.replace(/^src\//, '@/').replace(/\.tsx?$/, '');
      expect(readFileSync(join(ROOT, route), 'utf8')).toContain(specifier);
    }
    expect(readFileSync(join(ROOT, source), 'utf8')).toMatch(guard);
  });

  it('chaque route safeRoute déclare un schéma strict (z.strictObject, ou un schéma importé)', () => {
    const modules = [...new Set(Object.values(ROUTES).map(({ source }) => source))].filter((source) =>
      readFileSync(join(ROOT, source), 'utf8').includes('safeRoute('),
    );
    expect(modules.length).toBeGreaterThan(0);
    for (const source of modules) {
      const text = readFileSync(join(ROOT, source), 'utf8');
      const routes = text.match(/safeRoute\(\{/g) ?? [];
      const schemas = text.match(/^\s*schema: (z\.strictObject\(|[a-zA-Z]+Schema\b)/gm) ?? [];
      expect(schemas.length, source).toBe(routes.length);
    }
  });
});
