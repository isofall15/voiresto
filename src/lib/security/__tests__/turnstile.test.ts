import { describe, expect, it, vi } from 'vitest';
import {
  TURNSTILE_TOKEN_MAX_LENGTH,
  TURNSTILE_VERIFY_URL,
  turnstileVerifyUrl,
  verifyTurnstileToken,
} from '../turnstile';

const SECRET = 'secret-essai-0000000000000000';

function answering(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe('verifyTurnstileToken : appel de Cloudflare', () => {
  it('envoie la clé secrète, le jeton et l’adresse IP au point d’accès de validation, en POST JSON', async () => {
    const fetchImpl = answering(200, { success: true, 'error-codes': [] });

    const verdict = await verifyTurnstileToken({
      token: 'jeton-essai',
      secret: SECRET,
      remoteIp: '41.82.10.5',
      verifyUrl: TURNSTILE_VERIFY_URL,
      fetchImpl,
    });

    expect(verdict).toEqual({ status: 'valid' });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      secret: SECRET,
      response: 'jeton-essai',
      remoteip: '41.82.10.5',
    });
  });

  it('n’envoie pas d’adresse IP inconnue', async () => {
    const fetchImpl = answering(200, { success: true });

    await verifyTurnstileToken({ token: 't', secret: SECRET, remoteIp: 'unknown', fetchImpl });

    expect(
      JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string),
    ).not.toHaveProperty('remoteip');
  });

  it.each([['invalid-input-response'], ['timeout-or-duplicate'], ['missing-input-response']])(
    '« %s » : jeton refusé, le défi est à refaire',
    async (code) => {
      const verdict = await verifyTurnstileToken({
        token: 't',
        secret: SECRET,
        fetchImpl: answering(200, { success: false, 'error-codes': [code] }),
      });

      expect(verdict).toEqual({ status: 'invalid', errorCodes: [code] });
    },
  );

  it.each([
    ['invalid-input-secret'],
    ['missing-input-secret'],
    ['bad-request'],
    ['internal-error'],
  ])(
    '« %s » : incident ou mauvaise configuration, JAMAIS une réussite ni un jeton refusé',
    async (code) => {
      const verdict = await verifyTurnstileToken({
        token: 't',
        secret: SECRET,
        fetchImpl: answering(200, { success: false, 'error-codes': [code] }),
      });

      expect(verdict.status).toBe('unavailable');
    },
  );

  it('un échec mêlant un code de jeton et un code d’incident est un incident', async () => {
    const verdict = await verifyTurnstileToken({
      token: 't',
      secret: SECRET,
      fetchImpl: answering(200, {
        success: false,
        'error-codes': ['invalid-input-response', 'internal-error'],
      }),
    });

    expect(verdict.status).toBe('unavailable');
  });

  it('réseau coupé, délai dépassé, réponse illisible ou inattendue : indisponible (jamais accepté)', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const timeout = vi.fn(async () => {
      throw new DOMException('délai', 'TimeoutError');
    });
    const html = vi.fn(async () => new Response('<html>erreur</html>', { status: 502 }));
    const nullBody = vi.fn(async () => new Response('null', { status: 200 }));

    for (const fetchImpl of [down, timeout, html, nullBody]) {
      const verdict = await verifyTurnstileToken({ token: 't', secret: SECRET, fetchImpl });
      expect(verdict.status).toBe('unavailable');
    }
  });

  it('une réponse « success: true » n’est la réussite que si success vaut exactement vrai', async () => {
    for (const success of ['true', 1, 'yes', null]) {
      const verdict = await verifyTurnstileToken({
        token: 't',
        secret: SECRET,
        fetchImpl: answering(200, { success, 'error-codes': [] }),
      });
      expect(verdict.status).not.toBe('valid');
    }
  });

  it('un jeton vide ou démesuré est refusé SANS appel réseau', async () => {
    const fetchImpl = answering(200, { success: true });

    const empty = await verifyTurnstileToken({ token: '', secret: SECRET, fetchImpl });
    const huge = await verifyTurnstileToken({
      token: 'x'.repeat(TURNSTILE_TOKEN_MAX_LENGTH + 1),
      secret: SECRET,
      fetchImpl,
    });

    expect(empty.status).toBe('invalid');
    expect(huge.status).toBe('invalid');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('un jeton de la taille maximale est transmis', async () => {
    const fetchImpl = answering(200, { success: true });

    await verifyTurnstileToken({
      token: 'x'.repeat(TURNSTILE_TOKEN_MAX_LENGTH),
      secret: SECRET,
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe('turnstileVerifyUrl : le faux service des tests ne remplace Cloudflare qu’en local', () => {
  const FAKE = 'http://127.0.0.1:3199/siteverify';

  it('en local, une adresse locale en HTTP remplace le point d’accès', () => {
    expect(turnstileVerifyUrl({ APP_ENV: 'local', E2E_TURNSTILE_VERIFY_URL: FAKE })).toBe(FAKE);
    expect(
      turnstileVerifyUrl({
        APP_ENV: 'local',
        E2E_TURNSTILE_VERIFY_URL: 'http://localhost:3199/siteverify',
      }),
    ).toBe('http://localhost:3199/siteverify');
  });

  it.each(['staging', 'production', undefined, ''])(
    'hors de l’environnement local (%s), la variable est SANS EFFET même si elle est posée',
    (appEnv) => {
      expect(turnstileVerifyUrl({ APP_ENV: appEnv, E2E_TURNSTILE_VERIFY_URL: FAKE })).toBe(
        TURNSTILE_VERIFY_URL,
      );
    },
  );

  it.each([
    'https://pirate.exemple.test/siteverify',
    'http://pirate.exemple.test/siteverify',
    'http://127.0.0.1.pirate.test/siteverify',
    'http://127.0.0.1:3199@pirate.test/siteverify',
    'http://localhost:3199',
    'ftp://127.0.0.1/siteverify',
    '',
  ])(
    'même en local, une adresse qui n’est pas la machine locale en HTTP est refusée (%s)',
    (override) => {
      expect(turnstileVerifyUrl({ APP_ENV: 'local', E2E_TURNSTILE_VERIFY_URL: override })).toBe(
        TURNSTILE_VERIFY_URL,
      );
    },
  );

  it('sans variable, le point d’accès est celui de Cloudflare', () => {
    expect(turnstileVerifyUrl({ APP_ENV: 'local' })).toBe(TURNSTILE_VERIFY_URL);
  });
});
