import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, type SearchFingerprint } from '../services/cursor';
import { SEARCH_MAX_DEPTH } from '../types/search';

const KEY = 'essai-cle-hmac-00000000000000000000000';
const OTHER_KEY = 'autre-cle-hmac-0000000000000000000000';
const ID = '11111111-1111-4111-8111-111111111111';

const nearby: SearchFingerprint = {
  latitude: 14.693,
  longitude: -17.447,
  approximate: false,
  q: null,
  country: null,
  area: null,
  neighborhood: null,
};

describe('curseur signé de la recherche', () => {
  it('conserve la position (distance, identifiant) et la profondeur', () => {
    const token = encodeCursor(nearby, { delivered: 10, id: ID, distance: 1234.5678901234 }, KEY);

    expect(token).toMatch(/^[A-Za-z0-9_.-]+$/);
    expect(decodeCursor(nearby, token!, KEY)).toEqual({ delivered: 10, id: ID, distance: 1234.5678901234 });
  });

  it('conserve un classement par nom (nom, identifiant)', () => {
    const zone: SearchFingerprint = { ...nearby, latitude: null, longitude: null, country: ID };
    const token = encodeCursor(zone, { delivered: 20, id: ID, name: 'Café Téranga' }, KEY);

    expect(decodeCursor(zone, token!, KEY)).toEqual({ delivered: 20, id: ID, name: 'Café Téranga' });
  });

  it('la distance garde sa précision complète (aucune perte qui ferait un doublon ou une omission)', () => {
    const distance = 0.1 + 0.2; // 0,30000000000000004
    const token = encodeCursor(nearby, { delivered: 10, id: ID, distance }, KEY);

    expect(decodeCursor(nearby, token!, KEY)?.distance).toBe(distance);
  });

  it('un curseur falsifié (charge utile modifiée) est refusé', () => {
    const token = encodeCursor(nearby, { delivered: 10, id: ID, distance: 100 }, KEY)!;
    const [body, signature] = token.split('.') as [string, string];
    const forged = Buffer.from(
      JSON.stringify({ k: 1, i: ID, d: 100 }),
      'utf8',
    ).toString('base64url');

    expect(decodeCursor(nearby, `${forged}.${signature}`, KEY)).toBeNull();
    expect(decodeCursor(nearby, `${body}.${'0'.repeat(64)}`, KEY)).toBeNull();
    expect(decodeCursor(nearby, 'n-importe-quoi', KEY)).toBeNull();
    expect(decodeCursor(nearby, '', KEY)).toBeNull();
  });

  it('un curseur signé avec une autre clé est refusé', () => {
    const token = encodeCursor(nearby, { delivered: 10, id: ID, distance: 100 }, OTHER_KEY)!;
    expect(decodeCursor(nearby, token, KEY)).toBeNull();
  });

  describe('lié à LA recherche qui l\'a produit : impossible de l\'appliquer à une autre', () => {
    const token = encodeCursor(nearby, { delivered: 40, id: ID, distance: 100 }, KEY)!;

    it.each([
      ['autre latitude', { latitude: 14.694 }],
      ['autre longitude', { longitude: -17.448 }],
      ['un nom ajouté', { q: 'chez' }],
      ['un pays ajouté', { country: ID }],
      ['une zone ajoutée', { area: ID }],
      ['un quartier ajouté', { neighborhood: 'Plateau' }],
      ['localisation approximative', { approximate: true }],
    ])('refusé pour %s', (_label, patch) => {
      expect(decodeCursor({ ...nearby, ...patch }, token, KEY)).toBeNull();
    });

    it('accepté pour la même recherche', () => {
      expect(decodeCursor({ ...nearby }, token, KEY)).not.toBeNull();
    });
  });

  describe('profondeur maximale (cinquante résultats)', () => {
    it('aucun curseur n\'est produit quand la profondeur maximale est atteinte', () => {
      expect(encodeCursor(nearby, { delivered: SEARCH_MAX_DEPTH, id: ID, distance: 1 }, KEY)).toBeNull();
      expect(encodeCursor(nearby, { delivered: SEARCH_MAX_DEPTH + 10, id: ID, distance: 1 }, KEY)).toBeNull();
      expect(encodeCursor(nearby, { delivered: SEARCH_MAX_DEPTH - 10, id: ID, distance: 1 }, KEY)).not.toBeNull();
    });

    it('un curseur signé qui dépasserait la profondeur est refusé à la lecture (défense en profondeur)', async () => {
      const { encodeSigned } = await import('@/lib/security/signed-value');
      const domain = `search-cursor:${JSON.stringify([14.693, -17.447, false, null, null, null, null])}:`;
      const deep = encodeSigned(domain, { k: SEARCH_MAX_DEPTH, i: ID, d: 1 }, KEY);

      expect(decodeCursor(nearby, deep, KEY)).toBeNull();
    });
  });

  it('exige UNE seule clé de tri : distance ou nom, jamais les deux ni aucune', async () => {
    const { encodeSigned } = await import('@/lib/security/signed-value');
    const domain = `search-cursor:${JSON.stringify([14.693, -17.447, false, null, null, null, null])}:`;

    expect(decodeCursor(nearby, encodeSigned(domain, { k: 10, i: ID, d: 1, n: 'x' }, KEY), KEY)).toBeNull();
    expect(decodeCursor(nearby, encodeSigned(domain, { k: 10, i: ID }, KEY), KEY)).toBeNull();
  });

  it('refuse les champs inconnus et les identifiants mal formés', async () => {
    const { encodeSigned } = await import('@/lib/security/signed-value');
    const domain = `search-cursor:${JSON.stringify([14.693, -17.447, false, null, null, null, null])}:`;

    expect(decodeCursor(nearby, encodeSigned(domain, { k: 10, i: ID, d: 1, extra: 1 }, KEY), KEY)).toBeNull();
    expect(decodeCursor(nearby, encodeSigned(domain, { k: 10, i: 'pas-un-uuid', d: 1 }, KEY), KEY)).toBeNull();
    expect(decodeCursor(nearby, encodeSigned(domain, { k: 10, i: ID, d: -5 }, KEY), KEY)).toBeNull();
  });
});
