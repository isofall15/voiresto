import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ForbiddenError, UnauthenticatedError } from '../errors';
import type { AuthContext } from '../guards';
import { setLogSink } from '../logger';
import { MemoryRateLimiter, type RateLimitRule } from '../rate-limit';
import { USER_ID } from './fake-supabase';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com' },
}));

let origin: string | null = 'https://www.nearesto.com';
let fetchSite: string | null = null;
let limiter = new MemoryRateLimiter();
vi.mock('../services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_route',
    ip: '41.82.10.5',
    ipHash: 'c'.repeat(64),
    origin,
    fetchSite,
  }),
}));

const auth: AuthContext = {
  userId: USER_ID,
  roles: ['admin'],
  supabase: {} as AuthContext['supabase'],
};
const guards = {
  requireUser: vi.fn<() => Promise<AuthContext>>(),
  requireRole: vi.fn<() => Promise<AuthContext>>(),
  requirePermission: vi.fn<() => Promise<AuthContext>>(),
  assertRestaurantOwnership: vi.fn<() => Promise<void>>(),
};
vi.mock('../guards', () => guards);
vi.mock('../audit', () => ({ auditLog: vi.fn(async () => true) }));

const { safeRoute } = await import('../safe-route');

const rule: RateLimitRule = {
  name: 'essai.route',
  limit: 2,
  windowSeconds: 60,
  failureMode: 'closed',
};
const schema = z.strictObject({ name: z.string().min(3) });

