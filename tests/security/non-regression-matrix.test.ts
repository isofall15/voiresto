import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Contrôle de la matrice de non-régression (prompt 27) : chaque exigence nomme au moins un test et chaque fichier
// cité existe. Un test renommé ou supprimé ne peut plus disparaître de la matrice sans que ce contrôle échoue.

const root = join(__dirname, '..', '..');
const matrix = readFileSync(join(root, 'docs', 'non-regression-matrix.md'), 'utf8').replace(/\r\n/g, '\n');

/** Exigences de la partie 16 du cahier : fonctionnalités (F), sécurité (S), performance (P), déploiement (D). */
const PART_16 = [
  ...Array.from({ length: 11 }, (_, i) => `NR-F${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 6 }, (_, i) => `NR-S${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 5 }, (_, i) => `NR-P${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 5 }, (_, i) => `NR-D${String(i + 1).padStart(2, '0')}`),
];

const TEST_FILE = /^(tests|src|scripts|supabase\/tests)\/.+\.(test|spec)\.(ts|tsx|sql|mjs)$/;
const REPOSITORY_PATH = /^(src|tests|supabase|scripts|docs|\.github)\/[^\s*{}<>]+$/;

const rows = matrix
  .split('\n')
  .filter((line) => line.startsWith('| NR-'))
  .map((line) => {
    // Une barre échappée (« \| ») fait partie du texte d'une cellule.
    const cells = line
      .replaceAll('\\|', '∣')
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const tests = cells.at(-2) ?? '';
    return { id: cells[0] ?? '', cells, tests, cited: [...tests.matchAll(/`([^`]+)`/g)].map((match) => match[1]!) };
  });

describe('matrice de non-régression', () => {
  it('contient chaque exigence de la partie 16, une seule fois', () => {
    const ids = rows.map((row) => row.id);
    expect(PART_16.filter((id) => !ids.includes(id))).toEqual([]);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('garde ses neuf colonnes sur chaque ligne', () => {
    expect(rows.filter((row) => row.cells.length !== 9).map((row) => row.id)).toEqual([]);
  });

  it('nomme au moins un test automatisé pour chaque exigence de la partie 16', () => {
    const without = rows.filter((row) => PART_16.includes(row.id) && !row.cited.some((path) => TEST_FILE.test(path)));
    expect(without.map((row) => row.id)).toEqual([]);
  });

  it('n’a aucune ligne sans référence de test', () => {
    expect(rows.filter((row) => row.cited.length === 0).map((row) => row.id)).toEqual([]);
  });

  it('ne cite que des fichiers qui existent', () => {
    const missing = rows.flatMap((row) =>
      row.cited.filter((path) => REPOSITORY_PATH.test(path) && !existsSync(join(root, path))).map((path) => `${row.id} ${path}`),
    );
    expect(missing).toEqual([]);
  });

  it('ne laisse aucune exigence de la partie 16 « partielle »', () => {
    expect(rows.filter((row) => PART_16.includes(row.id) && /partiel/i.test(row.tests)).map((row) => row.id)).toEqual([]);
  });
});
