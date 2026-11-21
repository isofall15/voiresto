import { describe, expect, it } from 'vitest';
import { EnvValidationError, findExposedSecrets, validateEnvironment } from '../schema';

/** Environnement valide de base (valeurs d'essai), comme dans schema.test.ts. */
const valid = {
  APP_ENV: 'local',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique-000000000000',
  SUPABASE_SERVICE_ROLE_KEY: 'essai-cle-secrete-0000000000000000',
  UPSTASH_REDIS_REST_URL: 'https://essai.invalid',
  UPSTASH_REDIS_REST_TOKEN: 'essai-jeton-upstash-00000000',
  CRON_SECRET: 'essai-cron-0000000000000000000000000000',
  SECURITY_HMAC_KEY: 'essai-hmac-000000000000000000000000000',
  PRODUCTION_SUPABASE_URLS: 'https://prodproject.supabase.co',
};

function failure(env: Record<string, string | undefined>): EnvValidationError {
  try {
    validateEnvironment(env);
  } catch (error) {
    if (error instanceof EnvValidationError) return error;
    throw error;
  }
  throw new Error('La validation aurait dû échouer.');
}

describe('validateEnvironment : délai minimal entre deux demandes de réinitialisation', () => {
  it('vaut 60 secondes par défaut (variable absente ou vide)', () => {
    expect(validateEnvironment(valid).server.PASSWORD_RESET_MIN_INTERVAL_SECONDS).toBe(60);
    expect(
      validateEnvironment({ ...valid, PASSWORD_RESET_MIN_INTERVAL_SECONDS: '' }).server
        .PASSWORD_RESET_MIN_INTERVAL_SECONDS,
    ).toBe(60);
  });

  it.each([
    ['1', 1],
    ['2', 2],
    ['60', 60],
    ['3600', 3600],
  ])('accepte %s seconde(s)', (value, expected) => {
    expect(
      validateEnvironment({ ...valid, PASSWORD_RESET_MIN_INTERVAL_SECONDS: value }).server
        .PASSWORD_RESET_MIN_INTERVAL_SECONDS,
    ).toBe(expected);
  });

  it.each(['0', '-5', '3601', '1.5', 'abc', '60s'])(
    'refuse « %s », en citant le nom de la variable',
    (value) => {
      const error = failure({ ...valid, PASSWORD_RESET_MIN_INTERVAL_SECONDS: value });

      expect(error.message).toContain('PASSWORD_RESET_MIN_INTERVAL_SECONDS');
    },
  );
});

describe('validateEnvironment : clés Cloudflare Turnstile', () => {
  const site = '1x00000000000000000000AA';
  const secret = '1x0000000000000000000000000000000AA';

  it('sont facultatives : sans elles, l’environnement est valide et aucun défi n’est configuré', () => {
    const { server } = validateEnvironment(valid);

    expect(server.TURNSTILE_SITE_KEY).toBeUndefined();
    expect(server.TURNSTILE_SECRET_KEY).toBeUndefined();
    expect(
      validateEnvironment({ ...valid, TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '' }).server
        .TURNSTILE_SITE_KEY,
    ).toBeUndefined();
  });

  it('acceptent la paire de clés', () => {
    const { server } = validateEnvironment({
      ...valid,
      TURNSTILE_SITE_KEY: site,
      TURNSTILE_SECRET_KEY: secret,
    });

    expect(server.TURNSTILE_SITE_KEY).toBe(site);
    expect(server.TURNSTILE_SECRET_KEY).toBe(secret);
  });

  it('vont ensemble : l’une sans l’autre est refusée', () => {
    expect(failure({ ...valid, TURNSTILE_SITE_KEY: site }).message).toContain(
      'TURNSTILE_SITE_KEY et TURNSTILE_SECRET_KEY',
    );
    expect(failure({ ...valid, TURNSTILE_SECRET_KEY: secret }).message).toContain(
      'TURNSTILE_SITE_KEY et TURNSTILE_SECRET_KEY',
    );
  });

  it('refusent une clé trop courte ou contenant une espace, sans jamais citer sa valeur', () => {
    const tooShort = failure({ ...valid, TURNSTILE_SITE_KEY: site, TURNSTILE_SECRET_KEY: 'court' });
    const spaced = failure({
      ...valid,
      TURNSTILE_SITE_KEY: site,
      TURNSTILE_SECRET_KEY: 'avec une espace dedans',
    });

    expect(tooShort.message).toContain('TURNSTILE_SECRET_KEY');
    expect(spaced.message).toContain('TURNSTILE_SECRET_KEY');
    expect(tooShort.message).not.toContain('court,');
    expect(spaced.message).not.toContain('avec une espace dedans');
  });

  it('la clé SECRÈTE ne peut jamais être publiée : une variable NEXT_PUBLIC_ qui la reprend est détectée', () => {
    const env = {
      ...valid,
      TURNSTILE_SITE_KEY: site,
      TURNSTILE_SECRET_KEY: secret,
      NEXT_PUBLIC_DEFI: secret,
    };

    expect(findExposedSecrets(env)).toContain('NEXT_PUBLIC_DEFI');
    expect(findExposedSecrets({ ...valid, NEXT_PUBLIC_TURNSTILE_SECRET_KEY: 'x' })).toContain(
      'NEXT_PUBLIC_TURNSTILE_SECRET_KEY',
    );
  });
});
