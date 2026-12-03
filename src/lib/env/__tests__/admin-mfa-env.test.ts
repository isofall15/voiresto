import { describe, expect, it } from 'vitest';
import { isAdminSecondFactorRequired } from '../safety';
import { EnvValidationError, validateEnvironment } from '../schema';

/** Environnement local valide de base (valeurs d'essai), comme dans smtp-env.test.ts. */
const local = {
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

const production = {
  ...local,
  APP_ENV: 'production',
  NEXT_PUBLIC_SITE_URL: 'https://www.exemple.com',
  NEXT_PUBLIC_SUPABASE_URL: 'https://prodproject.supabase.co',
};

const staging = {
  ...local,
  APP_ENV: 'staging',
  NEXT_PUBLIC_SITE_URL: 'https://preprod.exemple.com',
  NEXT_PUBLIC_SUPABASE_URL: 'https://essaistaging.supabase.co',
};

function failureOf(env: Record<string, string | undefined>): string {
  try {
    validateEnvironment(env);
  } catch (error) {
    if (error instanceof EnvValidationError) return error.message;
    throw error;
  }
  throw new Error('La validation aurait dû échouer.');
}

describe('ADMIN_MFA_DISABLED : validation au démarrage', () => {
  it('est facultative : sans elle, la double authentification est exigée', () => {
    expect(validateEnvironment(local).server.ADMIN_MFA_DISABLED).toBeUndefined();
    expect(isAdminSecondFactorRequired(local)).toBe(true);
  });

  it('dispense un poste local ou de test', () => {
    const env = { ...local, ADMIN_MFA_DISABLED: 'true' };

    expect(validateEnvironment(env).server.ADMIN_MFA_DISABLED).toBe('true');
    expect(isAdminSecondFactorRequired(env)).toBe(false);
  });

  it.each([
    ['production', production],
    ['préproduction', staging],
  ])('est refusée en %s, et sans effet même si elle passait', (_label, base) => {
    expect(validateEnvironment(base)).toBeDefined();
    const env = { ...base, ADMIN_MFA_DISABLED: 'true' };

    expect(failureOf(env)).toContain('ADMIN_MFA_DISABLED');
    expect(isAdminSecondFactorRequired(env)).toBe(true);
  });

  it('n’accepte que « true » ou « false »', () => {
    expect(failureOf({ ...local, ADMIN_MFA_DISABLED: 'oui' })).toContain('ADMIN_MFA_DISABLED');
    expect(isAdminSecondFactorRequired({ ...local, ADMIN_MFA_DISABLED: 'false' })).toBe(true);
  });

  it('sans APP_ENV, rien n’est dispensé', () => {
    expect(isAdminSecondFactorRequired({ ADMIN_MFA_DISABLED: 'true' })).toBe(true);
  });
});
