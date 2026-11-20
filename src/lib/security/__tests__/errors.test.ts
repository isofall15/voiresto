import { describe, expect, it } from 'vitest';
import messagesEn from '@/messages/en.json';
import messagesFr from '@/messages/fr.json';
import {
  AppError,
  ERROR_CODES,
  ForbiddenError,
  HTTP_STATUS,
  InvalidOriginError,
  NotFoundError,
  PayloadTooLargeError,
  RateLimitedError,
  UnauthenticatedError,
  UnsupportedMediaTypeError,
  ValidationError,
  newErrorId,
  toErrorCode,
} from '../errors';

describe('erreurs typées', () => {
  it.each([
    [new UnauthenticatedError(), 'UNAUTHENTICATED', 401],
    [new ForbiddenError(), 'FORBIDDEN', 403],
    [new NotFoundError(), 'NOT_FOUND', 404],
    [new ValidationError({ nom: ['too_small'] }), 'VALIDATION', 422],
    [new RateLimitedError(30), 'RATE_LIMITED', 429],
    [new InvalidOriginError(), 'INVALID_ORIGIN', 403],
    [new UnsupportedMediaTypeError(), 'UNSUPPORTED_MEDIA_TYPE', 415],
    [new PayloadTooLargeError(), 'PAYLOAD_TOO_LARGE', 413],
  ] as const)('%s porte son code et son statut HTTP', (error, code, status) => {
    expect(error).toBeInstanceOf(AppError);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe(code);
    expect(HTTP_STATUS[error.code]).toBe(status);
    expect(error.name).toBe(error.constructor.name);
  });

  it('ValidationError ne porte que des codes par champ', () => {
    expect(new ValidationError({ email: ['invalid_format'] }).fieldErrors).toEqual({
      email: ['invalid_format'],
    });
  });

  it('RateLimitedError porte le délai d’attente', () => {
    expect(new RateLimitedError(42).retryAfterSeconds).toBe(42);
  });

  it('toErrorCode : le code d’une AppError, « INTERNAL » pour tout le reste', () => {
    expect(toErrorCode(new ForbiddenError())).toBe('FORBIDDEN');
    expect(toErrorCode(new Error('bug'))).toBe('INTERNAL');
    expect(toErrorCode('texte')).toBe('INTERNAL');
    expect(toErrorCode(null)).toBe('INTERNAL');
  });

  it('newErrorId : identifiant court, aléatoire et lisible', () => {
    const ids = new Set(Array.from({ length: 200 }, () => newErrorId()));

    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^err_[0-9a-f]{12}$/);
  });
});

describe('codes d’erreur traduisibles', () => {
  it('chaque code a un statut HTTP et un message dans toutes les langues de référence', () => {
    for (const code of ERROR_CODES) {
      expect(HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(messagesFr.errors.codes[code].length).toBeGreaterThan(0);
      expect(messagesEn.errors.codes[code].length).toBeGreaterThan(0);
    }
  });

  it('les messages ne contiennent aucun détail technique', () => {
    for (const text of Object.values(messagesFr.errors.codes)) {
      expect(text).not.toMatch(/stack|exception|sql|postgres|supabase|token|jwt|undefined|null/i);
    }
  });
});
