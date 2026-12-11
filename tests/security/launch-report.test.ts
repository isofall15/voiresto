import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Contrôle du rapport de lancement (phase 32). Le rapport est la pièce que le propriétaire lit avant de donner son feu
// vert : il ne doit ni oublier un critère du cahier, ni citer un fichier de preuve qui n'existe plus, ni annoncer un
// total qui ne correspond pas à son propre tableau.

const root = join(__dirname, '..', '..');
const report = readFileSync(join(root, 'docs', 'rapport-de-lancement.md'), 'utf8').replace(
  /\r\n/g,
  '\n',
);
const matrix = readFileSync(join(root, 'docs', 'non-regression-matrix.md'), 'utf8').replace(
  /\r\n/g,
  '\n',
);

/** Les 26 critères de la partie 16 du cahier : F1 à F10, S1 à S6, P1 à P5, D1 à D5. */
const CRITERIA = [
  ...Array.from({ length: 10 }, (_, i) => `F${i + 1}`),
  ...Array.from({ length: 6 }, (_, i) => `S${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `P${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `D${i + 1}`),
];

const TEST_FILE =
  /^(tests|src|scripts|supabase\/tests|\.github\/workflows)\/.+\.(test|spec)\.(ts|tsx|sql|mjs)$|^\.github\/workflows\/.+\.yml$/;
const REPOSITORY_PATH = /^(src|tests|supabase|scripts|docs|\.github)\/[^\s*{}<>]+$/;

const cells = (line: string) =>
  line
    .replaceAll('\\|', '∣')
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
const cited = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]!);

const criteriaRows = report
  .split('\n')
  .filter((line) => /^\| [FSPD]\d+ \|/.test(line))
  .map((line) => {
    const [id = '', title = '', status = '', proof = '', reserve = ''] = cells(line);
    return { id, title, status, proof, reserve, cellCount: cells(line).length };
  });

const matrixFilesOf = (criterion: string) => {
  const row =
    matrix
      .split('\n')
      .find((line) =>
        line.startsWith(`| NR-${criterion[0]}${criterion.slice(1).padStart(2, '0')} |`),
      ) ?? '';
  return new Set(cited(row));
};

describe('rapport de lancement', () => {
  it('traite chacun des 26 critères du cahier, une seule fois, sur cinq colonnes', () => {
    expect(CRITERIA).toHaveLength(26);
    const ids = criteriaRows.map((row) => row.id);
    expect(CRITERIA.filter((id) => !ids.includes(id))).toEqual([]);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
    expect(ids.filter((id) => !CRITERIA.includes(id))).toEqual([]);
    expect(criteriaRows.filter((row) => row.cellCount !== 5).map((row) => row.id)).toEqual([]);
  });

  it('donne à chaque critère un statut « Conforme » et une preuve par fichier de test', () => {
    expect(criteriaRows.filter((row) => row.status !== 'Conforme').map((row) => row.id)).toEqual(
      [],
    );
    const withoutProof = criteriaRows.filter(
      (row) => !cited(row.proof).some((path) => TEST_FILE.test(path)),
    );
    expect(withoutProof.map((row) => row.id)).toEqual([]);
    expect(criteriaRows.filter((row) => row.reserve === '').map((row) => row.id)).toEqual([]);
  });

  it('s’appuie, pour chaque critère, sur au moins un fichier que la matrice de non-régression cite aussi', () => {
    const detached = criteriaRows.filter((row) => {
      const inMatrix = matrixFilesOf(row.id);
      return !cited(row.proof).some((path) => inMatrix.has(path));
    });
    expect(detached.map((row) => row.id)).toEqual([]);
  });

  it('ne cite que des fichiers qui existent', () => {
    const missing = cited(report).filter(
      (path) => REPOSITORY_PATH.test(path) && !existsSync(join(root, path)),
    );
    expect(missing).toEqual([]);
  });

  it('annonce un total de réserves égal à celui de son propre tableau', () => {
    const withReserve = criteriaRows.filter((row) => row.reserve !== '—').length;
    const without = criteriaRows.length - withReserve;
    expect(report).toContain(
      `**26 sur 26 remplis** : ${without} sans réserve, ${withReserve} avec une réserve écrite`,
    );
  });

  it('contient les sections que la phase exige, dans l’ordre', () => {
    const headings = [
      '## 1. En bref',
      '## 2. Les 26 critères du cahier',
      '## 3. Qualité',
      '## 4. Sécurité',
      '## 5. Contrôles de la production',
      '## 6. Risques résiduels',
      '## 7. Recommandations',
      '## 8. Gestes à faire par le propriétaire',
      '## 9. Ce que ce rapport ne couvre pas',
      '## 10. Suite',
      '## 11. Mise en ligne du 11/12/2026',
    ];
    const positions = headings.map((heading) => report.indexOf(heading));
    expect(positions.filter((position) => position === -1)).toEqual([]);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('recommande le test d’intrusion professionnel, le plan de montée en charge et l’ouverture progressive des pays', () => {
    expect(report).toMatch(/test d'intrusion professionnel/);
    expect(report).toMatch(/### 7\.2 Plan de montée en charge/);
    expect(report).toMatch(/### 7\.3 Ouverture progressive des pays/);
  });

  it('numérote ses risques sans trou ni doublon et liste les gestes du propriétaire', () => {
    const risks = report
      .split('\n')
      .filter((line) => /^\| R\d+ \|/.test(line))
      .map((line) => cells(line)[0]);
    expect(risks).toEqual(risks.map((_, index) => `R${index + 1}`));
    expect(risks.length).toBeGreaterThanOrEqual(10);
    expect(
      report.split('\n').filter((line) => line.startsWith('- ☐ ')).length,
    ).toBeGreaterThanOrEqual(10);
  });

  it('garde la décision au propriétaire et journalise la mise en ligne avec son test de fumée', () => {
    expect(report).toMatch(/feu vert explicite/);
    expect(report).toMatch(/## 11\. Mise en ligne du 11\/12\/2026[\s\S]*14 vérifications sur 14/);
    expect(report).toMatch(/Aucun retour arrière n'a été nécessaire/);
  });

  it('ne contient aucune adresse e-mail ni valeur ressemblant à un secret', () => {
    expect(report).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    expect(report).not.toMatch(/sk_(live|test)_[A-Za-z0-9]{8,}/);
    expect(report).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
    expect(report).not.toMatch(/https?:\/\/[^\s)]*[?&](token|key|secret)=/i);
  });
});
