import { describe, expect, it } from 'vitest';
import { hmacHex } from '@/lib/security/hash';
import {
  decodePending,
  encodePending,
  PENDING_MAX_AGE_SECONDS,
  type PendingVerification,
} from '../services/pending-verification';

const KEY = 'essai-cle-de-signature-00000000000000';
const NOW = 1_800_000_000_000;
const VALUE: PendingVerification = { email: 'awa@exemple.test', sentAt: NOW - 5_000 };

/** Fabrique un cookie dont la signature est VALIDE pour une charge utile choisie (pour éprouver la lecture). */
function signedWith(payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${hmacHex(KEY, `pending-verification:${body}`)}`;
}

describe('cookie de vérification en cours : aller-retour', () => {
  it('relit exactement ce qui a été écrit', () => {
    expect(decodePending(encodePending(VALUE, KEY), KEY, NOW)).toEqual(VALUE);
  });

  it('ne contient aucun caractère interdit dans une valeur de cookie', () => {
    expect(encodePending(VALUE, KEY)).toMatch(/^[A-Za-z0-9_-]+\.[0-9a-f]{64}$/);
  });
});

describe('cookie de vérification en cours : refus', () => {
  it('absent ou vide', () => {
    expect(decodePending(undefined, KEY, NOW)).toBeNull();
    expect(decodePending('', KEY, NOW)).toBeNull();
  });

  it('signé avec une autre clé', () => {
    expect(decodePending(encodePending(VALUE, 'une-autre-cle'), KEY, NOW)).toBeNull();
  });

  it('charge utile modifiée (autre adresse) avec l’ancienne signature', () => {
    const [, signature] = encodePending(VALUE, KEY).split('.');
    const forged = Buffer.from(
      JSON.stringify({ e: 'victime@exemple.test', t: VALUE.sentAt }),
      'utf8',
    ).toString('base64url');

    expect(decodePending(`${forged}.${signature}`, KEY, NOW)).toBeNull();
  });

  it('signature modifiée d’un seul caractère', () => {
    const token = encodePending(VALUE, KEY);
    const tampered = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`;

    expect(decodePending(tampered, KEY, NOW)).toBeNull();
  });

  it.each(['pas-de-point', 'a.b.c', '.', 'a.', '.b', 'zzz.zzz'])('mal formé : « %s »', (token) => {
    expect(decodePending(token, KEY, NOW)).toBeNull();
  });

  it('signature d’une longueur inattendue', () => {
    const [payload] = encodePending(VALUE, KEY).split('.');

    expect(decodePending(`${payload}.abcd`, KEY, NOW)).toBeNull();
  });

  it('signature réutilisée pour un autre usage de la même clé (préfixe de domaine)', () => {
    const body = Buffer.from(JSON.stringify({ e: VALUE.email, t: VALUE.sentAt }), 'utf8').toString(
      'base64url',
    );
    const foreign = `${body}.${hmacHex(KEY, body)}`;

    expect(decodePending(foreign, KEY, NOW)).toBeNull();
  });

  it.each([
    ['adresse absente', { t: NOW }],
    ['heure absente', { e: 'awa@exemple.test' }],
    ['heure en texte', { e: 'awa@exemple.test', t: 'maintenant' }],
    ['adresse en nombre', { e: 12, t: NOW }],
    ['champ en trop', { e: 'awa@exemple.test', t: NOW, admin: true }],
    ['tableau', ['awa@exemple.test', NOW]],
    ['nul', null],
    ['heure négative', { e: 'awa@exemple.test', t: -1 }],
    ['heure décimale', { e: 'awa@exemple.test', t: 1.5 }],
  ])('charge utile signée mais invalide : %s', (_label, payload) => {
    expect(decodePending(signedWith(payload), KEY, NOW)).toBeNull();
  });

  it('charge utile qui n’est pas du JSON (signée)', () => {
    const body = Buffer.from('pas du json', 'utf8').toString('base64url');

    expect(
      decodePending(`${body}.${hmacHex(KEY, `pending-verification:${body}`)}`, KEY, NOW),
    ).toBeNull();
  });
});

describe('cookie de vérification en cours : durée de vie', () => {
  it('encore valable juste avant 24 heures', () => {
    const old: PendingVerification = {
      email: VALUE.email,
      sentAt: NOW - PENDING_MAX_AGE_SECONDS * 1000,
    };

    expect(decodePending(encodePending(old, KEY), KEY, NOW)).toEqual(old);
  });

  it('refusé juste après 24 heures', () => {
    const old: PendingVerification = {
      email: VALUE.email,
      sentAt: NOW - PENDING_MAX_AGE_SECONDS * 1000 - 1,
    };

    expect(decodePending(encodePending(old, KEY), KEY, NOW)).toBeNull();
  });

  it('une heure d’envoi dans le futur (au-delà d’une minute de dérive) est refusée', () => {
    expect(
      decodePending(encodePending({ ...VALUE, sentAt: NOW + 61_000 }, KEY), KEY, NOW),
    ).toBeNull();
    expect(
      decodePending(encodePending({ ...VALUE, sentAt: NOW + 30_000 }, KEY), KEY, NOW),
    ).not.toBeNull();
  });
});
