import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, RATE_LIMIT_RULES, type RateLimiter } from '@/lib/security/rate-limit';
import { decodePendingReset, PENDING_RESET_COOKIE } from '../services/password-reset-state';

vi.mock('server-only', () => ({}));

const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';
const EMAIL = 'awa@exemple.test';
const SITE_KEY = '1x00000000000000000000AA';
const SECRET_KEY = 'secret-turnstile-essai-0000000000';
const TOKEN = 'jeton-defi-essai';
const MINUTE = 60_000;

// Environnement du serveur, modifiable par les tests (Turnstile, délai minimal, environnement).
const env = vi.hoisted(() => ({
  APP_ENV: 'local' as string,
  PASSWORD_RESET_MIN_INTERVAL_SECONDS: 60,
  TURNSTILE_SITE_KEY: undefined as string | undefined,
  TURNSTILE_SECRET_KEY: undefined as string | undefined,
}));
vi.mock('@/lib/env/server', () => ({ serverEnv: env }));

// `after` de Next.js : les tâches sont mises de côté et lancées par le test, comme le ferait le serveur après la réponse.
const afterTasks = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));

// Horloge du limiteur : avancée par les tests pour franchir le délai minimal sans attendre.
let now = 1_000_000;
let limiter: RateLimiter = new MemoryRateLimiter(() => now);
let currentIp = '41.82.10.5';
let currentFetchSite: string | null = null;
vi.mock('@/lib/security/services', async () => {
  const { hmacHex } = await import('@/lib/security/hash');
  return {
    getHmacKey: () => HMAC_KEY,
    hashWithServerKey: (value: string) => hmacHex(HMAC_KEY, value),
    getRateLimiter: () => limiter,
    getRequestContext: async () => ({
      requestId: 'req_essai',
      ip: currentIp,
      ipHash: 'b'.repeat(64),
      origin: null,
      fetchSite: currentFetchSite,
    }),
  };
});

const cookieJar = new Map<string, string>();
let lastCookieOptions: Record<string, unknown> = {};
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
    getAll: () => [...cookieJar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      cookieJar.set(name, value);
      lastCookieOptions = options;
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  }),
}));

// Client Supabase ÉPHÉMÈRE (sans cookie) : la demande n'utilise que lui. Le client serveur (avec cookies) ne doit JAMAIS servir :
// s'il était appelé, le test échouerait.
const statelessAuth = { resetPasswordForEmail: vi.fn() };
vi.mock('@/lib/supabase/stateless', () => ({
  createStatelessClient: () => ({ auth: statelessAuth }),
}));
const serverClient = vi.fn(async () => {
  throw new Error(
    'La demande de réinitialisation ne doit pas utiliser le client serveur (cookies)',
  );
});
vi.mock('@/lib/supabase/server', () => ({ createClient: serverClient }));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

// Cloudflare (point d'accès de validation) : simulé.
const fetchMock = vi.fn();

const { requestPasswordResetAction } = await import('../actions/request-password-reset');

/** Lance les tâches « après la réponse » (envoi du code), comme le serveur une fois la réponse partie. */
async function runAfter(): Promise<void> {
  await Promise.all(afterTasks.splice(0).map((task) => task()));
}

const turnstileAnswer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const validInput = { email: EMAIL, website: '' };

/** Fait avancer l'horloge au-delà du délai minimal entre deux envois. */
const waitInterval = () => {
  now += 61 * 1000;
};

let logged: LogEntry[];

