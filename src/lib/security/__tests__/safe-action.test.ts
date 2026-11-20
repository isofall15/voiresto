import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ForbiddenError, NotFoundError, UnauthenticatedError } from '../errors';
import type { AuthContext } from '../guards';
import { setLogSink, type LogEntry } from '../logger';
import { MemoryRateLimiter, type RateLimitRule, type RateLimiter } from '../rate-limit';
import { RESTAURANT_ID, USER_ID } from './fake-supabase';

vi.mock('server-only', () => ({}));

// Doubles des services liés à l'environnement : contexte de la requête, limiteur, gardes et audit.
let fetchSite: string | null = null;
let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('../services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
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
  requireRole: vi.fn<(role: string) => Promise<AuthContext>>(),
  requirePermission: vi.fn<(permission: string) => Promise<AuthContext>>(),
  assertRestaurantOwnership: vi.fn<(context: AuthContext, id: string) => Promise<void>>(),
};
vi.mock('../guards', () => guards);

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('../audit', () => ({ auditLog }));

const { safeAction } = await import('../safe-action');

const rule: RateLimitRule = { name: 'essai', limit: 2, windowSeconds: 60, failureMode: 'closed' };
const schema = z.strictObject({ name: z.string().min(3), restaurantId: z.string().optional() });

let logged: LogEntry[];

beforeEach(() => {
  fetchSite = null;
  limiter = new MemoryRateLimiter();
  guards.requireUser.mockReset().mockResolvedValue(auth);
  guards.requireRole.mockReset().mockResolvedValue(auth);
  guards.requirePermission.mockReset().mockResolvedValue(auth);
  guards.assertRestaurantOwnership.mockReset().mockResolvedValue(undefined);
  auditLog.mockReset().mockResolvedValue(true);
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

const publicAction = (
  handler = vi.fn(async ({ input }: { input: { name: string } }) => ({ saved: input.name })),
) => ({
  handler,
  action: safeAction({
    name: 'essai.public',
    access: { kind: 'public' },
    rateLimit: rule,
    schema,
    handler,
  }),
});

describe('safeAction : succès', () => {
  it('exécute le traitement et renvoie { ok: true, data }', async () => {
    const { action, handler } = publicAction();

    const result = await action({ name: 'Chez Awa' });

    expect(result).toEqual({ ok: true, data: { saved: 'Chez Awa' } });
    expect(handler).toHaveBeenCalledWith({
      input: { name: 'Chez Awa' },
      auth: null,
      requestId: 'req_essai',
    });
  });

  it('transmet le contexte d’authentification aux actions non publiques', async () => {
    const handler = vi.fn(async () => 'ok');
    const action = safeAction({
      name: 'essai.user',
      access: { kind: 'user' },
      rateLimit: rule,
      schema,
      handler,
    });

    await action({ name: 'Chez Awa' });

    expect(guards.requireUser).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ auth }));
  });
});

describe('safeAction : entrée invalide', () => {
  it('renvoie VALIDATION avec des codes par champ, sans jamais renvoyer les valeurs reçues', async () => {
    const { action, handler } = publicAction();

    const result = await action({ name: 'x' });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { name: ['too_small'] } },
    });
    expect(JSON.stringify(result)).not.toContain('"x"');
    expect(handler).not.toHaveBeenCalled();
  });

  it('refuse un champ inconnu (schéma strict)', async () => {
    const { action, handler } = publicAction();

    const result = await action({ name: 'Chez Awa', role: 'superadmin' });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([null, undefined, 'texte', 12, []])(
    'refuse une entrée qui n’est pas un objet : %j',
    async (input) => {
      const { action } = publicAction();

      expect(await action(input)).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    },
  );

  it('refuse à la définition un schéma qui n’est pas strict', () => {
    expect(() =>
      safeAction({
        name: 'essai.laxiste',
        access: { kind: 'public' },
        rateLimit: rule,
        schema: z.object({ name: z.string() }),
        handler: async () => 'ok',
      }),
    ).toThrow(/pas strict/);
  });

  it('ne valide jamais avant d’avoir authentifié : un visiteur ne découvre pas le schéma', async () => {
    guards.requireUser.mockRejectedValue(new UnauthenticatedError());
    const action = safeAction({
      name: 'essai.user',
      access: { kind: 'user' },
      rateLimit: rule,
      schema,
      handler: async () => 'ok',
    });

    expect(await action({ champ: 'invalide' })).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHENTICATED' },
    });
  });
});

