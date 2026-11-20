import type { AuthError } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { RateLimitedError, ValidationError } from '@/lib/security/errors';
import {
  isAlreadyRegisteredError,
  isInvalidCodeError,
  toAuthFailure,
} from '../services/auth-errors';

/** Erreur du service d'authentification, telle que le client Supabase la présente (seuls statut et code importent). */
const authError = (status: number, code: string, message = 'message du service'): AuthError =>
  ({ name: 'AuthApiError', status, code, message }) as unknown as AuthError;

describe('isInvalidCodeError', () => {
  it('reconnaît « otp_expired » (même erreur pour un mauvais code et un code expiré)', () => {
    expect(isInvalidCodeError(authError(403, 'otp_expired'))).toBe(true);
  });

  it.each([
    'weak_password',
    'over_request_rate_limit',
    'unexpected_failure',
    'user_already_exists',
  ])('ne confond pas « %s » avec un code incorrect', (code) => {
    expect(isInvalidCodeError(authError(400, code))).toBe(false);
  });
});

describe('isAlreadyRegisteredError', () => {
  it.each(['user_already_exists', 'email_exists'])('reconnaît « %s »', (code) => {
    expect(isAlreadyRegisteredError(authError(422, code))).toBe(true);
  });

  it('ignore les autres erreurs', () => {
    expect(isAlreadyRegisteredError(authError(422, 'weak_password'))).toBe(false);
  });
});

describe('toAuthFailure', () => {
  it.each([
    [429, ''],
    [429, 'over_email_send_rate_limit'],
    [400, 'over_request_rate_limit'],
  ])('statut %i, code « %s » : limite de débit', (status, code) => {
    const failure = toAuthFailure(authError(status, code));

    expect(failure).toBeInstanceOf(RateLimitedError);
    expect((failure as RateLimitedError).retryAfterSeconds).toBeGreaterThan(0);
  });

  it('mot de passe faible : erreur de validation sur le champ du mot de passe', () => {
    const failure = toAuthFailure(authError(422, 'weak_password'));

    expect(failure).toBeInstanceOf(ValidationError);
    expect((failure as ValidationError).fieldErrors).toEqual({ password: ['too_weak'] });
  });

  it.each(['email_address_invalid', 'validation_failed'])(
    'adresse invalide (« %s ») : erreur de validation sur le champ e-mail',
    (code) => {
      const failure = toAuthFailure(authError(400, code));

      expect((failure as ValidationError).fieldErrors).toEqual({ email: ['invalid'] });
    },
  );

  it('toute autre erreur devient une erreur ordinaire (masquée au navigateur)', () => {
    const failure = toAuthFailure(authError(500, 'unexpected_failure'));

    expect(failure).not.toBeInstanceOf(RateLimitedError);
    expect(failure).not.toBeInstanceOf(ValidationError);
    expect(failure.constructor).toBe(Error);
  });

  it('le message ne reprend jamais celui du service (qui pourrait citer l’adresse e-mail)', () => {
    const failure = toAuthFailure(
      authError(500, 'unexpected_failure', 'User awa@exemple.test failed with Essai-2026-mdp'),
    );

    expect(failure.message).not.toContain('awa@exemple.test');
    expect(failure.message).not.toContain('Essai-2026-mdp');
    expect(failure.message).toContain('500');
    expect(failure.message).toContain('unexpected_failure');
  });

  it('un statut ou un code absent reste lisible', () => {
    const failure = toAuthFailure({
      name: 'AuthUnknownError',
      message: 'x',
    } as unknown as AuthError);

    expect(failure.message).toContain('inconnu');
  });
});