beforeEach(() => {
  now = 1_000_000;
  limiter = new MemoryRateLimiter(() => now);
  currentIp = '41.82.10.5';
  currentFetchSite = null;
  cookieJar.clear();
  lastCookieOptions = {};
  afterTasks.length = 0;
  Object.assign(env, {
    APP_ENV: 'local',
    PASSWORD_RESET_MIN_INTERVAL_SECONDS: 60,
    TURNSTILE_SITE_KEY: SITE_KEY,
    TURNSTILE_SECRET_KEY: SECRET_KEY,
  });
  statelessAuth.resetPasswordForEmail.mockReset().mockResolvedValue({ data: {}, error: null });
  fetchMock
    .mockReset()
    .mockImplementation(async () => turnstileAnswer({ success: true, 'error-codes': [] }));
  vi.stubGlobal('fetch', fetchMock);
  auditLog.mockReset().mockResolvedValue(true);
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

afterEach(() => {
  // Quel que soit le test : aucune adresse e-mail, aucune clé secrète, aucun jeton dans les journaux ni dans l'audit.
  const text = JSON.stringify({ logged, audit: auditLog.mock.calls });
  for (const secret of [EMAIL, 'awa@', 'exemple.test', SECRET_KEY, TOKEN]) {
    expect(text, `les journaux ou l’audit contiennent « ${secret} »`).not.toContain(secret);
  }
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setLogSink();
});

describe('requestPasswordResetAction : réponse uniforme (aucune fuite d’information)', () => {
  it('répond « sent » et pose le cookie signé de la demande (adresse + heure), httpOnly', async () => {
    const result = await requestPasswordResetAction(validInput);

    expect(result).toEqual({ ok: true, data: { status: 'sent' } });
    expect(decodePendingReset(cookieJar.get(PENDING_RESET_COOKIE), HMAC_KEY)).toMatchObject({
      email: EMAIL,
    });
    expect(lastCookieOptions).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });

  it('la réponse est la même pour un compte existant et pour un compte inconnu (le service ne dit rien, l’application non plus)', async () => {
    // Le service d'authentification répond de la même façon dans les deux cas (aucune erreur) : on le simule.
    const existing = await requestPasswordResetAction({
      email: 'existant@exemple.test',
      website: '',
    });
    waitInterval();
    const unknown = await requestPasswordResetAction({
      email: 'inconnu@exemple.test',
      website: '',
    });

    expect(existing).toEqual(unknown);
    expect(existing).toEqual({ ok: true, data: { status: 'sent' } });
  });

  it('l’appel au service d’authentification se fait APRÈS la réponse : sa durée (plus longue pour un compte existant) ne se voit pas', async () => {
    const result = await requestPasswordResetAction(validInput);

    // La réponse est partie : l'envoi n'a pas encore eu lieu.
    expect(result.ok).toBe(true);
    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(afterTasks).toHaveLength(1);

    await runAfter();

    expect(statelessAuth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith(EMAIL);
  });

  it('normalise l’adresse avant l’envoi (minuscules, sans espaces)', async () => {
    await requestPasswordResetAction({ email: '  AWA@Exemple.TEST ', website: '' });
    await runAfter();

    expect(statelessAuth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith(EMAIL);
  });

  it('une erreur du service (limite d’envoi, panne) n’est jamais montrée : elle est journalisée, la réponse reste « sent »', async () => {
    statelessAuth.resetPasswordForEmail.mockResolvedValue({
      data: null,
      error: {
        code: 'over_email_send_rate_limit',
        status: 429,
        message: `trop de messages pour ${EMAIL}`,
      },
    });

    const result = await requestPasswordResetAction(validInput);
    await runAfter();

    expect(result).toEqual({ ok: true, data: { status: 'sent' } });
    expect(logged.find((entry) => entry.event === 'password_reset_email_not_sent')).toMatchObject({
      level: 'warn',
      code: 'over_email_send_rate_limit',
      status: 429,
    });
  });

  it('une limite d’envoi du service (second envoi trop proche) n’est PAS retentée : le code précédent reste valable', async () => {
    statelessAuth.resetPasswordForEmail.mockResolvedValue({
      data: null,
      error: { code: 'over_email_send_rate_limit', status: 429, message: 'trop de messages' },
    });

    await requestPasswordResetAction(validInput);
    await runAfter();

    expect(statelessAuth.resetPasswordForEmail).toHaveBeenCalledOnce();
  });

  it('un appel qui lève une exception est journalisé en « error », retenté UNE fois, sans casser la réponse', async () => {
    vi.useFakeTimers();
    statelessAuth.resetPasswordForEmail.mockRejectedValue(new Error(`réseau coupé pour ${EMAIL}`));

    const result = await requestPasswordResetAction(validInput);
    const done = runAfter();
    await vi.advanceTimersByTimeAsync(2000);
    await done;

    expect(result).toEqual({ ok: true, data: { status: 'sent' } });
    expect(statelessAuth.resetPasswordForEmail).toHaveBeenCalledTimes(2);
    expect(logged.filter((entry) => entry.event === 'password_reset_email_failed')).toHaveLength(2);
    expect(logged.find((entry) => entry.event === 'password_reset_email_failed')).toMatchObject({
      level: 'error',
      attempt: 1,
    });
  });

  it('une erreur PASSAGÈRE du service (réponse 5xx, délai dépassé) est retentée une fois : le code part au second essai', async () => {
    vi.useFakeTimers();
    statelessAuth.resetPasswordForEmail
      .mockResolvedValueOnce({
        data: null,
        error: { name: 'AuthRetryableFetchError', code: undefined, status: 504, message: 'délai' },
      })
      .mockResolvedValueOnce({ data: {}, error: null });

    await requestPasswordResetAction(validInput);
    const done = runAfter();
    await vi.advanceTimersByTimeAsync(2000);
    await done;

    expect(statelessAuth.resetPasswordForEmail).toHaveBeenCalledTimes(2);
    expect(logged.filter((entry) => entry.event === 'password_reset_email_not_sent')).toHaveLength(
      1,
    );
    expect(logged.some((entry) => entry.level === 'error')).toBe(false);
  });

  it('une erreur passagère qui persiste : deux essais au plus, journalisés (à superviser), la réponse reste « sent »', async () => {
    vi.useFakeTimers();
    statelessAuth.resetPasswordForEmail.mockResolvedValue({
      data: null,
      error: {
        name: 'AuthApiError',
        code: 'unexpected_failure',
        status: 500,
        message: `échec pour ${EMAIL}`,
      },
    });

    const result = await requestPasswordResetAction(validInput);
    const done = runAfter();
    await vi.advanceTimersByTimeAsync(5000);
    await done;

    expect(result).toEqual({ ok: true, data: { status: 'sent' } });
    expect(statelessAuth.resetPasswordForEmail).toHaveBeenCalledTimes(2);
    expect(logged.filter((entry) => entry.event === 'password_reset_email_not_sent')).toHaveLength(
      2,
    );
  });

  it('consigne la demande dans l’audit sans adresse e-mail ni acteur (visiteur anonyme)', async () => {
    await requestPasswordResetAction(validInput);

    expect(auditLog).toHaveBeenCalledOnce();
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({
      action: 'user.password_reset_requested',
      resourceType: 'user',
      outcome: 'success',
    });
    expect(auditLog.mock.calls[0]?.[0]).not.toHaveProperty('actorId');
  });
});

describe('requestPasswordResetAction : champ piège (honeypot)', () => {
  it('un champ piège rempli reçoit la MÊME réponse, mais AUCUN e-mail n’est envoyé, et l’événement est journalisé sans adresse', async () => {
    const result = await requestPasswordResetAction({
      email: EMAIL,
      website: 'http://spam.example',
    });
    await runAfter();

    expect(result).toEqual({ ok: true, data: { status: 'sent' } });
    expect(afterTasks).toHaveLength(0);
    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(logged.find((entry) => entry.event === 'password_reset_honeypot')).toMatchObject({
      level: 'info',
    });
    // La réponse uniforme ouvre quand même la page de saisie : le cookie est posé comme pour une demande normale.
    expect(cookieJar.has(PENDING_RESET_COOKIE)).toBe(true);
  });

  it('n’appelle ni Cloudflare ni les compteurs de l’adresse : une série de demandes de robots n’use pas les tentatives de la victime', async () => {
    for (let i = 0; i < 8; i++) {
      await requestPasswordResetAction({ email: EMAIL, website: 'x' });
    }
    // Les huit demandes de robots n'ont consommé aucune des cinq tentatives de l'adresse : la première demande réelle passe.
    const real = await requestPasswordResetAction(validInput);

    expect(real).toEqual({ ok: true, data: { status: 'sent' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('un champ piège de simples espaces est aussi un champ rempli', async () => {
    await requestPasswordResetAction({ email: EMAIL, website: '  ' });
    await runAfter();

    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe('requestPasswordResetAction : cinq tentatives par heure et par adresse, défi à partir de la troisième', () => {
  it('les deux premières tentatives passent sans défi ; la troisième exige le défi avec la clé du widget, sans rien envoyer', async () => {
    expect(await requestPasswordResetAction(validInput)).toEqual({
      ok: true,
      data: { status: 'sent' },
    });
    waitInterval();
    expect(await requestPasswordResetAction(validInput)).toEqual({
      ok: true,
      data: { status: 'sent' },
    });
    waitInterval();
    await runAfter();
    statelessAuth.resetPasswordForEmail.mockClear();

    const third = await requestPasswordResetAction(validInput);
    await runAfter();

    expect(third).toEqual({ ok: true, data: { status: 'challenge_required', siteKey: SITE_KEY } });
    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('avec un jeton valable, la tentative passe : Cloudflare est interrogé avec la clé secrète et l’adresse IP, puis le code part', async () => {
    await requestPasswordResetAction(validInput);
    waitInterval();
    await requestPasswordResetAction(validInput);
    waitInterval();
    await requestPasswordResetAction(validInput); // troisième : défi requis
    statelessAuth.resetPasswordForEmail.mockClear();
    afterTasks.length = 0;

    const result = await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });
    await runAfter();

    expect(result).toEqual({ ok: true, data: { status: 'sent' } });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(JSON.parse(init.body as string)).toEqual({
      secret: SECRET_KEY,
      response: TOKEN,
      remoteip: '41.82.10.5',
    });
    expect(statelessAuth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith(EMAIL);
  });

  it('un jeton refusé par Cloudflare : « challenge_failed » avec une clé de widget, rien n’est envoyé, et le délai minimal n’est pas consommé', async () => {
    for (let i = 0; i < 2; i++) {
      await requestPasswordResetAction(validInput);
      waitInterval();
    }
    afterTasks.length = 0;
    fetchMock.mockImplementation(async () =>
      turnstileAnswer({ success: false, 'error-codes': ['invalid-input-response'] }),
    );
    statelessAuth.resetPasswordForEmail.mockClear();

    const failed = await requestPasswordResetAction({ ...validInput, captchaToken: 'jeton-faux' });
    await runAfter();

    expect(failed).toEqual({ ok: true, data: { status: 'challenge_failed', siteKey: SITE_KEY } });
    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();

    // Un nouveau défi réussi passe tout de suite : le refus du jeton n'a pas déclenché le délai minimal.
    fetchMock.mockImplementation(async () => turnstileAnswer({ success: true, 'error-codes': [] }));
    const retried = await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });
    expect(retried).toEqual({ ok: true, data: { status: 'sent' } });
  });

  it('un jeton déjà utilisé ou expiré est refusé comme un jeton faux', async () => {
    for (let i = 0; i < 2; i++) {
      await requestPasswordResetAction(validInput);
      waitInterval();
    }
    fetchMock.mockImplementation(async () =>
      turnstileAnswer({ success: false, 'error-codes': ['timeout-or-duplicate'] }),
    );

    const result = await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });

    expect(result).toEqual({ ok: true, data: { status: 'challenge_failed', siteKey: SITE_KEY } });
  });

  it('Cloudflare injoignable ou clé secrète refusée : réponse d’erreur générique, JAMAIS un laissez-passer, rien n’est envoyé', async () => {
    for (let i = 0; i < 2; i++) {
      await requestPasswordResetAction(validInput);
      waitInterval();
    }
    afterTasks.length = 0;
    statelessAuth.resetPasswordForEmail.mockClear();

    fetchMock.mockImplementation(async () => {
      throw new TypeError('fetch failed');
    });
    const down = await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });
    fetchMock.mockImplementation(async () =>
      turnstileAnswer({ success: false, 'error-codes': ['invalid-input-secret'] }),
    );
    const badSecret = await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });
    await runAfter();

    for (const result of [down, badSecret]) {
      expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    }
    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('la sixième tentative de l’heure est refusée, même avec un jeton valable, avec le temps d’attente restant', async () => {
    // Tentatives 1 et 2 : sans défi. 3 : défi requis. 4 : avec jeton. 5 : défi requis. 6 : refusée.
    await requestPasswordResetAction(validInput);
    waitInterval();
    await requestPasswordResetAction(validInput);
    waitInterval();
    await requestPasswordResetAction(validInput);
    await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });
    waitInterval();
    await requestPasswordResetAction(validInput);
    fetchMock.mockClear();

    const sixth = await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });

    expect(sixth).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    if (!sixth.ok) {
      expect(sixth.error.retryAfterSeconds).toBeGreaterThan(0);
      expect(sixth.error.retryAfterSeconds).toBeLessThanOrEqual(3600);
    }
    // Refusée AVANT le défi : Cloudflare n'est pas interrogé.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('la limite se libère après une heure', async () => {
    for (let i = 0; i < 5; i++) {
      await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });
      waitInterval();
    }
    expect(await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN })).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });

    now += 61 * MINUTE;
    const later = await requestPasswordResetAction(validInput);

    expect(later).toEqual({ ok: true, data: { status: 'sent' } });
  });

  it('la limite est PAR ADRESSE : une autre adresse, même depuis la même IP, repart de zéro', async () => {
    for (let i = 0; i < 4; i++) {
      await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });
      waitInterval();
    }

    const other = await requestPasswordResetAction({ email: 'autre@exemple.test', website: '' });

    expect(other).toEqual({ ok: true, data: { status: 'sent' } });
  });

  it('la limite est indépendante de l’adresse IP : changer d’IP ne rend pas les tentatives', async () => {
    for (let i = 0; i < 5; i++) {
      currentIp = `41.82.10.${10 + i}`;
      await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });
      waitInterval();
    }
    currentIp = '41.82.99.99';

    const sixth = await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });

    expect(sixth).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
  });

  it('sans clés Turnstile dans l’environnement, aucun défi n’est exigé ; hors du poste local, un avertissement est journalisé', async () => {
    env.TURNSTILE_SITE_KEY = undefined;
    env.TURNSTILE_SECRET_KEY = undefined;
    for (let i = 0; i < 2; i++) {
      await requestPasswordResetAction(validInput);
      waitInterval();
    }

    const third = await requestPasswordResetAction(validInput);
    expect(third).toEqual({ ok: true, data: { status: 'sent' } });
    expect(logged.some((entry) => entry.event === 'turnstile_not_configured')).toBe(false);

    env.APP_ENV = 'staging';
    waitInterval();
    const fourth = await requestPasswordResetAction(validInput);
    expect(fourth).toEqual({ ok: true, data: { status: 'sent' } });
    expect(logged.find((entry) => entry.event === 'turnstile_not_configured')).toMatchObject({
      level: 'warn',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Cloudflare n’est jamais interrogé tant que le défi n’est pas exigé (même si un jeton est envoyé)', async () => {
    const result = await requestPasswordResetAction({ ...validInput, captchaToken: TOKEN });

    expect(result).toEqual({ ok: true, data: { status: 'sent' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('requestPasswordResetAction : défi par adresse IP (demandes répétées depuis un même poste)', () => {
  it('à la sixième demande de l’heure depuis une même IP, même pour des adresses différentes, le défi est exigé', async () => {
    for (let i = 0; i < 5; i++) {
      const result = await requestPasswordResetAction({
        email: `adresse${i}@exemple.test`,
        website: '',
      });
      expect(result).toEqual({ ok: true, data: { status: 'sent' } });
    }

    const sixth = await requestPasswordResetAction({ email: 'adresse5@exemple.test', website: '' });

    expect(sixth).toEqual({ ok: true, data: { status: 'challenge_required', siteKey: SITE_KEY } });
  });

  it('la vingtième demande est la dernière acceptée depuis une même IP, la suivante est refusée (arrière-plan par IP)', async () => {
    let lastOk = 0;
    for (let i = 0; i < 25; i++) {
      const result = await requestPasswordResetAction({ email: EMAIL, website: 'robot' });
      if (result.ok) lastOk = i + 1;
      else break;
    }

    expect(lastOk).toBe(RATE_LIMIT_RULES.passwordResetByIp.limit);
  });

  it('une autre adresse IP n’est pas touchée par les demandes d’une première', async () => {
    for (let i = 0; i < 6; i++) {
      await requestPasswordResetAction({ email: `adresse${i}@exemple.test`, website: '' });
    }
    currentIp = '196.200.1.1';

    const result = await requestPasswordResetAction({ email: 'autre@exemple.test', website: '' });

    expect(result).toEqual({ ok: true, data: { status: 'sent' } });
  });
});

describe('requestPasswordResetAction : délai minimal entre deux demandes', () => {
  it('une seconde demande trop tôt est refusée avec le temps d’attente restant ; le code n’est envoyé qu’une fois', async () => {
    await requestPasswordResetAction(validInput);
    now += 20 * 1000;

    const early = await requestPasswordResetAction(validInput);
    await runAfter();

    expect(early).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    if (!early.ok) {
      expect(early.error.retryAfterSeconds).toBeGreaterThan(0);
      expect(early.error.retryAfterSeconds).toBeLessThanOrEqual(40);
    }
    expect(statelessAuth.resetPasswordForEmail).toHaveBeenCalledOnce();
  });

  it('la demande suivante passe une fois le délai écoulé', async () => {
    await requestPasswordResetAction(validInput);
    waitInterval();

    expect(await requestPasswordResetAction(validInput)).toEqual({
      ok: true,
      data: { status: 'sent' },
    });
  });

  it('le délai est celui de l’environnement (PASSWORD_RESET_MIN_INTERVAL_SECONDS)', async () => {
    env.PASSWORD_RESET_MIN_INTERVAL_SECONDS = 5;
    // Sans défi : la troisième tentative de l'heure n'en exigerait pas un autre ici (toute soumission compte, même refusée).
    env.TURNSTILE_SITE_KEY = undefined;
    env.TURNSTILE_SECRET_KEY = undefined;
    await requestPasswordResetAction(validInput);

    now += 3 * 1000;
    expect(await requestPasswordResetAction(validInput)).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
    now += 3 * 1000;
    expect(await requestPasswordResetAction(validInput)).toEqual({
      ok: true,
      data: { status: 'sent' },
    });
  });

  it('le délai est par adresse : une autre adresse n’attend pas', async () => {
    await requestPasswordResetAction(validInput);

    expect(await requestPasswordResetAction({ email: 'autre@exemple.test', website: '' })).toEqual({
      ok: true,
      data: { status: 'sent' },
    });
  });
});

describe('requestPasswordResetAction : entrée et protections de l’enveloppe', () => {
  it('refuse une adresse invalide et tout champ inconnu, sans rien envoyer ni poser de cookie', async () => {
    const invalid = await requestPasswordResetAction({ email: 'pas-une-adresse', website: '' });
    const extra = await requestPasswordResetAction({
      ...validInput,
      redirectTo: 'https://pirate.test',
    });
    await runAfter();

    expect(invalid).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(extra).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(cookieJar.size).toBe(0);
  });

  it('refuse une requête déclarée « cross-site » (CSRF)', async () => {
    currentFetchSite = 'cross-site';

    const result = await requestPasswordResetAction(validInput);
    await runAfter();

    expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_ORIGIN' } });
    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('limiteur indisponible : refus (mode fermé), aucun e-mail', async () => {
    limiter = {
      consume: async () => {
        throw new Error('magasin indisponible');
      },
    };

    const result = await requestPasswordResetAction(validInput);
    await runAfter();

    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(statelessAuth.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});
