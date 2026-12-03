'use server';

import { enforceUserRateLimit } from '@/features/auth/services/email-rate-limit';
import { toAuthFailure } from '@/features/auth/services/auth-errors';
import { ForbiddenError } from '@/lib/security/errors';
import { isAdministrator, type AuthContext } from '@/lib/security/guards';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { secondFactorCodeSchema, startEnrolmentSchema } from '../schemas/second-factor';
import { auditSecondFactor } from '../services/second-factor-audit';

/**
 * Double authentification des administrateurs (prompt 20) : application d'authentification (TOTP) de Supabase Auth.
 *
 * Ces deux actions sont, par nature, les seules actions d'administration accessibles avec UN SEUL facteur : elles servent à
 * obtenir le second. Elles exigent une session valable et un compte d'administration, sont limitées à cinq essais par dix
 * minutes et par compte, et tracées. Le secret n'est envoyé au navigateur que pendant la configuration, une fois.
 */
const FACTOR_NAME = 'Voiresto';

function assertAdministrator(auth: AuthContext): void {
  if (!isAdministrator(auth.roles)) throw new ForbiddenError('Compte d’administration requis');
}

export type EnrolmentOutcome =
  | { status: 'enrolled'; qrCode: string; secret: string; uri: string }
  | { status: 'already_enrolled' };

export const startEnrolmentAction = safeAction({
  name: 'admin.mfa-enrol',
  access: { kind: 'user' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: startEnrolmentSchema,
  handler: async ({ auth }): Promise<EnrolmentOutcome> => {
    assertAdministrator(auth);
    await enforceUserRateLimit(RATE_LIMIT_RULES.secondFactor, 'admin.mfa-enrol', auth.userId);

    const factors = await auth.supabase.auth.mfa.listFactors();
    if (factors.error) throw toAuthFailure(factors.error);
    if (factors.data.totp.length > 0) return { status: 'already_enrolled' };

    // Les configurations commencées puis abandonnées sont retirées : une seule à la fois.
    for (const factor of factors.data.all) {
      if (factor.factor_type !== 'totp' || factor.status === 'verified') continue;
      const removed = await auth.supabase.auth.mfa.unenroll({ factorId: factor.id });
      if (removed.error) throw toAuthFailure(removed.error);
    }

    const enrolled = await auth.supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: FACTOR_NAME,
      issuer: FACTOR_NAME,
    });
    if (enrolled.error) throw toAuthFailure(enrolled.error);

    return {
      status: 'enrolled',
      qrCode: enrolled.data.totp.qr_code,
      secret: enrolled.data.totp.secret,
      uri: enrolled.data.totp.uri,
    };
  },
});

export type SecondFactorOutcome = { status: 'verified' | 'invalid_code' | 'not_enrolled' };

export const verifySecondFactorAction = safeAction({
  name: 'admin.mfa-verify',
  access: { kind: 'user' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: secondFactorCodeSchema,
  handler: async ({ input, auth, requestId }): Promise<SecondFactorOutcome> => {
    assertAdministrator(auth);
    await enforceUserRateLimit(RATE_LIMIT_RULES.secondFactor, 'admin.mfa-verify', auth.userId);

    const factors = await auth.supabase.auth.mfa.listFactors();
    if (factors.error) throw toAuthFailure(factors.error);
    // Le facteur déjà vérifié du compte ; à défaut, la configuration en cours.
    const factor =
      factors.data.totp[0] ?? factors.data.all.find((item) => item.factor_type === 'totp');
    if (!factor) return { status: 'not_enrolled' };

    const result = await auth.supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code: input.code,
    });
    const trace = { userId: auth.userId, roles: auth.roles, requestId };
    if (result.error) {
      if (result.error.code === 'mfa_verification_failed') {
        await auditSecondFactor({ event: 'refused', ...trace });
        return { status: 'invalid_code' };
      }
      throw toAuthFailure(result.error);
    }

    await auditSecondFactor({ event: factor.status === 'verified' ? 'verified' : 'enrolled', ...trace });
    return { status: 'verified' };
  },
});
