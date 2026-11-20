import { beforeEach, describe, expect, it } from 'vitest';
import { RateLimitedError } from '../errors';
import { setLogSink, type LogEntry } from '../logger';
import {
  MemoryRateLimiter,
  RATE_LIMIT_RULES,
  buildRateLimitKey,
  checkRateLimit,
  enforceRateLimit,
  type RateLimitRule,
  type RateLimiter,
} from '../rate-limit';

const KEY = 'essai-cle-hmac-00000000000000000000000';
const rule: RateLimitRule = { name: 'essai', limit: 3, windowSeconds: 60, failureMode: 'closed' };

let now: number;
let limiter: MemoryRateLimiter;

beforeEach(() => {
  now = 1_000_000;
  limiter = new MemoryRateLimiter(() => now);
  // Les incidents simulés ne doivent pas polluer la sortie des tests.
  setLogSink(() => undefined);
});

describe('MemoryRateLimiter : fenêtre glissante', () => {
  it('accepte jusqu’à la limite puis refuse', async () => {
    const decisions = [];
    for (let i = 0; i < 4; i++) decisions.push(await limiter.consume('k', rule));

    expect(decisions.map((d) => d.allowed)).toEqual([true, true, true, false]);
    expect(decisions.map((d) => d.remaining)).toEqual([2, 1, 0, 0]);
  });

  it('indique combien de secondes attendre avant le déblocage', async () => {
    for (let i = 0; i < 3; i++) await limiter.consume('k', rule);
    now += 20_000;

    const decision = await limiter.consume('k', rule);
    expect(decision.allowed).toBe(false);
    expect(decision.retryAfterSeconds).toBe(40);
  });

  it('débloque quand la fenêtre est écoulée', async () => {
    for (let i = 0; i < 3; i++) await limiter.consume('k', rule);
    expect((await limiter.consume('k', rule)).allowed).toBe(false);

    now += 60_001;
    const decision = await limiter.consume('k', rule);
    expect(decision.allowed).toBe(true);
    expect(decision.remaining).toBe(2);
  });

  it('fait glisser la fenêtre : seules les requêtes récentes comptent', async () => {
    await limiter.consume('k', rule);
    now += 40_000;
    await limiter.consume('k', rule);
    await limiter.consume('k', rule);
    expect((await limiter.consume('k', rule)).allowed).toBe(false);

    // La première requête (à t = 0) sort de la fenêtre à t = 60 s : une place se libère.
    now += 21_000;
    expect((await limiter.consume('k', rule)).allowed).toBe(true);
  });

  it('compte chaque clé séparément', async () => {
    for (let i = 0; i < 3; i++) await limiter.consume('a', rule);

    expect((await limiter.consume('a', rule)).allowed).toBe(false);
    expect((await limiter.consume('b', rule)).allowed).toBe(true);
  });

  it('une requête refusée ne prolonge pas le blocage', async () => {
    for (let i = 0; i < 3; i++) await limiter.consume('k', rule);
    now += 30_000;
    await limiter.consume('k', rule); // refusée
    now += 30_001;

    expect((await limiter.consume('k', rule)).allowed).toBe(true);
  });

  it('reset oublie un compteur ou tous', async () => {
    for (let i = 0; i < 3; i++) await limiter.consume('k', rule);
    limiter.reset('k');
    expect((await limiter.consume('k', rule)).allowed).toBe(true);

    for (let i = 0; i < 3; i++) await limiter.consume('autre', rule);
    limiter.reset();
    expect((await limiter.consume('autre', rule)).allowed).toBe(true);
  });
});

describe('buildRateLimitKey : clé composée, sans donnée personnelle en clair', () => {
  const base = { rule, route: 'auth.login', ip: '41.82.10.5', hmacKey: KEY };

  it('compose règle, route, identifiant condensé et IP condensée', () => {
    const key = buildRateLimitKey({ ...base, identifier: 'awa@exemple.sn' });
    const [name, route, identifier, ip] = key.split('|');

    expect(name).toBe('essai');
    expect(route).toBe('auth.login');
    expect(identifier).toMatch(/^[0-9a-f]{64}$/);
    expect(ip).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain('awa@exemple.sn');
    expect(key).not.toContain('41.82.10.5');
  });

  it('donne la même clé quelle que soit la casse ou les espaces de l’identifiant', () => {
    const a = buildRateLimitKey({ ...base, identifier: 'Awa@Exemple.sn' });
    const b = buildRateLimitKey({ ...base, identifier: '  awa@exemple.sn ' });

    expect(a).toBe(b);
  });

  it('distingue deux identifiants, deux adresses et deux routes', () => {
    const reference = buildRateLimitKey({ ...base, identifier: 'a@x.sn' });

    expect(buildRateLimitKey({ ...base, identifier: 'b@x.sn' })).not.toBe(reference);
    expect(buildRateLimitKey({ ...base, identifier: 'a@x.sn', ip: '41.82.10.6' })).not.toBe(
      reference,
    );
    expect(buildRateLimitKey({ ...base, identifier: 'a@x.sn', route: 'auth.signup' })).not.toBe(
      reference,
    );
  });

  it('utilise « anonymous » sans identifiant et change avec la clé HMAC', () => {
    expect(buildRateLimitKey(base).split('|')[2]).toBe('anonymous');
    expect(buildRateLimitKey({ ...base, hmacKey: `${KEY}x` })).not.toBe(buildRateLimitKey(base));
  });
});

