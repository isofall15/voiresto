import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PENDING_RESET_COOKIE,
  RESET_VERIFIED_COOKIE,
  encodePendingReset,
  encodeVerifiedReset,
} from '../services/password-reset-state';

vi.mock('server-only', () => ({}));

const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';
const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';

const cookieJar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
  }),
}));
vi.mock('@/lib/env/server', () => ({ serverEnv: { APP_ENV: 'local' } }));
vi.mock('@/lib/security/services', () => ({ getHmacKey: () => HMAC_KEY }));

const { getResetView } = await import('../services/reset-view');

beforeEach(() => cookieJar.clear());

describe('getResetView : ce que la page de réinitialisation affiche', () => {
  it('sans cookie : aucune demande en cours', async () => {
    expect(await getResetView()).toEqual({ step: 'none' });
  });

  it('avec une demande en cours : l’étape du code, avec l’adresse MASQUÉE (jamais en entier)', async () => {
    cookieJar.set(
      PENDING_RESET_COOKIE,
      encodePendingReset({ email: 'awa@exemple.test', sentAt: Date.now() }, HMAC_KEY),
    );

    const view = await getResetView();

    expect(view).toEqual({ step: 'code', maskedEmail: 'a***@exemple.test' });
    expect(JSON.stringify(view)).not.toContain('awa@');
  });

  it('avec un code vérifié : l’étape du nouveau mot de passe, qui prime sur la demande en cours', async () => {
    cookieJar.set(
      PENDING_RESET_COOKIE,
      encodePendingReset({ email: 'awa@exemple.test', sentAt: Date.now() }, HMAC_KEY),
    );
    cookieJar.set(
      RESET_VERIFIED_COOKIE,
      encodeVerifiedReset(
        {
          userId: USER_ID,
          verifiedAt: Date.now(),
          accessToken: 'jeton-acces-essai-0000000000',
          refreshToken: 'jeton-rafraichissement',
        },
        HMAC_KEY,
      ),
    );

    expect(await getResetView()).toEqual({ step: 'password' });
  });

  it('cookies falsifiés, d’une autre clé ou périmés : aucune demande en cours', async () => {
    cookieJar.set(
      PENDING_RESET_COOKIE,
      encodePendingReset(
        { email: 'awa@exemple.test', sentAt: Date.now() },
        'autre-cle-hmac-0000000000000000000000',
      ),
    );
    cookieJar.set(RESET_VERIFIED_COOKIE, 'abc.def');
    expect(await getResetView()).toEqual({ step: 'none' });

    cookieJar.set(
      RESET_VERIFIED_COOKIE,
      encodeVerifiedReset(
        {
          userId: USER_ID,
          verifiedAt: Date.now() - 11 * 60_000,
          accessToken: 'jeton-acces-essai-0000000000',
          refreshToken: 'jeton-rafraichissement',
        },
        HMAC_KEY,
      ),
    );
    expect(await getResetView()).toEqual({ step: 'none' });
  });
});
