import { describe, expect, it } from 'vitest';
import { signMockWebhook } from '../mock-signing';
import {
  hmacSha256Hex,
  isFreshTimestamp,
  safeEqualHex,
  WEBHOOK_TOLERANCE_SECONDS,
} from '../signature';

const SECRET = 'essai-secret-de-signature-0123456789abcdef';

describe('hmacSha256Hex', () => {
  it('est déterministe, hexadécimal de 64 caractères, et dépend du secret et du message', () => {
    const a = hmacSha256Hex(SECRET, '1700000000.{"a":1}');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(hmacSha256Hex(SECRET, '1700000000.{"a":1}')).toBe(a);
    expect(hmacSha256Hex(SECRET, '1700000000.{"a":2}')).not.toBe(a);
    expect(hmacSha256Hex(`${SECRET}x`, '1700000000.{"a":1}')).not.toBe(a);
  });

  it('suit le vecteur de test publié de la RFC 4231 (cas 2)', () => {
    expect(hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
  });
});

describe('safeEqualHex (comparaison en temps constant)', () => {
  const expected = hmacSha256Hex(SECRET, 'message');

  it('accepte deux signatures identiques, majuscules comprises', () => {
    expect(safeEqualHex(expected, expected)).toBe(true);
    expect(safeEqualHex(expected.toUpperCase(), expected)).toBe(true);
  });

  it('refuse une signature différente, même d’un seul caractère', () => {
    const forged = `${expected.slice(0, -1)}${expected.endsWith('0') ? '1' : '0'}`;
    expect(safeEqualHex(forged, expected)).toBe(false);
  });

  it('refuse une longueur différente, une chaîne vide et un texte non hexadécimal sans lever d’erreur', () => {
    expect(safeEqualHex(expected.slice(0, 62), expected)).toBe(false);
    expect(safeEqualHex(`${expected}00`, expected)).toBe(false);
    expect(safeEqualHex('', expected)).toBe(false);
    expect(safeEqualHex('zz'.repeat(32), expected)).toBe(false);
    expect(safeEqualHex(expected, '')).toBe(false);
  });
});

describe('isFreshTimestamp (fenêtre de rejeu)', () => {
  const now = new Date('2026-11-24T10:00:00.000Z');
  const seconds = now.getTime() / 1000;

  it('la fenêtre est de 300 secondes, dans les deux sens', () => {
    expect(WEBHOOK_TOLERANCE_SECONDS).toBe(300);
    expect(isFreshTimestamp(seconds, now)).toBe(true);
    expect(isFreshTimestamp(seconds - 300, now)).toBe(true);
    expect(isFreshTimestamp(seconds + 300, now)).toBe(true);
  });

  it('refuse un horodatage trop ancien ou du futur lointain', () => {
    expect(isFreshTimestamp(seconds - 301, now)).toBe(false);
    expect(isFreshTimestamp(seconds + 301, now)).toBe(false);
    expect(isFreshTimestamp(0, now)).toBe(false);
  });

  it('refuse une valeur qui n’est pas un nombre fini', () => {
    expect(isFreshTimestamp(Number.NaN, now)).toBe(false);
    expect(isFreshTimestamp(Number.POSITIVE_INFINITY, now)).toBe(false);
  });
});

describe('signMockWebhook', () => {
  it('signe « horodatage.corps » et expose les deux en-têtes', () => {
    const headers = signMockWebhook(SECRET, '{"x":1}', 1_700_000_000);
    expect(headers['x-webhook-timestamp']).toBe('1700000000');
    expect(headers['x-webhook-signature']).toBe(hmacSha256Hex(SECRET, '1700000000.{"x":1}'));
  });
});
