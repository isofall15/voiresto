import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLogSink, type LogEntry } from '../logger';
import { MemoryRateLimiter, checkRateLimit, type RateLimitRule } from '../rate-limit';

const KEY = 'essai-cle-hmac-00000000000000000000000';
const rule: RateLimitRule = { name: 'auth.essai', limit: 2, windowSeconds: 60, failureMode: 'closed' };
const common = { route: 'auth.essai-route', ip: '41.82.10.5', hmacKey: KEY, identifier: 'fatou.diop@exemple.com', rule };

let logged: LogEntry[];
beforeEach(() => {
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});
afterEach(() => setLogSink());

describe('refus de limitation de débit : journalisés pour la supervision (phase 31)', () => {
  it('un refus écrit « rate_limited » (règle, route, empreinte de l’IP) ; une requête acceptée n’écrit rien', async () => {
    const limiter = new MemoryRateLimiter();

    await checkRateLimit({ ...common, limiter });
    await checkRateLimit({ ...common, limiter });
    expect(logged).toEqual([]);

    const refused = await checkRateLimit({ ...common, limiter });

    expect(refused.allowed).toBe(false);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      level: 'warn',
      event: 'rate_limited',
      rule: 'auth.essai',
      route: 'auth.essai-route',
    });
    expect(logged[0]?.ipHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('ne journalise ni l’adresse IP, ni l’identifiant (adresse e-mail) de la personne refusée', async () => {
    const limiter = new MemoryRateLimiter();
    for (let index = 0; index < 3; index += 1) await checkRateLimit({ ...common, limiter });

    const line = JSON.stringify(logged);
    expect(line).not.toContain('41.82.10.5');
    expect(line).not.toContain('fatou.diop');
  });

  it('un magasin indisponible reste un incident distinct (« rate_limit_store_unavailable »), pas un refus', async () => {
    const failing = {
      consume: async () => {
        throw new Error('Redis injoignable');
      },
    };

    const decision = await checkRateLimit({ ...common, limiter: failing, timeoutMs: 20 });

    expect(decision.degraded).toBe(true);
    expect(logged.map((entry) => entry.event)).toEqual(['rate_limit_store_unavailable']);
  });
});
