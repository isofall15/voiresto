import { describe, expect, it } from 'vitest';
import { MAX_ALERTS_PER_HOUR, createAlertStore, type AlertRedis } from '../alert-store';

/** Redis simulé : SET NX EX, INCR, EXPIRE ; peut être mis en panne. */
function fakeRedis() {
  const values = new Map<string, string>();
  const counters = new Map<string, number>();
  const expirations: Array<{ key: string; seconds: number }> = [];
  let broken = false;
  const redis: AlertRedis = {
    async set(key, value, options) {
      if (broken) throw new Error('Redis en panne');
      if (options.nx && values.has(key)) return null;
      values.set(key, value);
      return 'OK';
    },
    async incr(key) {
      if (broken) throw new Error('Redis en panne');
      const next = (counters.get(key) ?? 0) + 1;
      counters.set(key, next);
      return next;
    },
    async expire(key, seconds) {
      if (broken) throw new Error('Redis en panne');
      expirations.push({ key, seconds });
    },
  };
  return {
    redis,
    expirations,
    keys: () => [...values.keys(), ...counters.keys()],
    breakIt: () => {
      broken = true;
    },
  };
}

describe('magasin d’alertes en mémoire (sans Redis)', () => {
  it('une même alerte ne part qu’une fois par heure', async () => {
    let now = Date.UTC(2026, 11, 10, 10, 0, 0);
    const store = createAlertStore({ now: () => now });

    expect(await store.claim('immediate:server_error')).toBe(true);
    expect(await store.claim('immediate:server_error')).toBe(false);
    expect(await store.claim('immediate:cron_failed')).toBe(true);

    now += 3601 * 1000;
    expect(await store.claim('immediate:server_error')).toBe(true);
  });

  it('plafonne le nombre d’alertes par heure, puis repart à l’heure suivante', async () => {
    let now = Date.UTC(2026, 11, 10, 10, 5, 0);
    const store = createAlertStore({ now: () => now });

    for (let index = 0; index < MAX_ALERTS_PER_HOUR; index += 1) expect(await store.budget()).toBe(true);
    expect(await store.budget()).toBe(false);

    now = Date.UTC(2026, 11, 10, 11, 0, 1);
    expect(await store.budget()).toBe(true);
  });

  it('compte dans une fenêtre fixe, puis recommence à la fenêtre suivante', async () => {
    let now = Date.UTC(2026, 11, 10, 10, 0, 0);
    const store = createAlertStore({ now: () => now });

    expect(await store.count('rate_limited', 600)).toBe(1);
    expect(await store.count('rate_limited', 600)).toBe(2);
    expect(await store.count('autre', 600)).toBe(1);

    now += 600 * 1000;
    expect(await store.count('rate_limited', 600)).toBe(1);
  });
});

describe('magasin d’alertes avec Redis', () => {
  it('partage les compteurs et les verrous par des clés préfixées, avec expiration', async () => {
    const { redis, keys, expirations } = fakeRedis();
    const store = createAlertStore({ redis, now: () => Date.UTC(2026, 11, 10, 10, 0, 0) });

    expect(await store.claim('immediate:server_error')).toBe(true);
    expect(await store.claim('immediate:server_error')).toBe(false);
    expect(await store.budget()).toBe(true);
    expect(await store.count('rate_limited', 600)).toBe(1);

    expect(keys().every((key) => key.startsWith('nearesto:alert:'))).toBe(true);
    // Les compteurs expirent seuls : aucun encombrement de Redis.
    expect(expirations.length).toBe(2);
    expect(expirations.every(({ seconds }) => seconds > 0)).toBe(true);
  });

  it('si Redis tombe, se replie sur la mémoire de l’instance (mieux vaut une alerte en double qu’aucune)', async () => {
    const { redis, breakIt } = fakeRedis();
    const store = createAlertStore({ redis });
    breakIt();

    expect(await store.claim('immediate:server_error')).toBe(true);
    expect(await store.claim('immediate:server_error')).toBe(false);
    expect(await store.budget()).toBe(true);
    expect(await store.count('rate_limited', 600)).toBe(1);
    expect(await store.count('rate_limited', 600)).toBe(2);
  });
});