function post(
  body: unknown,
  headers: Record<string, string> = { 'content-type': 'application/json' },
) {
  return new Request('https://www.nearesto.com/api/essai', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const route = (
  handler = vi.fn(async ({ input }: { input: { name: string } }) => ({ saved: input.name })),
) =>
  safeRoute({
    name: 'essai.route',
    method: 'POST',
    access: { kind: 'public' },
    rateLimit: rule,
    schema,
    handler,
  });

beforeEach(() => {
  origin = 'https://www.nearesto.com';
  fetchSite = null;
  limiter = new MemoryRateLimiter();
  guards.requireUser.mockReset().mockResolvedValue(auth);
  setLogSink(() => undefined);
});

describe('safeRoute : route qui modifie l’état', () => {
  it('traite une requête valide de notre origine et répond en JSON sans cache', async () => {
    const response = await route()(post({ name: 'Chez Awa' }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ saved: 'Chez Awa' });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('refuse une origine étrangère (CSRF) avec 403 et un code générique', async () => {
    origin = 'https://evil.example';
    const handler = vi.fn(async () => 'ok');

    const response = await route(handler as never)(post({ name: 'Chez Awa' }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: 'INVALID_ORIGIN', errorId: expect.stringMatching(/^err_/) },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('refuse l’origine « null » et l’absence d’origine sans Sec-Fetch-Site', async () => {
    origin = 'null';
    expect((await route()(post({ name: 'Chez Awa' }))).status).toBe(403);
    origin = null;
    expect((await route()(post({ name: 'Chez Awa' }))).status).toBe(403);
  });

  it('accepte l’absence d’Origin quand le navigateur déclare same-origin', async () => {
    origin = null;
    fetchSite = 'same-origin';

    expect((await route()(post({ name: 'Chez Awa' }))).status).toBe(200);
  });

  it('exige le type de contenu attendu : 415 sinon', async () => {
    for (const contentType of [
      'text/plain',
      'multipart/form-data; boundary=x',
      'application/x-www-form-urlencoded',
    ]) {
      const response = await route()(post('name=Awa', { 'content-type': contentType }));
      expect(response.status, contentType).toBe(415);
      expect(await response.json()).toMatchObject({ error: { code: 'UNSUPPORTED_MEDIA_TYPE' } });
    }
    expect((await route()(post('{}', {}))).status).toBe(415);
  });

  it('accepte « application/json; charset=utf-8 »', async () => {
    const response = await route()(
      post({ name: 'Chez Awa' }, { 'content-type': 'application/json; charset=utf-8' }),
    );

    expect(response.status).toBe(200);
  });

  it('accepte un autre type de contenu si la route le déclare', async () => {
    const custom = safeRoute({
      name: 'essai.csp',
      method: 'POST',
      access: { kind: 'public' },
      rateLimit: rule,
      schema,
      contentTypes: ['application/vnd.essai+json'],
      handler: async () => 'ok',
    });

    expect(
      (await custom(post({ name: 'Chez Awa' }, { 'content-type': 'application/vnd.essai+json' })))
        .status,
    ).toBe(200);
    expect((await custom(post({ name: 'Chez Awa' }))).status).toBe(415);
  });

  it('refuse un corps trop volumineux : 413', async () => {
    const small = safeRoute({
      name: 'essai.petit',
      method: 'POST',
      access: { kind: 'public' },
      rateLimit: rule,
      schema,
      maxBodyBytes: 50,
      handler: async () => 'ok',
    });

    const response = await small(post({ name: 'x'.repeat(200) }));

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: 'PAYLOAD_TOO_LARGE' } });
  });

  it('refuse un JSON illisible : 422 sans détail de syntaxe', async () => {
    const response = await route()(post('{ pas du json'));

    expect(response.status).toBe(422);
    const body = JSON.stringify(await response.json());
    expect(body).toContain('invalid_json');
    expect(body).not.toContain('pas du json');
  });

  it('refuse une entrée invalide ou un champ inconnu : 422 avec codes par champ', async () => {
    const invalid = await route()(post({ name: 'x' }));
    expect(invalid.status).toBe(422);
    expect(await invalid.json()).toMatchObject({
      error: { code: 'VALIDATION', fieldErrors: { name: ['too_small'] } },
    });

    expect((await route()(post({ name: 'Chez Awa', admin: true }))).status).toBe(422);
  });

  it('applique la limitation de débit : 429 avec Retry-After', async () => {
    const handler = route();
    await handler(post({ name: 'Chez Awa' }));
    await handler(post({ name: 'Chez Awa' }));

    const response = await handler(post({ name: 'Chez Awa' }));

    expect(response.status).toBe(429);
    expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await response.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
  });

  it('masque une erreur interne : 500 générique, sans détail', async () => {
    const failing = route(
      vi.fn(async () => {
        throw new Error('relation "restaurants" does not exist');
      }) as never,
    );

    const response = await failing(post({ name: 'Chez Awa' }));

    expect(response.status).toBe(500);
    const text = JSON.stringify(await response.json());
    expect(text).toContain('INTERNAL');
    expect(text).not.toContain('restaurants');
  });

  it('401 sans identité et 403 sans droit, selon la garde', async () => {
    const protectedRoute = safeRoute({
      name: 'essai.garde',
      method: 'POST',
      access: { kind: 'user' },
      rateLimit: rule,
      schema,
      handler: async () => 'ok',
    });

    guards.requireUser.mockRejectedValueOnce(new UnauthenticatedError());
    expect((await protectedRoute(post({ name: 'Chez Awa' }))).status).toBe(401);

    guards.requireUser.mockRejectedValueOnce(new ForbiddenError());
    expect((await protectedRoute(post({ name: 'Chez Awa' }))).status).toBe(403);
  });

  it('laisse le traitement répondre lui-même avec une Response', async () => {
    const custom = route(vi.fn(async () => new Response(null, { status: 204 })) as never);

    expect((await custom(post({ name: 'Chez Awa' }))).status).toBe(204);
  });

  it('n’envoie jamais d’en-tête CORS', async () => {
    const response = await route()(post({ name: 'Chez Awa' }));

    expect(
      [...response.headers.keys()].filter((name) => name.startsWith('access-control-')),
    ).toEqual([]);
  });
});

describe('safeRoute : route de lecture (GET)', () => {
  const read = safeRoute({
    name: 'essai.lecture',
    method: 'GET',
    access: { kind: 'public' },
    rateLimit: { ...rule, limit: 50 },
    schema: z.strictObject({ q: z.string().min(2) }),
    handler: async ({ input }) => ({ q: input.q }),
  });
  const get = (query: string) => new Request(`https://www.nearesto.com/api/essai${query}`);

  it('valide les paramètres d’URL avec le même schéma strict', async () => {
    expect(await (await read(get('?q=awa'))).json()).toEqual({ q: 'awa' });
    expect((await read(get('?q=a'))).status).toBe(422);
    expect((await read(get('?q=awa&extra=1'))).status).toBe(422);
  });

  it('ne contrôle ni l’origine ni le type de contenu d’une lecture', async () => {
    origin = 'https://evil.example';

    expect((await read(get('?q=awa'))).status).toBe(200);
  });
});
