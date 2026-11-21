import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RateLimitedError } from '@/lib/security/errors';
import { setLogSink } from '@/lib/security/logger';
import { MemoryRateLimiter, RATE_LIMIT_RULES, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let now = 1_000_000;
let limiter: RateLimiter = new MemoryRateLimiter(() => now);
let currentIp = '41.82.10.5';
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => HMAC_KEY,
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: currentIp,
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

const { checkIpRateLimit, enforceEmailRateLimit, enforceUserRateLimit } =
  await import('../services/email-rate-limit');

beforeEach(() => {
  now = 1_000_000;
  limiter = new MemoryRateLimiter(() => now);
  currentIp = '41.82.10.5';
  setLogSink(() => undefined);
});

describe('règles de limitation de la récupération du mot de passe (ADR-007)', () => {
  it('reprennent les valeurs du prompt 12 : cinq tentatives par heure par adresse, délai minimal, essais du code, changement du profil', () => {
    expect(RATE_LIMIT_RULES.passwordReset).toMatchObject({
      limit: 5,
      windowSeconds: 3600,
      failureMode: 'closed',
    });
    expect(RATE_LIMIT_RULES.passwordResetByIp).toMatchObject({
      limit: 20,
      windowSeconds: 3600,
      failureMode: 'closed',
    });
    expect(RATE_LIMIT_RULES.passwordResetChallengeByIp).toMatchObject({
      limit: 5,
      windowSeconds: 3600,
    });
    expect(RATE_LIMIT_RULES.passwordResetInterval).toMatchObject({
      limit: 1,
      windowSeconds: 60,
      failureMode: 'closed',
    });
    expect(RATE_LIMIT_RULES.resetCode).toMatchObject({
      limit: 5,
      windowSeconds: 600,
      failureMode: 'closed',
    });
    expect(RATE_LIMIT_RULES.resetCodeByIp).toMatchObject({
      limit: 30,
      windowSeconds: 600,
      failureMode: 'closed',
    });
    expect(RATE_LIMIT_RULES.passwordChange).toMatchObject({
      limit: 5,
      windowSeconds: 900,
      failureMode: 'closed',
    });
  });

  it('chaque règle a un nom propre : les compteurs ne se mélangent jamais', () => {
    const names = Object.values(RATE_LIMIT_RULES).map((rule) => rule.name);

    expect(new Set(names).size).toBe(names.length);
  });
});

describe('enforceEmailRateLimit : cinq tentatives par heure et par adresse', () => {
  it('accepte cinq tentatives, refuse la sixième avec le temps d’attente, rend les tentatives restantes', async () => {
    const remaining: number[] = [];
    for (let i = 0; i < 5; i++) {
      const decision = await enforceEmailRateLimit(
        RATE_LIMIT_RULES.passwordReset,
        'auth.essai',
        'awa@exemple.test',
      );
      remaining.push(decision.remaining);
      now += 10 * MINUTE;
    }

    expect(remaining).toEqual([4, 3, 2, 1, 0]);
    const sixth = await enforceEmailRateLimit(
      RATE_LIMIT_RULES.passwordReset,
      'auth.essai',
      'awa@exemple.test',
    ).catch((error: unknown) => error);
    expect(sixth).toBeInstanceOf(RateLimitedError);
    // La plus ancienne tentative date de 50 minutes : le déblocage se fait dans dix minutes.
    expect((sixth as RateLimitedError).retryAfterSeconds).toBe(600);
  });

  it('se débloque quand la plus ancienne tentative sort de la fenêtre d’une heure', async () => {
    for (let i = 0; i < 5; i++)
      await enforceEmailRateLimit(RATE_LIMIT_RULES.passwordReset, 'auth.essai', 'awa@exemple.test');

    now += HOUR + 1;

    await expect(
      enforceEmailRateLimit(RATE_LIMIT_RULES.passwordReset, 'auth.essai', 'awa@exemple.test'),
    ).resolves.toMatchObject({ allowed: true, remaining: 4 });
  });

  it('ne dépend pas de l’adresse IP (attaque distribuée) ni de la casse de l’adresse', async () => {
    for (let i = 0; i < 5; i++) {
      currentIp = `41.82.10.${i}`;
      await enforceEmailRateLimit(
        RATE_LIMIT_RULES.passwordReset,
        'auth.essai',
        i % 2 ? 'AWA@exemple.test' : 'awa@exemple.test',
      );
    }
    currentIp = '196.200.1.1';

    await expect(
      enforceEmailRateLimit(RATE_LIMIT_RULES.passwordReset, 'auth.essai', '  Awa@Exemple.test '),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it('est propre à chaque adresse', async () => {
    for (let i = 0; i < 5; i++)
      await enforceEmailRateLimit(RATE_LIMIT_RULES.passwordReset, 'auth.essai', 'awa@exemple.test');

    await expect(
      enforceEmailRateLimit(RATE_LIMIT_RULES.passwordReset, 'auth.essai', 'autre@exemple.test'),
    ).resolves.toMatchObject({ allowed: true });
  });

  it('le délai minimal : une seule demande par fenêtre, la fenêtre étant celle donnée par l’environnement', async () => {
    const rule = { ...RATE_LIMIT_RULES.passwordResetInterval, windowSeconds: 10 };

    await enforceEmailRateLimit(rule, 'auth.essai-delai', 'awa@exemple.test');
    now += 4_000;
    const early = await enforceEmailRateLimit(rule, 'auth.essai-delai', 'awa@exemple.test').catch(
      (e: unknown) => e,
    );
    expect((early as RateLimitedError).retryAfterSeconds).toBe(6);

    now += 7_000;
    await expect(
      enforceEmailRateLimit(rule, 'auth.essai-delai', 'awa@exemple.test'),
    ).resolves.toMatchObject({ allowed: true });
  });

  it('refuse (mode fermé) quand le magasin de limitation est indisponible', async () => {
    limiter = {
      consume: async () => {
        throw new Error('magasin indisponible');
      },
    };

    await expect(
      enforceEmailRateLimit(RATE_LIMIT_RULES.passwordReset, 'auth.essai', 'awa@exemple.test'),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('checkIpRateLimit : seuil par adresse IP, qui ne bloque jamais', () => {
  it('rend « refusé » à partir de la sixième demande de l’heure, sans jamais lever d’erreur', async () => {
    const allowed: boolean[] = [];
    for (let i = 0; i < 8; i++) {
      const decision = await checkIpRateLimit(
        RATE_LIMIT_RULES.passwordResetChallengeByIp,
        'auth.essai-seuil',
      );
      allowed.push(decision.allowed);
    }

    expect(allowed).toEqual([true, true, true, true, true, false, false, false]);
  });

  it('est propre à chaque adresse IP', async () => {
    for (let i = 0; i < 6; i++)
      await checkIpRateLimit(RATE_LIMIT_RULES.passwordResetChallengeByIp, 'auth.essai-seuil');
    currentIp = '196.200.1.1';

    await expect(
      checkIpRateLimit(RATE_LIMIT_RULES.passwordResetChallengeByIp, 'auth.essai-seuil'),
    ).resolves.toMatchObject({ allowed: true });
  });

  it('se libère après une heure', async () => {
    for (let i = 0; i < 6; i++)
      await checkIpRateLimit(RATE_LIMIT_RULES.passwordResetChallengeByIp, 'auth.essai-seuil');
    now += HOUR + 1;

    await expect(
      checkIpRateLimit(RATE_LIMIT_RULES.passwordResetChallengeByIp, 'auth.essai-seuil'),
    ).resolves.toMatchObject({ allowed: true });
  });

  it('magasin indisponible : le résultat est « refusé » (le défi est exigé, jamais un laissez-passer), sans erreur', async () => {
    limiter = {
      consume: async () => {
        throw new Error('magasin indisponible');
      },
    };

    await expect(
      checkIpRateLimit(RATE_LIMIT_RULES.passwordResetChallengeByIp, 'auth.essai-seuil'),
    ).resolves.toMatchObject({ allowed: false, degraded: true });
  });
});

describe('enforceUserRateLimit : cinq essais par quinze minutes et par compte', () => {
  const USER_A = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
  const USER_B = '7c2a9e10-5b3d-4f6a-9c8e-1d2f3a4b5c6d';

  it('refuse le sixième essai, quelle que soit l’adresse IP, et se libère après quinze minutes', async () => {
    for (let i = 0; i < 5; i++) {
      currentIp = `41.82.10.${i}`;
      await enforceUserRateLimit(RATE_LIMIT_RULES.passwordChange, 'auth.essai-profil', USER_A);
    }
    currentIp = '196.200.1.1';
    await expect(
      enforceUserRateLimit(RATE_LIMIT_RULES.passwordChange, 'auth.essai-profil', USER_A),
    ).rejects.toBeInstanceOf(RateLimitedError);

    now += 15 * MINUTE + 1;
    await expect(
      enforceUserRateLimit(RATE_LIMIT_RULES.passwordChange, 'auth.essai-profil', USER_A),
    ).resolves.toMatchObject({ allowed: true });
  });

  it('est propre à chaque compte', async () => {
    for (let i = 0; i < 5; i++)
      await enforceUserRateLimit(RATE_LIMIT_RULES.passwordChange, 'auth.essai-profil', USER_A);

    await expect(
      enforceUserRateLimit(RATE_LIMIT_RULES.passwordChange, 'auth.essai-profil', USER_B),
    ).resolves.toMatchObject({ allowed: true });
  });
});
