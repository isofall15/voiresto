import { describe, expect, it } from 'vitest';
import { MIN_CRON_SECRET_LENGTH, verifyCronSecret } from '../cron-auth';

const SECRET = 'essai-secret-de-tache-0123456789abcdef';

describe('verifyCronSecret : authentification d’une tâche planifiée', () => {
  it('accepte « Authorization: Bearer <secret> » avec le bon secret', () => {
    expect(verifyCronSecret(`Bearer ${SECRET}`, SECRET)).toEqual({ ok: true });
  });

  it('accepte le mot « Bearer » quelle que soit la casse (norme HTTP)', () => {
    expect(verifyCronSecret(`bearer ${SECRET}`, SECRET)).toEqual({ ok: true });
    expect(verifyCronSecret(`BEARER ${SECRET}`, SECRET)).toEqual({ ok: true });
  });

  it('refuse l’absence d’en-tête', () => {
    expect(verifyCronSecret(null, SECRET)).toEqual({ ok: false, reason: 'missing_header' });
    expect(verifyCronSecret(undefined, SECRET)).toEqual({ ok: false, reason: 'missing_header' });
    expect(verifyCronSecret('', SECRET)).toEqual({ ok: false, reason: 'missing_header' });
  });

  it('refuse un autre schéma que « Bearer » et un jeton sans schéma', () => {
    expect(verifyCronSecret(`Basic ${SECRET}`, SECRET)).toEqual({
      ok: false,
      reason: 'malformed_header',
    });
    expect(verifyCronSecret(SECRET, SECRET)).toEqual({ ok: false, reason: 'malformed_header' });
    expect(verifyCronSecret('Bearer', SECRET)).toEqual({ ok: false, reason: 'malformed_header' });
    expect(verifyCronSecret('Bearer ', SECRET)).toEqual({ ok: false, reason: 'malformed_header' });
  });

  it('refuse un en-tête qui porte plusieurs jetons ou des espaces en trop', () => {
    expect(verifyCronSecret(`Bearer ${SECRET} autre`, SECRET).ok).toBe(false);
    expect(verifyCronSecret(`Bearer  ${SECRET}`, SECRET).ok).toBe(false);
    expect(verifyCronSecret(` Bearer ${SECRET}`, SECRET).ok).toBe(false);
    expect(verifyCronSecret(`Bearer ${SECRET}\n`, SECRET).ok).toBe(false);
  });

  it('refuse un mauvais secret : même longueur, plus court, plus long, préfixe du bon', () => {
    const sameLength = `${SECRET.slice(0, -1)}X`;
    for (const wrong of [sameLength, SECRET.slice(0, -1), `${SECRET}x`, SECRET.slice(0, 10), 'x']) {
      expect(verifyCronSecret(`Bearer ${wrong}`, SECRET), wrong).toEqual({
        ok: false,
        reason: 'bad_secret',
      });
    }
  });

  it('est sensible à la casse du secret', () => {
    expect(verifyCronSecret(`Bearer ${SECRET.toUpperCase()}`, SECRET).ok).toBe(false);
  });

  it('est FERMÉ par défaut : sans secret attendu valable, rien ne passe, pas même un en-tête identique', () => {
    for (const expected of [undefined, null, '', 'court', 'x'.repeat(MIN_CRON_SECRET_LENGTH - 1)]) {
      expect(
        verifyCronSecret(`Bearer ${String(expected)}`, expected as string | undefined).ok,
      ).toBe(false);
      expect(verifyCronSecret('Bearer ', expected as string | undefined).ok).toBe(false);
    }
  });

  it('la raison du refus ne contient jamais le secret', () => {
    const result = verifyCronSecret(`Bearer ${SECRET}x`, SECRET);
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });
});
