#!/usr/bin/env node
/**
 * Inventaire des protections (prompt 28) : TOUTES les pages privées, actions serveur et routes HTTP, avec la garde
 * qu'elles appellent. L'analyse lit le code (API du compilateur TypeScript), sans l'exécuter.
 *
 * Pour une page ou un gabarit privé, elle suit les appels et les composants SERVEUR depuis l'export par défaut, dans
 * les fonctionnalités, jusqu'à une garde de `src/lib/security`. Un composant « use client » ne protège rien : il n'est
 * pas suivi. L'analyse prouve qu'une garde est APPELÉE, pas l'ordre des instructions (celui-ci est éprouvé par les
 * tests de parcours).
 *
 *   node scripts/check-guards.mjs      affiche l'inventaire ; code 1 si une page privée n'a aucune garde
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/** Gardes reconnues (src/lib/security/guards.ts, page-guard.ts, admin-page-guard.ts). */
export const GUARDS = new Set([
  'requireUser',
  'requireUserOrRedirect',
  'requireRole',
  'requirePermission',
  'requireAdmin',
  'requireAdminOrRedirect',
  'requireRestaurantOwnership',
]);

const slashed = (path) => path.split('\\').join('/');

function walk(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : walk(path);
    return /\.(ts|tsx)$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Fichier désigné par un import du projet (« @/… » ou relatif) ; `undefined` pour un paquet. */
function resolveImport(root, from, specifier) {
  let base;
  if (specifier.startsWith('@/')) base = join(root, 'src', specifier.slice(2));
  else if (specifier.startsWith('.')) base = resolve(dirname(from), specifier);
  else return undefined;
  const candidates = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx'), base];
  return candidates.find((path) => existsSync(path) && statSync(path).isFile());
}

function createReader(root) {
  const cache = new Map();
  return function read(file) {
    const known = cache.get(file);
    if (known) return known;
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const directive = source.statements[0];
    const info = {
      source,
      useClient: Boolean(directive && ts.isExpressionStatement(directive) && directive.expression.text === 'use client'),
      useServer: Boolean(directive && ts.isExpressionStatement(directive) && directive.expression.text === 'use server'),
      imports: new Map(),
      declarations: new Map(),
      reExports: new Map(),
      defaultName: undefined,
    };
    const exported = (node) => node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const isDefault = (node) => node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);

    for (const statement of source.statements) {
      if (ts.isImportDeclaration(statement)) {
        const target = resolveImport(root, file, statement.moduleSpecifier.text);
        const clause = statement.importClause;
        if (!target || !clause || clause.isTypeOnly) continue;
        if (clause.name) info.imports.set(clause.name.text, { file: target, name: 'default' });
        if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
          for (const element of clause.namedBindings.elements) {
            info.imports.set(element.name.text, { file: target, name: (element.propertyName ?? element.name).text });
          }
        }
      } else if (ts.isFunctionDeclaration(statement) && statement.name) {
        info.declarations.set(statement.name.text, { node: statement, exported: exported(statement) });
        if (isDefault(statement)) info.defaultName = statement.name.text;
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
          info.declarations.set(declaration.name.text, {
            node: declaration.initializer,
            exported: exported(statement),
          });
        }
      } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && statement.exportClause) {
        const target = resolveImport(root, file, statement.moduleSpecifier.text);
        if (!target || !ts.isNamedExports(statement.exportClause)) continue;
        for (const element of statement.exportClause.elements) {
          info.reExports.set(element.name.text, { file: target, name: (element.propertyName ?? element.name).text });
        }
      } else if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) {
        info.defaultName = statement.expression.text;
      }
    }
    cache.set(file, info);
    return info;
  };
}

/** Noms appelés comme fonction ou comme composant dans un nœud. */
function references(node) {
  const names = new Set();
  const visit = (child) => {
    if (ts.isCallExpression(child)) {
      if (ts.isIdentifier(child.expression)) names.add(child.expression.text);
      // « Promise.all([a(), b()]) » et « cache(async () => …) » : les arguments sont visités plus bas.
    } else if (ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) {
      if (ts.isIdentifier(child.tagName)) names.add(child.tagName.text);
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return names;
}

/** Première chaîne d'appels menant à une garde depuis `name` du fichier `file` ; `null` s'il n'y en a pas. */
function findGuard(read, root, file, name) {
  const queue = [{ file, name, path: [] }];
  const seen = new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    const key = `${current.file}#${current.name}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const info = read(current.file);
    if (info.useClient) continue;
    const local = current.name === 'default' ? info.defaultName : current.name;
    const declaration = info.declarations.get(local);
    if (!declaration) {
      const forwarded = info.reExports.get(current.name);
      if (forwarded) queue.push({ ...forwarded, path: current.path });
      continue;
    }
    const path = [...current.path, `${slashed(relative(root, current.file))}#${local}`];
    for (const reference of references(declaration.node)) {
      const imported = info.imports.get(reference);
      if (imported && GUARDS.has(imported.name) && slashed(imported.file).includes('/lib/security/')) {
        return { guard: imported.name, path };
      }
      // Dans le module des gardes lui-même, l'appel est direct.
      if (!imported && GUARDS.has(reference) && slashed(current.file).includes('/lib/security/')) {
        return { guard: reference, path };
      }
      if (imported) queue.push({ ...imported, path });
      else if (info.declarations.has(reference)) queue.push({ file: current.file, name: reference, path });
    }
  }
  return null;
}

/** Arguments littéraux d'un appel de garde fait directement dans une page (permission précise d'administration). */
function directGuardArguments(info, guard) {
  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === guard) {
      found.push(node.arguments.map((argument) => (ts.isStringLiteral(argument) ? argument.text : null)));
    }
    ts.forEachChild(node, visit);
  };
  visit(info.source);
  return found;
}

