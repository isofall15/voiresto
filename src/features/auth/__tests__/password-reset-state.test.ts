import { describe, expect, it } from 'vitest';
import { encodeSigned } from '@/lib/security/signed-value';
import {
  PENDING_RESET_MAX_AGE_SECONDS,
  RESET_VERIFIED_MAX_AGE_SECONDS,
  decodePendingReset,
  decodeVerifiedReset,
  encodePendingReset,
  encodeVerifiedReset,
} from '../services/password-reset-state';
import { OTP_EXPIRY_SECONDS } from '../services/otp';

const KEY = 'essai-cle-hmac-00000000000000000000000';
const OTHER_KEY = 'autre-cle-hmac-0000000000000000000000';
const NOW = 1_800_000_000_000;
const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';

describe('cookie « demande en cours »', () => {
  const value = { email: 'awa@exemple.test', sentAt: NOW };

  it('fait l’aller-retour', () => {
    expect(decodePendingReset(encodePendingReset(value, KEY), KEY, NOW)).toEqual(value);
  });

  it('refuse une autre clé, une valeur modifiée, absente ou mal formée', () => {
    const token = encodePendingReset(value, KEY);

    expect(decodePendingReset(token, OTHER_KEY, NOW)).toBeNull();
    expect(decodePendingReset(`${token}x`, KEY, NOW)).toBeNull();
    expect(decodePendingReset(undefined, KEY, NOW)).toBeNull();
    expect(decodePendingReset('abc', KEY, NOW)).toBeNull();
  });

  it('vaut une heure : refusé au-delà, accepté juste avant', () => {
    const token = encodePendingReset(value, KEY);
    const limit = PENDING_RESET_MAX_AGE_SECONDS * 1000;

    expect(decodePendingReset(token, KEY, NOW + limit)).toEqual(value);
    expect(decodePendingReset(token, KEY, NOW + limit + 1)).toBeNull();
  });

  it('refuse une heure d’envoi dans le futur (au-delà d’une minute de dérive)', () => {
    const future = encodePendingReset({ ...value, sentAt: NOW + 61_000 }, KEY);
    const drift = encodePendingReset({ ...value, sentAt: NOW + 59_000 }, KEY);

    expect(decodePendingReset(future, KEY, NOW)).toBeNull();
    expect(decodePendingReset(drift, KEY, NOW)).not.toBeNull();
  });

  it('n’accepte pas la valeur signée pour un autre usage : le cookie « code vérifié » n’ouvre pas la demande, et inversement', () => {
    const verified = encodeVerifiedReset(
      {
        userId: USER_ID,
        verifiedAt: NOW,
        accessToken: 'jeton-acces-essai-0000000000',
        refreshToken: 'jeton-rafraichissement',
      },
      KEY,
    );
    const pending = encodePendingReset(value, KEY);

    expect(decodePendingReset(verified, KEY, NOW)).toBeNull();
    expect(decodeVerifiedReset(pending, KEY, NOW)).toBeNull();
  });

  it('refuse une charge utile signée mais invalide (adresse trop courte, champ en plus)', () => {
    const short = encodeSigned('pending-reset:', { e: 'a', t: NOW }, KEY);
    const extra = encodeSigned(
      'pending-reset:',
      { e: 'awa@exemple.test', t: NOW, admin: true },
      KEY,
    );

    expect(decodePendingReset(short, KEY, NOW)).toBeNull();
    expect(decodePendingReset(extra, KEY, NOW)).toBeNull();
  });
});

describe('cookie « code vérifié »', () => {
  const value = {
    userId: USER_ID,
    verifiedAt: NOW,
    accessToken: 'jeton-acces-essai-0000000000',
    refreshToken: 'jeton-rafraichissement',
  };

  it('fait l’aller-retour', () => {
    expect(decodeVerifiedReset(encodeVerifiedReset(value, KEY), KEY, NOW)).toEqual(value);
  });

  it('vaut dix minutes, comme un code : refusé au-delà, accepté juste avant', () => {
    const token = encodeVerifiedReset(value, KEY);
    const limit = RESET_VERIFIED_MAX_AGE_SECONDS * 1000;

    expect(RESET_VERIFIED_MAX_AGE_SECONDS).toBe(OTP_EXPIRY_SECONDS);
    expect(decodeVerifiedReset(token, KEY, NOW + limit)).toEqual(value);
    expect(decodeVerifiedReset(token, KEY, NOW + limit + 1)).toBeNull();
  });

  it('refuse une autre clé, un identifiant qui n’est pas un uuid et une valeur modifiée', () => {
    const token = encodeVerifiedReset(value, KEY);
    const notUuid = encodeSigned('reset-verified:', { u: 'admin', t: NOW }, KEY);

    expect(decodeVerifiedReset(token, OTHER_KEY, NOW)).toBeNull();
    expect(decodeVerifiedReset(notUuid, KEY, NOW)).toBeNull();
    expect(decodeVerifiedReset(`${token}0`, KEY, NOW)).toBeNull();
  });

  it('porte les jetons de la session du code, et refuse une ancienne forme sans jetons ou avec des jetons démesurés', () => {
    const decoded = decodeVerifiedReset(encodeVerifiedReset(value, KEY), KEY, NOW);
    const withoutTokens = encodeSigned('reset-verified:', { u: USER_ID, t: NOW }, KEY);
    const hugeToken = encodeSigned(
      'reset-verified:',
      { u: USER_ID, t: NOW, a: 'x'.repeat(3001), r: 'r' },
      KEY,
    );

    expect(decoded).toMatchObject({
      accessToken: value.accessToken,
      refreshToken: value.refreshToken,
    });
    expect(decodeVerifiedReset(withoutTokens, KEY, NOW)).toBeNull();
    expect(decodeVerifiedReset(hugeToken, KEY, NOW)).toBeNull();
  });

  it('refuse d’écrire un cookie trop volumineux (le navigateur le refuserait en silence)', () => {
    expect(() =>
      encodeVerifiedReset(
        { ...value, accessToken: 'x'.repeat(3000), refreshToken: 'r'.repeat(500) },
        KEY,
      ),
    ).toThrow(/trop volumineux/);
    // Un jeton d'accès réaliste (environ 1 Ko) tient largement.
    expect(() =>
      encodeVerifiedReset({ ...value, accessToken: 'x'.repeat(1200) }, KEY),
    ).not.toThrow();
  });

  it('refuse une heure de vérification dans le futur', () => {
    const future = encodeVerifiedReset({ ...value, verifiedAt: NOW + 120_000 }, KEY);

    expect(decodeVerifiedReset(future, KEY, NOW)).toBeNull();
  });
});
