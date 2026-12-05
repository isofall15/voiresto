import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// Rendu (prompt 26) : « force-dynamic » (et ses équivalents) n'apparaît que dans les routes privées ou réellement
// dynamiques. Une page publique dynamique serait recalculée à chaque visite : lente sur un réseau faible, et chère.

const app = join(process.cwd(), 'src', 'app');

/** Routes où un rendu à chaque requête est voulu. Toute nouvelle entrée se justifie ici. */
const ALLOWED = [
  // Tâche planifiée : elle agit à chaque appel (jamais de réponse réutilisée).
  'api/cron/',
  // Espaces privés : données propres à la personne connectée.
  '[locale]/(dashboard)/',
  '[locale]/(admin)/',
];

const FORCING = [
  /export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/,
  /export\s+const\s+revalidate\s*=\s*0\b/,
  /export\s+const\s+fetchCache\s*=\s*['"](?:force-no-store|only-no-store)['"]/,
  /\bunstable_noStore\s*\(/,
  /\bawait\s+connection\s*\(\s*\)/,
];

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const nameOf = (path: string) => relative(app, path).split(sep).join('/');
const forced = () =>
  sources(app)
    .filter((path) => FORCING.some((pattern) => pattern.test(readFileSync(path, 'utf8'))))
    .map(nameOf);

describe('rendu des routes (prompt 26)', () => {
  it('aucun rendu forcé à chaque requête hors des routes autorisées', () => {
    expect(forced().filter((name) => !ALLOWED.some((prefix) => name.startsWith(prefix)))).toEqual([]);
  });

  it('le contrôle voit bien la tâche planifiée, seule route qui le force aujourd’hui', () => {
    expect(forced()).toContain('api/cron/expire-subscriptions/route.ts');
  });

  it('reconnaît les différentes façons de forcer le rendu', () => {
    for (const line of [
      "export const dynamic = 'force-dynamic';",
      'export const revalidate = 0;',
      "export const fetchCache = 'force-no-store';",
      'await connection();',
    ]) {
      expect(FORCING.some((pattern) => pattern.test(line)), line).toBe(true);
    }
    expect(FORCING.some((pattern) => pattern.test('export const revalidate = 600;'))).toBe(false);
  });
});
