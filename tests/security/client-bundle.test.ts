import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectEnvironment } from '../../scripts/assert-safe-env.mjs';
import { listFiles, root } from './helpers';
import { scanDirectory, SECRET_VARIABLE_NAMES } from './secret-scanner';

// Ce test scanne ce qui est LIVRÉ AU NAVIGATEUR : il s'exécute APRÈS « npm run build » (script
// « test:build-output »). Il échoue si une chaîne ressemblant à une clé secrète, le mot « service_role », le
// nom d'une variable secrète ou la valeur d'un secret serveur apparaît dans le bundle client, les pages
// prérendues ou les ressources publiques. Le scanner est lui-même testé : secret-scanner.test.ts.
const buildDir = join(root, '.next');

/** Valeurs des secrets serveur de l'environnement courant (fichiers .env compris) : à ne jamais retrouver. */
function secretValues(): string[] {
  const env = collectEnvironment(root);
  return [...SECRET_VARIABLE_NAMES, 'JWT_SECRET']
    .map((name) => env[name])
    .filter((value): value is string => typeof value === 'string' && value.length >= 8);
}

describe('bundle client (sortie du build)', () => {
  it('existe : exécuter « npm run build » avant ce test', () => {
    expect(existsSync(join(buildDir, 'static'))).toBe(true);
  });

  it('ne contient aucun secret ni le mot service_role (.next/static)', () => {
    expect(scanDirectory(join(buildDir, 'static'), secretValues())).toEqual([]);
  });

  it('n’embarque pas la validation Zod des variables d’environnement dans le navigateur', () => {
    // La validation tourne côté serveur et au build : la livrer au navigateur coûterait 16 à 31 Ko gzip par
    // page qui utilise le client Supabase (docs/runbooks/environments.md, section 2).
    const embedded = listFiles(join(buildDir, 'static'))
      .filter((file) => file.endsWith('.js'))
      .filter((file) => {
        const content = readFileSync(file, 'utf8');
        return content.includes('variable manquante') || content.includes('texte attendu');
      })
      .map((file) => relative(root, file).replaceAll('\\', '/'));

    expect(embedded).toEqual([]);
  });

  it('ne contient aucun secret dans les pages prérendues et leurs données (.next/server/app)', () => {
    expect(scanDirectory(join(buildDir, 'server', 'app'), secretValues())).toEqual([]);
  });

  it('ne contient aucun secret dans les ressources publiques (public/)', () => {
    expect(scanDirectory(join(root, 'public'), secretValues())).toEqual([]);
  });
});
