import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RateLimitedError } from '@/lib/security/errors';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

const requireUser = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser,
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
  isAdministrator: (roles: string[]) => roles.includes('admin') || roles.includes('superadmin'),
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const enforceUserRateLimit = vi.fn();
vi.mock('@/features/auth/services/email-rate-limit', () => ({ enforceUserRateLimit }));

type Factor = { id: string; factor_type: 'totp'; status: 'verified' | 'unverified' };
let factors: Factor[];
const unenroll = vi.fn();
const enroll = vi.fn();
const challengeAndVerify = vi.fn();
const supabase = {
  auth: {
    mfa: {
      listFactors: async () => ({
        data: { all: factors, totp: factors.filter((factor) => factor.status === 'verified') },
        error: null,
      }),
      unenroll,
      enroll,
      challengeAndVerify,
    },
  },
};

const { startEnrolmentAction, verifySecondFactorAction } = await import('../actions/second-factor');

const code = (result: { ok: boolean; error?: { code: string } }) =>
  result.ok ? 'OK' : result.error?.code;

beforeEach(() => {
  factors = [];
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  enforceUserRateLimit.mockReset();
  unenroll.mockReset().mockResolvedValue({ error: null });
  enroll.mockReset().mockResolvedValue({
    data: { totp: { qr_code: 'data:image/svg+xml;utf-8,<svg/>', secret: 'ABC', uri: 'otpauth://x' } },
    error: null,
  });
  challengeAndVerify.mockReset().mockResolvedValue({ error: null });
  requireUser.mockReset().mockResolvedValue({ userId: USER_ID, roles: ['admin'], supabase });
});

describe('configuration de l’application d’authentification', () => {
  it('est refusée à un compte qui n’est pas d’administration', async () => {
    requireUser.mockResolvedValue({ userId: USER_ID, roles: ['restaurateur'], supabase });

    expect(code(await startEnrolmentAction({}))).toBe('FORBIDDEN');
    expect(code(await verifySecondFactorAction({ code: '123456' }))).toBe('FORBIDDEN');
    expect(enroll).not.toHaveBeenCalled();
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  it('retire les configurations abandonnées avant d’en commencer une', async () => {
    factors = [{ id: 'abandonne', factor_type: 'totp', status: 'unverified' }];

    const result = await startEnrolmentAction({});

    expect(result).toMatchObject({ ok: true, data: { status: 'enrolled', secret: 'ABC' } });
    expect(unenroll).toHaveBeenCalledWith({ factorId: 'abandonne' });
  });

  it('ne remplace jamais une application déjà vérifiée', async () => {
    factors = [{ id: 'actif', factor_type: 'totp', status: 'verified' }];

    expect(await startEnrolmentAction({})).toEqual({ ok: true, data: { status: 'already_enrolled' } });
    expect(unenroll).not.toHaveBeenCalled();
    expect(enroll).not.toHaveBeenCalled();
  });
});

describe('vérification du code', () => {
  it('choisit le facteur côté serveur et trace une première configuration', async () => {
    factors = [{ id: 'en-cours', factor_type: 'totp', status: 'unverified' }];

    expect(await verifySecondFactorAction({ code: '123456' })).toEqual({
      ok: true,
      data: { status: 'verified' },
    });
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: 'en-cours', code: '123456' });
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({ action: 'user.mfa_enrolled', outcome: 'success' });
  });

  it('préfère le facteur vérifié et trace la vérification', async () => {
    factors = [
      { id: 'en-cours', factor_type: 'totp', status: 'unverified' },
      { id: 'actif', factor_type: 'totp', status: 'verified' },
    ];

    await verifySecondFactorAction({ code: '123456' });

    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: 'actif', code: '123456' });
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({ action: 'user.mfa_verified' });
  });

  it('un code faux est signalé et tracé comme refus, sans le code', async () => {
    factors = [{ id: 'actif', factor_type: 'totp', status: 'verified' }];
    challengeAndVerify.mockResolvedValue({ error: { code: 'mfa_verification_failed' } });

    expect(await verifySecondFactorAction({ code: '000000' })).toEqual({
      ok: true,
      data: { status: 'invalid_code' },
    });
    const entry = auditLog.mock.calls[0]?.[0];
    expect(entry).toMatchObject({ action: 'user.mfa_refused', outcome: 'denied' });
    expect(JSON.stringify(entry)).not.toContain('000000');
  });

  it('sans application configurée, rien n’est vérifié', async () => {
    expect(await verifySecondFactorAction({ code: '123456' })).toEqual({
      ok: true,
      data: { status: 'not_enrolled' },
    });
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  it('la limite d’essais bloque avant toute vérification', async () => {
    factors = [{ id: 'actif', factor_type: 'totp', status: 'verified' }];
    enforceUserRateLimit.mockRejectedValue(new RateLimitedError(600));

    expect(code(await verifySecondFactorAction({ code: '123456' }))).toBe('RATE_LIMITED');
    expect(challengeAndVerify).not.toHaveBeenCalled();
    expect(enforceUserRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 5, windowSeconds: 600, failureMode: 'closed' }),
      'admin.mfa-verify',
      USER_ID,
    );
  });

  it('refuse tout ce qui n’est pas six chiffres, et tout identifiant de facteur envoyé', async () => {
    for (const input of [{ code: '12345' }, { code: 'abcdef' }, { code: '123456', factorId: 'x' }]) {
      expect(code(await verifySecondFactorAction(input))).toBe('VALIDATION');
    }
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });
});