/** Magasin en panne : simule Redis indisponible (erreur) ou lent (jamais de réponse). */
const failing: RateLimiter = {
  consume: async () => {
    throw new Error('Redis injoignable');
  },
};
const hanging: RateLimiter = { consume: () => new Promise(() => undefined) };

describe('checkRateLimit : repli quand le magasin est indisponible', () => {
  const common = { route: 'r', ip: '41.82.10.5', hmacKey: KEY, timeoutMs: 20 };

  it('mode fermé : refuse la requête et journalise l’incident', async () => {
    const logged: LogEntry[] = [];
    setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));

    const decision = await checkRateLimit({
      ...common,
      limiter: failing,
      rule: { ...rule, failureMode: 'closed' },
    });

    expect(decision).toMatchObject({ allowed: false, degraded: true });
    expect(decision.retryAfterSeconds).toBeGreaterThan(0);
    expect(logged[0]).toMatchObject({
      event: 'rate_limit_store_unavailable',
      failureMode: 'closed',
    });
    // L'adresse IP n'apparaît jamais en clair dans le journal.
    expect(JSON.stringify(logged)).not.toContain('41.82.10.5');
  });

  it('mode ouvert : accepte la requête et journalise l’incident', async () => {
    const logged: LogEntry[] = [];
    setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));

    const decision = await checkRateLimit({
      ...common,
      limiter: failing,
      rule: { ...rule, failureMode: 'open' },
    });

    expect(decision).toMatchObject({ allowed: true, degraded: true });
    expect(logged[0]).toMatchObject({ event: 'rate_limit_store_unavailable', failureMode: 'open' });
  });

  it('un magasin trop lent est traité comme indisponible', async () => {
    const closed = await checkRateLimit({
      ...common,
      limiter: hanging,
      rule: { ...rule, failureMode: 'closed' },
    });
    const open = await checkRateLimit({
      ...common,
      limiter: hanging,
      rule: { ...rule, failureMode: 'open' },
    });

    expect(closed.allowed).toBe(false);
    expect(open.allowed).toBe(true);
  });

  it('un magasin sain décide normalement', async () => {
    const decision = await checkRateLimit({ ...common, limiter, rule });

    expect(decision).toMatchObject({ allowed: true, remaining: 2 });
    expect(decision.degraded).toBeUndefined();
  });
});

describe('enforceRateLimit', () => {
  const input = { route: 'r', ip: '41.82.10.5', hmacKey: KEY, rule };

  it('laisse passer sous la limite', async () => {
    await expect(enforceRateLimit({ ...input, limiter })).resolves.toMatchObject({ allowed: true });
  });

  it('lève RateLimitedError avec le délai d’attente quand la limite est atteinte', async () => {
    for (let i = 0; i < 3; i++) await enforceRateLimit({ ...input, limiter });

    const error = await enforceRateLimit({ ...input, limiter }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).retryAfterSeconds).toBeGreaterThan(0);
  });

  it('lève aussi quand le magasin est en panne en mode fermé', async () => {
    await expect(
      enforceRateLimit({ ...input, limiter: failing, timeoutMs: 20 }),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('RATE_LIMIT_RULES : valeurs de l’ADR-007', () => {
  it('les routes d’authentification et d’écriture sont fermées, la lecture publique est ouverte', () => {
    expect(RATE_LIMIT_RULES.login.failureMode).toBe('closed');
    expect(RATE_LIMIT_RULES.passwordReset.failureMode).toBe('closed');
    expect(RATE_LIMIT_RULES.verifyCode.failureMode).toBe('closed');
    expect(RATE_LIMIT_RULES.resendCode.failureMode).toBe('closed');
    expect(RATE_LIMIT_RULES.signup.failureMode).toBe('closed');
    expect(RATE_LIMIT_RULES.upload.failureMode).toBe('closed');
    expect(RATE_LIMIT_RULES.publicSearch.failureMode).toBe('open');
    expect(RATE_LIMIT_RULES.publicRead.failureMode).toBe('open');
  });

  it('chaque règle a un nom unique', () => {
    const names = Object.values(RATE_LIMIT_RULES).map((entry) => entry.name);

    expect(new Set(names).size).toBe(names.length);
  });

  it('la connexion autorise 5 essais par 15 minutes', () => {
    expect(RATE_LIMIT_RULES.login).toMatchObject({ limit: 5, windowSeconds: 900 });
  });
});