describe('safeAction : limitation de débit', () => {
  it('refuse au-delà de la limite, avec le délai d’attente, sans exécuter le traitement', async () => {
    const { action, handler } = publicAction();

    await action({ name: 'Chez Awa' });
    await action({ name: 'Chez Awa' });
    const result = await action({ name: 'Chez Awa' });

    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(
      (result as { error: { retryAfterSeconds: number } }).error.retryAfterSeconds,
    ).toBeGreaterThan(0);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('s’applique avant l’authentification et avant la validation', async () => {
    const action = safeAction({
      name: 'essai.user',
      access: { kind: 'user' },
      rateLimit: { ...rule, limit: 1 },
      schema,
      handler: async () => 'ok',
    });

    await action({ name: 'Chez Awa' });
    guards.requireUser.mockClear();
    const result = await action({ champ: 'invalide' });

    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(guards.requireUser).not.toHaveBeenCalled();
  });

  it('compte séparément chaque identifiant de saisie (clé composée)', async () => {
    const handler = vi.fn(async () => 'ok');
    const action = safeAction({
      name: 'essai.login',
      access: { kind: 'public' },
      rateLimit: { ...rule, limit: 1 },
      rateLimitIdentifier: (raw) => (raw as { name: string }).name,
      schema,
      handler,
    });

    expect((await action({ name: 'alice' })).ok).toBe(true);
    expect((await action({ name: 'alice' })).ok).toBe(false);
    expect((await action({ name: 'bobby' })).ok).toBe(true);
  });

  it('une saisie qui fait échouer l’extraction de l’identifiant ne casse pas la limitation', async () => {
    const action = safeAction({
      name: 'essai.login',
      access: { kind: 'public' },
      rateLimit: rule,
      rateLimitIdentifier: () => {
        throw new Error('saisie malformée');
      },
      schema,
      handler: async () => 'ok',
    });

    expect((await action({ name: 'Chez Awa' })).ok).toBe(true);
  });

  it('mode fermé : un limiteur en panne refuse la requête', async () => {
    limiter = {
      consume: async () => {
        throw new Error('Redis injoignable');
      },
    };
    const { action, handler } = publicAction();

    expect(await action({ name: 'Chez Awa' })).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('mode ouvert : un limiteur en panne laisse passer la lecture publique', async () => {
    limiter = {
      consume: async () => {
        throw new Error('Redis injoignable');
      },
    };
    const action = safeAction({
      name: 'essai.lecture',
      access: { kind: 'public' },
      rateLimit: { ...rule, failureMode: 'open' },
      schema,
      handler: async () => 'ok',
    });

    expect(await action({ name: 'Chez Awa' })).toEqual({ ok: true, data: 'ok' });
    expect(logged.some((entry) => entry.event === 'rate_limit_store_unavailable')).toBe(true);
  });
});

describe('safeAction : authentification et droits', () => {
  it.each([
    ['user', { kind: 'user' as const }, guards.requireUser],
    ['role', { kind: 'role' as const, role: 'admin' as const }, guards.requireRole],
    [
      'permission',
      { kind: 'permission' as const, permission: 'audit:read' as const },
      guards.requirePermission,
    ],
  ])(
    'droit « %s » : une erreur de garde est convertie en code, sans exécuter le traitement',
    async (_kind, access, guard) => {
      const handler = vi.fn(async () => 'ok');
      const action = safeAction({ name: 'essai.garde', access, rateLimit: rule, schema, handler });

      guard.mockRejectedValueOnce(new UnauthenticatedError());
      expect(await action({ name: 'Chez Awa' })).toMatchObject({
        ok: false,
        error: { code: 'UNAUTHENTICATED' },
      });

      guard.mockRejectedValueOnce(new ForbiddenError('Permission « audit:read » requise'));
      const forbidden = await action({ name: 'Chez Awa' });
      expect(forbidden).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
      // Le détail interne (nom de la permission) ne sort jamais.
      expect(JSON.stringify(forbidden)).not.toContain('audit:read');
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it('droit « role » et « permission » : la garde reçoit le rôle ou la permission déclarés', async () => {
    const role = safeAction({
      name: 'essai.role',
      access: { kind: 'role', role: 'admin' },
      rateLimit: rule,
      schema,
      handler: async () => 1,
    });
    const permission = safeAction({
      name: 'essai.perm',
      access: { kind: 'permission', permission: 'users:suspend' },
      rateLimit: rule,
      schema,
      handler: async () => 1,
    });

    await role({ name: 'Chez Awa' });
    await permission({ name: 'Chez Awa' });

    expect(guards.requireRole).toHaveBeenCalledWith('admin');
    expect(guards.requirePermission).toHaveBeenCalledWith('users:suspend');
  });

  it('droit « owner » : la propriété est vérifiée sur l’identifiant de l’entrée VALIDÉE ; autrui reçoit NOT_FOUND', async () => {
    const handler = vi.fn(async () => 'ok');
    const action = safeAction({
      name: 'essai.owner',
      access: { kind: 'owner', restaurantId: (input) => input.restaurantId ?? '' },
      rateLimit: rule,
      schema,
      handler,
    });

    await action({ name: 'Chez Awa', restaurantId: RESTAURANT_ID });
    expect(guards.assertRestaurantOwnership).toHaveBeenCalledWith(auth, RESTAURANT_ID);
    expect(handler).toHaveBeenCalledOnce();

    guards.assertRestaurantOwnership.mockRejectedValueOnce(
      new NotFoundError('appartient à un autre'),
    );
    const refused = await action({ name: 'Chez Awa', restaurantId: RESTAURANT_ID });
    expect(refused).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe('safeAction : erreur interne masquée', () => {
  it('renvoie un code générique et un identifiant, jamais le message ni la trace', async () => {
    const action = safeAction({
      name: 'essai.bug',
      access: { kind: 'public' },
      rateLimit: rule,
      schema,
      handler: async () => {
        throw new Error(
          'duplicate key value violates unique constraint "restaurants_slug_key" pour awa@exemple.sn',
        );
      },
    });

    const result = await action({ name: 'Chez Awa' });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL', errorId: expect.stringMatching(/^err_[0-9a-f]{12}$/) },
    });
    const serialized = JSON.stringify(result);
    for (const leak of [
      'duplicate key',
      'restaurants_slug_key',
      'awa@exemple.sn',
      'at ',
      'stack',
    ]) {
      expect(serialized).not.toContain(leak);
    }
  });

  it('écrit l’erreur d’origine dans les journaux avec le MÊME identifiant, expurgée', async () => {
    const action = safeAction({
      name: 'essai.bug',
      access: { kind: 'public' },
      rateLimit: rule,
      schema,
      handler: async () => {
        throw new Error('échec pour awa@exemple.sn');
      },
    });

    const result = (await action({ name: 'Chez Awa' })) as { error: { errorId: string } };

    const entry = logged.find((line) => line.event === 'request_failed');
    expect(entry).toMatchObject({
      level: 'error',
      route: 'essai.bug',
      requestId: 'req_essai',
      errorId: result.error.errorId,
    });
    expect(JSON.stringify(entry)).not.toContain('awa@exemple.sn');
    expect(JSON.stringify(entry)).toContain('échec pour');
  });

  it('une valeur lancée qui n’est pas une Error est aussi masquée', async () => {
    const action = safeAction({
      name: 'essai.bug',
      access: { kind: 'public' },
      rateLimit: rule,
      schema,
      handler: async () => {
        throw 'texte secret';
      },
    });

    const result = await action({ name: 'Chez Awa' });

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain('texte secret');
  });

  it('une erreur de lecture des autorisations est interne (jamais un accès accordé)', async () => {
    guards.requireUser.mockRejectedValue(new Error('base injoignable'));
    const handler = vi.fn(async () => 'ok');
    const action = safeAction({
      name: 'essai.user',
      access: { kind: 'user' },
      rateLimit: rule,
      schema,
      handler,
    });

    expect(await action({ name: 'Chez Awa' })).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('laisse passer redirect() de Next.js au lieu de l’intercepter', async () => {
    const action = safeAction({
      name: 'essai.redirige',
      access: { kind: 'public' },
      rateLimit: rule,
      schema,
      handler: async () => redirect('/fr'),
    });

    await expect(action({ name: 'Chez Awa' })).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT'),
    });
  });
});

describe('safeAction : requête cross-site', () => {
  it('refuse une requête que le navigateur déclare « cross-site »', async () => {
    fetchSite = 'cross-site';
    const { action, handler } = publicAction();

    expect(await action({ name: 'Chez Awa' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ORIGIN' },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it.each(['same-origin', 'same-site', 'none', null])(
    'accepte Sec-Fetch-Site = %s',
    async (value) => {
      fetchSite = value;
      const { action } = publicAction();

      expect((await action({ name: 'Chez Awa' })).ok).toBe(true);
    },
  );
});

describe('safeAction : journal d’audit des actions sensibles', () => {
  const sensitive = (handler: () => Promise<unknown>) =>
    safeAction({
      name: 'restaurant.suspend',
      access: { kind: 'permission', permission: 'restaurants:suspend' },
      rateLimit: rule,
      schema: z.strictObject({ restaurantId: z.string() }),
      audit: {
        action: 'restaurant.suspend',
        resourceType: 'restaurant',
        resourceId: (input) => input?.restaurantId,
      },
      handler,
    });

  it('écrit « success » avec l’acteur, son rôle, la ressource, la requête et l’adresse condensée', async () => {
    await sensitive(async () => 'ok')({ restaurantId: RESTAURANT_ID });

    expect(auditLog).toHaveBeenCalledWith({
      action: 'restaurant.suspend',
      resourceType: 'restaurant',
      outcome: 'success',
      resourceId: RESTAURANT_ID,
      actorId: USER_ID,
      actorRole: 'admin',
      requestId: 'req_essai',
      ipHash: 'b'.repeat(64),
    });
  });

  it('écrit « denied » quand l’accès est refusé', async () => {
    guards.requirePermission.mockRejectedValue(new ForbiddenError());

    await sensitive(async () => 'ok')({ restaurantId: RESTAURANT_ID });

    expect(auditLog).toHaveBeenCalledOnce();
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({
      outcome: 'denied',
      action: 'restaurant.suspend',
    });
  });

  it('écrit « error » quand le traitement échoue', async () => {
    await sensitive(async () => {
      throw new Error('bug');
    })({ restaurantId: RESTAURANT_ID });

    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({
      outcome: 'error',
      resourceId: RESTAURANT_ID,
    });
  });

  it('n’écrit rien pour une entrée invalide ni pour une limite atteinte (bruit)', async () => {
    const action = sensitive(async () => 'ok');

    await action({ restaurantId: 12 });
    expect(auditLog).not.toHaveBeenCalled();

    await action({ restaurantId: RESTAURANT_ID });
    await action({ restaurantId: RESTAURANT_ID });
    auditLog.mockClear();
    await action({ restaurantId: RESTAURANT_ID }); // troisième appel : limite de 2 atteinte
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('une action ordinaire n’écrit aucun audit', async () => {
    const { action } = publicAction();

    await action({ name: 'Chez Awa' });

    expect(auditLog).not.toHaveBeenCalled();
  });

  it('un échec de l’écriture d’audit ne casse pas la réponse', async () => {
    auditLog.mockRejectedValue(new Error('entrée invalide'));

    const result = await sensitive(async () => 'ok')({ restaurantId: RESTAURANT_ID });

    expect(result).toEqual({ ok: true, data: 'ok' });
    expect(logged.some((entry) => entry.event === 'audit_entry_invalid')).toBe(true);
  });
});
