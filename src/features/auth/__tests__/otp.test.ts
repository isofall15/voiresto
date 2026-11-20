import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import {
  isCodeExpired,
  maskEmail,
  OTP_EXPIRY_SECONDS,
  OTP_LENGTH,
  RESEND_DELAY_SECONDS,
  secondsUntilResend,
} from '../services/otp';

const config = readFileSync(join(process.cwd(), 'supabase', 'config.toml'), 'utf8');
const configNumber = (key: string) =>
  Number(new RegExp(`^${key}\\s*=\\s*(\\d+)`, 'm').exec(config)?.[1]);

describe('code à usage unique : cohérence avec la configuration de Supabase Auth', () => {
  it('la longueur du code est celle de supabase/config.toml', () => {
    expect(OTP_LENGTH).toBe(configNumber('otp_length'));
  });

  it('la durée de validité est celle de supabase/config.toml (sinon « expiré » et « incorrect » seraient mal distingués)', () => {
    expect(OTP_EXPIRY_SECONDS).toBe(configNumber('otp_expiry'));
  });

  it('la règle de mot de passe est celle de supabase/config.toml (8 caractères, lettres et chiffres)', () => {
    expect(configNumber('minimum_password_length')).toBe(8);
    expect(config).toMatch(/^password_requirements\s*=\s*"letters_digits"/m);
  });

  it('le délai de renvoi est celui de la règle de limitation du renvoi', () => {
    expect(RESEND_DELAY_SECONDS).toBe(RATE_LIMIT_RULES.resendCode.windowSeconds);
    expect(RATE_LIMIT_RULES.resendCode.limit).toBe(1);
  });
});

describe('isCodeExpired', () => {
  const sentAt = 1_000_000_000_000;

  it('un code tout juste envoyé n’est pas expiré', () => {
    expect(isCodeExpired(sentAt, sentAt)).toBe(false);
  });

  it('il ne l’est pas encore à la limite exacte, et l’est une milliseconde après', () => {
    expect(isCodeExpired(sentAt, sentAt + OTP_EXPIRY_SECONDS * 1000)).toBe(false);
    expect(isCodeExpired(sentAt, sentAt + OTP_EXPIRY_SECONDS * 1000 + 1)).toBe(true);
  });
});

describe('secondsUntilResend', () => {
  const sentAt = 1_000_000_000_000;

  it.each([
    [0, 60],
    [1, 60],
    [1000, 59],
    [30_000, 30],
    [59_999, 1],
    [60_000, 0],
    [3_600_000, 0],
  ])('%i ms après l’envoi : %i s à attendre', (elapsed, expected) => {
    expect(secondsUntilResend(sentAt, sentAt + elapsed)).toBe(expected);
  });

  it('une horloge en retard (envoi « dans le futur ») ne dépasse jamais le délai', () => {
    expect(secondsUntilResend(sentAt, sentAt - 5000)).toBe(RESEND_DELAY_SECONDS);
  });
});

describe('maskEmail', () => {
  it.each([
    ['awa.diop@exemple.com', 'a***@exemple.com'],
    ['a@exemple.com', 'a***@exemple.com'],
    ['émilie@exemple.com', 'é***@exemple.com'],
    ['e2e-test@exemple.test', 'e***@exemple.test'],
  ])('%s s’affiche %s', (email, expected) => {
    expect(maskEmail(email)).toBe(expected);
  });

  it('ne révèle pas le reste du nom', () => {
    expect(maskEmail('awa.diop@exemple.com')).not.toContain('wa.diop');
  });

  it('une valeur qui n’est pas une adresse est rendue telle quelle', () => {
    expect(maskEmail('sans-arobase')).toBe('sans-arobase');
    expect(maskEmail('@exemple.com')).toBe('@exemple.com');
  });
});
