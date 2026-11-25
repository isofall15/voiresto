import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExpirationJobSummary } from '../services/expiration-job';

vi.mock('server-only', () => ({}));

const SECRET = 'essai-secret-de-tache-0123456789abcdef';

vi.mock('@/lib/env/server', () => ({
  serverEnv: { CRON_SECRET: 'essai-secret-de-tache-0123456789abcdef' },
}));

const runExpirationJob = vi.fn();
vi.mock('../services/expiration-job', () => ({ runExpirationJob }));

const logged: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
vi.mock('@/lib/security/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'info', event, fields }),
    warn: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'warn', event, fields }),
    error: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'error', event, fields }),
  },
}));

const route = await import('@/app/api/cron/expire-subscriptions/route');
const { handleExpireSubscriptionsCron } = await import('../services/cron-route');

const URL = 'https://nearesto.test/api/cron/expire-subscriptions';
const call = (init: RequestInit = {}) => new Request(URL, { method: 'GET', ...init });
const withSecret = (secret: string = SECRET) => ({
  headers: { authorization: `Bearer ${secret}` },
});

function summary(overrides: Partial<ExpirationJobSummary> = {}): ExpirationJobSummary {
  return {
    ok: true,
    status: 'succeeded',
    expired: 3,
    expirationFailures: 0,
    remindersCreated: 4,
    emailsSent: 2,
    emailsFailed: 0,
    emailsSkipped: null,
    truncated: false,
    failedSteps: [],
    ...overrides,
  };
}

beforeEach(() => {
  runExpirationJob.mockReset();
  runExpirationJob.mockResolvedValue(summary());
  logged.length = 0;
});

describe('GET /api/cron/expire-subscriptions : le secret est la seule porte', () => {
  it('refuse un appel SANS en-tête : 401, aucun corps, la tâche n’est pas lancée', async () => {
    const response = await route.GET(call());
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('');
    expect(response.headers.get('www-authenticate')).toBe('Bearer');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(runExpirationJob).not.toHaveBeenCalled();
  });

  it('refuse un MAUVAIS secret, un autre schéma et un jeton nu : 401, la tâche n’est pas lancée', async () => {
    for (const authorization of [
      `Bearer ${SECRET}x`,
      'Bearer faux',
      `Basic ${SECRET}`,
      SECRET,
      'Bearer ',
    ]) {
      const response = await route.GET(call({ headers: { authorization } }));
      expect(response.status, authorization).toBe(401);
      expect(await response.text()).toBe('');
    }
    expect(runExpirationJob).not.toHaveBeenCalled();
  });

  it('un secret passé dans l’adresse ou dans un autre en-tête ne suffit pas', async () => {
    const inUrl = await route.GET(new Request(`${URL}?secret=${SECRET}&token=${SECRET}`));
    expect(inUrl.status).toBe(401);
    const inCustomHeader = await route.GET(
      call({ headers: { 'x-cron-secret': SECRET, 'x-api-key': SECRET } }),
    );
    expect(inCustomHeader.status).toBe(401);
    expect(runExpirationJob).not.toHaveBeenCalled();
  });

  it('refuse toute autre méthode : 405 sans corps, HEAD comprise (Next.js la ferait sinon répondre par GET)', async () => {
    for (const handler of [
      route.POST,
      route.PUT,
      route.PATCH,
      route.DELETE,
      route.HEAD,
      route.OPTIONS,
    ]) {
      const response = handler();
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('GET');
      expect(await response.text()).toBe('');
    }
    expect(runExpirationJob).not.toHaveBeenCalled();
  });

  it('revérifie la méthode dans le traitement lui-même (défense en profondeur), même avec le bon secret', async () => {
    const response = await handleExpireSubscriptionsCron(
      new Request(URL, { method: 'POST', ...withSecret() }),
    );
    expect(response.status).toBe(405);
    expect(runExpirationJob).not.toHaveBeenCalled();
  });

  it('avec le bon secret : 200, lance la tâche UNE fois et ne renvoie que des compteurs', async () => {
    const response = await route.GET(call(withSecret()));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(runExpirationJob).toHaveBeenCalledTimes(1);
    const body = await response.json();
    expect(body).toEqual({
      ok: true,
      status: 'succeeded',
      expired: 3,
      expirationFailures: 0,
      remindersCreated: 4,
      emailsSent: 2,
      emailsFailed: 0,
      emailsSkipped: null,
      truncated: false,
      failedSteps: [],
    });
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it('une exécution en échec répond 500 (visible dans les journaux de la plateforme), toujours sans détail', async () => {
    runExpirationJob.mockResolvedValue(
      summary({ ok: false, status: 'failed', failedSteps: ['expire'] }),
    );
    const response = await route.GET(call(withSecret()));
    expect(response.status).toBe(500);
    expect((await response.json()).failedSteps).toEqual(['expire']);
  });

  it('une exécution partielle (lignes à reprendre) répond 200 : le reste est repris à la prochaine exécution', async () => {
    runExpirationJob.mockResolvedValue(summary({ status: 'partial', expirationFailures: 2 }));
    const response = await route.GET(call(withSecret()));
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe('partial');
  });

  it('une exception imprévue répond 500 sans corps (aucun message d’erreur n’est renvoyé)', async () => {
    runExpirationJob.mockRejectedValue(new Error(`panne secrète ${SECRET}`));
    const response = await route.GET(call(withSecret()));
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('');
  });

  it('les journaux ne contiennent ni le secret ni l’en-tête reçu (refus ou panne)', async () => {
    await route.GET(
      call({ headers: { authorization: 'Bearer secret-faux-à-ne-jamais-journaliser' } }),
    );
    runExpirationJob.mockRejectedValue(new Error(`panne ${SECRET}`));
    await route.GET(call(withSecret()));
    const text = JSON.stringify(logged);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('secret-faux-à-ne-jamais-journaliser');
    expect(logged.map((entry) => entry.event)).toEqual(['cron_rejected', 'cron_failed']);
    expect(logged[0]?.fields.reason).toBe('bad_secret');
  });

  it('la route est dynamique, jamais mise en cache, et a une durée maximale déclarée', () => {
    expect(route.dynamic).toBe('force-dynamic');
    expect(route.maxDuration).toBeGreaterThanOrEqual(60);
    expect(route.maxDuration).toBeLessThanOrEqual(300);
  });
});