/** Espaces privés : tout ce qui est rendu sous les groupes « (dashboard) » et « (admin) ». */
export function privatePages(root) {
  const read = createReader(root);
  return walk(join(root, 'src', 'app'))
    .filter((file) => /\/\((dashboard|admin)\)\//.test(slashed(file)))
    .filter((file) => /\/(page|layout|template|default)\.tsx?$/.test(slashed(file)))
    .map((file) => {
      const info = read(file);
      const result = findGuard(read, root, file, 'default');
      const admin = directGuardArguments(info, 'requireAdminOrRedirect');
      return {
        file: slashed(relative(root, file)),
        guard: result?.guard ?? null,
        through: result ? result.path.slice(1) : [],
        permissions: admin.map((args) => args[1]).filter(Boolean),
      };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** Littéral d'une propriété « access: { kind: '…', permission: '…' } » d'un appel d'enveloppe. */
function accessOf(call) {
  const config = call.arguments[0];
  if (!config || !ts.isObjectLiteralExpression(config)) return null;
  const property = config.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === 'access');
  if (!property || !ts.isObjectLiteralExpression(property.initializer)) return null;
  return Object.fromEntries(
    property.initializer.properties
      .filter((p) => ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer))
      .map((p) => [p.name.getText(), p.initializer.text]),
  );
}

/** Appel à `safeAction` contenu dans un nœud (directement, ou dans une fabrique d'actions). */
function wrapperCall(node) {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'safeAction') {
    return node;
  }
  return ts.forEachChild(node, wrapperCall);
}

/**
 * Actions serveur : chaque export d'un fichier « use server », avec le droit d'accès déclaré à `safeAction`. Une action
 * produite par une fabrique, ou qui délègue à une action enveloppée, est suivie. Une permission passée en variable à la
 * fabrique n'est pas lue ici (seul le genre d'accès l'est) ; les tests de l'action la vérifient.
 */
export function serverActions(root) {
  const read = createReader(root);

  const accessFrom = (file, name, seen = new Set()) => {
    const key = `${file}#${name}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const info = read(file);
    const declaration = info.declarations.get(name);
    if (!declaration) {
      const forwarded = info.reExports.get(name) ?? info.imports.get(name);
      return forwarded ? accessFrom(forwarded.file, forwarded.name, seen) : null;
    }
    const node = declaration.node;
    const wrapped = wrapperCall(node);
    if (wrapped) return accessOf(wrapped);
    for (const reference of references(node)) {
      const access = accessFrom(file, reference, seen);
      if (access) return access;
    }
    return null;
  };

  return walk(join(root, 'src'))
    .filter((file) => read(file).useServer)
    .flatMap((file) => {
      const info = read(file);
      return [...info.declarations]
        .filter(([, declaration]) => declaration.exported)
        .map(([name]) => ({ file: slashed(relative(root, file)), name, access: accessFrom(file, name) }));
    })
    .sort((a, b) => `${a.file}#${a.name}`.localeCompare(`${b.file}#${b.name}`));
}

export function formatInventory(pages, actions) {
  const lines = ['PAGES ET GABARITS PRIVÉS', ''];
  for (const page of pages) {
    const detail = page.permissions.length > 0 ? ` (${page.permissions.join(', ')})` : '';
    lines.push(`${page.guard ?? 'AUCUNE GARDE'}${detail}\t${page.file}`);
  }
  lines.push('', 'ACTIONS SERVEUR', '');
  for (const action of actions) {
    const access = action.access
      ? [action.access.kind, action.access.permission, action.access.role].filter(Boolean).join(' ')
      : 'NON ENVELOPPÉE';
    lines.push(`${access}\t${action.name}\t${action.file}`);
  }
  return lines.join('\n');
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const pages = privatePages(root);
  const actions = serverActions(root);
  console.log(formatInventory(pages, actions));
  const open = pages.filter((page) => !page.guard).length + actions.filter((action) => !action.access).length;
  console.log(`\n${pages.length} pages et gabarits privés, ${actions.length} actions serveur ; sans protection : ${open}.`);
  process.exit(open === 0 ? 0 : 1);
}
