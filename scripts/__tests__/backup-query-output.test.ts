import { describe, expect, it } from 'vitest';
import { parseQueryOutput } from '../backup/lib/database.mjs';

// Lecture de la réponse de « supabase db query --output-format json » (phase 31). Le cycle de sauvegarde a échoué dans
// l'intégration continue avec « réponse sans lignes » : la forme de la réponse doit être acceptée sous ses deux aspects
// connus, et un refus doit dire laquelle a été reçue (noms de champs seulement, jamais de valeur).
describe('lecture de la réponse de la CLI Supabase', () => {
  it('lit les lignes de la réponse enveloppée (champ « rows »)', () => {
    const output = JSON.stringify({ boundary: 'abc', rows: [{ version: '1' }, { version: '2' }], warning: 'x' });
    expect(parseQueryOutput(output, 'essai')).toEqual([{ version: '1' }, { version: '2' }]);
  });

  it('lit aussi une réponse qui est directement le tableau de lignes', () => {
    expect(parseQueryOutput(JSON.stringify([{ version: '1' }]), 'essai')).toEqual([{ version: '1' }]);
  });

  it('accepte un résultat vide dans les deux formes', () => {
    expect(parseQueryOutput(JSON.stringify({ rows: [] }), 'essai')).toEqual([]);
    expect(parseQueryOutput('[]', 'essai')).toEqual([]);
  });

  it('refuse une réponse illisible sans la recopier', () => {
    expect(() => parseQueryOutput('pas du JSON secret-123', 'lecture')).toThrow(/Étape « lecture » : réponse illisible\.$/);
  });

  it('refuse une réponse sans lignes en nommant seulement ses champs', () => {
    const output = JSON.stringify({ rows: null, valeur: 'mot-de-passe-123', _tag: 'Success' });
    let message = '';
    try {
      parseQueryOutput(output, 'lecture');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/Étape « lecture » : réponse sans lignes/);
    expect(message).toContain('_tag');
    expect(message).toContain('rows');
    expect(message).not.toContain('mot-de-passe-123');
  });

  it('nomme le code d’une erreur de la CLI quand il est sûr, sans recopier son message', () => {
    const output = JSON.stringify({
      _tag: 'Error',
      error: { code: 'DbConnectError', message: 'failed to connect postgresql://u:secret@h/db' },
    });
    let message = '';
    try {
      parseQueryOutput(output, 'lecture');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('DbConnectError');
    expect(message).not.toContain('secret');
  });

  it('refuse un JSON qui n’est ni un objet ni un tableau', () => {
    expect(() => parseQueryOutput('42', 'lecture')).toThrow(/réponse sans lignes/);
    expect(() => parseQueryOutput('null', 'lecture')).toThrow(/réponse sans lignes/);
  });
});
