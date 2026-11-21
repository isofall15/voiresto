import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { decodeSigned, encodeSigned } from '../signed-value';

const KEY = 'essai-cle-hmac-00000000000000000000000';
const OTHER_KEY = 'autre-cle-hmac-0000000000000000000000';
const DOMAIN = 'essai-usage:';
const schema = z.strictObject({ a: z.string(), n: z.number().int() });

describe('valeur signée', () => {
  it('fait l’aller-retour avec la même clé et le même usage', () => {
    const token = encodeSigned(DOMAIN, { a: 'x', n: 3 }, KEY);

    expect(decodeSigned(DOMAIN, token, KEY, schema)).toEqual({ a: 'x', n: 3 });
  });

  it('refuse une autre clé', () => {
    const token = encodeSigned(DOMAIN, { a: 'x', n: 3 }, KEY);

    expect(decodeSigned(DOMAIN, token, OTHER_KEY, schema)).toBeNull();
  });

  it('refuse la signature d’un AUTRE usage de la même clé (préfixe de domaine)', () => {
    const token = encodeSigned('usage-un:', { a: 'x', n: 3 }, KEY);

    expect(decodeSigned('usage-deux:', token, KEY, schema)).toBeNull();
  });

  it('refuse une charge utile modifiée, même avec une signature de la bonne longueur', () => {
    const token = encodeSigned(DOMAIN, { a: 'x', n: 3 }, KEY);
    const [, signature] = token.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ a: 'x', n: 4 }), 'utf8').toString('base64url');

    expect(decodeSigned(DOMAIN, `${forged}.${signature}`, KEY, schema)).toBeNull();
  });

  it('refuse une signature modifiée, tronquée ou absente', () => {
    const token = encodeSigned(DOMAIN, { a: 'x', n: 3 }, KEY);
    const [body, signature] = token.split('.') as [string, string];

    expect(
      decodeSigned(
        DOMAIN,
        `${body}.${signature.replace(/^./, signature[0] === 'a' ? 'b' : 'a')}`,
        KEY,
        schema,
      ),
    ).toBeNull();
    expect(decodeSigned(DOMAIN, `${body}.${signature.slice(1)}`, KEY, schema)).toBeNull();
    expect(decodeSigned(DOMAIN, body, KEY, schema)).toBeNull();
    expect(decodeSigned(DOMAIN, `${body}.${signature}.extra`, KEY, schema)).toBeNull();
  });

  it('refuse une valeur absente, vide ou illisible', () => {
    expect(decodeSigned(DOMAIN, undefined, KEY, schema)).toBeNull();
    expect(decodeSigned(DOMAIN, '', KEY, schema)).toBeNull();
    expect(decodeSigned(DOMAIN, 'pas-un-cookie', KEY, schema)).toBeNull();
  });

  it('refuse une charge utile signée mais qui ne respecte pas le schéma (champ en trop, mauvais type)', () => {
    const extra = encodeSigned(DOMAIN, { a: 'x', n: 3, role: 'admin' }, KEY);
    const wrongType = encodeSigned(DOMAIN, { a: 'x', n: 'trois' }, KEY);
    const notJson = (() => {
      const body = Buffer.from('pas du json', 'utf8').toString('base64url');
      // Signature valide pour un corps qui n'est pas du JSON : l'aller-retour doit quand même échouer proprement.
      return `${body}.${encodeSigned(DOMAIN, {}, KEY).split('.')[1]}`;
    })();

    expect(decodeSigned(DOMAIN, extra, KEY, schema)).toBeNull();
    expect(decodeSigned(DOMAIN, wrongType, KEY, schema)).toBeNull();
    expect(decodeSigned(DOMAIN, notJson, KEY, schema)).toBeNull();
  });
});
