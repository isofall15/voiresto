import { describe, expect, it, vi } from 'vitest';
import { reasonSchema } from '../schemas/reason';

vi.mock('server-only', () => ({}));

const { csvCell, toCsv } = await import('../services/csv');
const { collectRows } = await import('../services/export');

// Export CSV et motif (prompt 21).
describe('cellules CSV', () => {
  it.each(['=1+1', '+221770000000', '-2', '@somme', '\tx', '\rx'])('neutralise une formule : %j', (value) => {
    expect(csvCell(value).replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('laisse les nombres et les textes ordinaires tels quels', () => {
    expect(csvCell(-2)).toBe('-2');
    expect(csvCell('Chez Awa')).toBe('Chez Awa');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('protège le séparateur, les guillemets et les retours à la ligne', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('dit "bon"')).toBe('"dit ""bon"""');
    expect(csvCell('l1\nl2')).toBe('"l1\nl2"');
  });

  it('écrit la marque d’ordre des octets, « ; » et des lignes CRLF', () => {
    expect(toCsv(['Nom', 'Montant'], [['Chez Awa', 3000]])).toBe('﻿Nom;Montant\r\nChez Awa;3000\r\n');
  });
});

describe('lecture par tranches', () => {
  const source = (total: number) =>
    vi.fn(async (from: number, to: number) => ({
      data: Array.from({ length: Math.max(0, Math.min(to + 1, total) - from) }, (_, index) => from + index),
      error: null,
    }));

  it.each([
    [0, 0, false],
    [3, 3, false],
    [1000, 1000, false],
    [5000, 5000, false],
    [5001, 5000, true],
    [12_000, 5000, true],
  ])('%i lignes : %i exportées, plafond signalé : %s', async (total, exported, capped) => {
    const result = await collectRows(source(total));

    expect(result.rows).toHaveLength(exported);
    expect(result.capped).toBe(capped);
    expect(new Set(result.rows).size).toBe(exported);
  });

  it('ne demande jamais au-delà du plafond plus une ligne', async () => {
    const read = source(12_000);

    await collectRows(read);

    expect(Math.max(...read.mock.calls.map(([, to]) => to))).toBe(5000);
  });

  it('une erreur de lecture arrête l’export', async () => {
    await expect(collectRows(async () => ({ data: null, error: { code: 'XX000' } }))).rejects.toThrow('XX000');
  });
});

describe('motif d’une action', () => {
  it('retire les espaces autour et accepte les retours à la ligne', () => {
    expect(reasonSchema.parse('  Photo floue\net hors sujet  ')).toBe('Photo floue\net hors sujet');
  });

  it.each(['', '    ', 'abcd', '<script>alerte</script>', 'motif\u0000caché', 'a'.repeat(501)])(
    'refuse %j',
    (value) => {
      expect(reasonSchema.safeParse(value).success).toBe(false);
    },
  );
});
