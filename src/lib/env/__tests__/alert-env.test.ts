import { describe, expect, it } from 'vitest';
import { EnvValidationError, validateEnvironment } from '../schema';

/** Environnement valide de base (valeurs d'essai), comme dans smtp-env.test.ts. */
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

const smtp = { ...valid, SMTP_HOST: 'smtp.exemple.com', SMTP_PORT: '587', SMTP_FROM: 'notifications@exemple.com' };

function failure(env: Record<string, string | undefined>): EnvValidationError {
  try {
    validateEnvironment(env);
  } catch (error) {
    if (error instanceof EnvValidationError) return error;
    throw error;
  }
  throw new Error('La validation aurait dû échouer.');
}

describe('ALERT_EMAIL_TO : destinataires des alertes d’exploitation (phase 31)', () => {
  it('est facultative : sans elle, aucune alerte n’est envoyée et l’environnement reste valide', () => {
    expect(validateEnvironment(valid).server.ALERT_EMAIL_TO).toBeUndefined();
    expect(validateEnvironment({ ...smtp, ALERT_EMAIL_TO: '' }).server.ALERT_EMAIL_TO).toBeUndefined();
  });

  it('accepte une à trois adresses séparées par des virgules', () => {
    expect(validateEnvironment({ ...smtp, ALERT_EMAIL_TO: 'a@exemple.com' }).server.ALERT_EMAIL_TO).toBe('a@exemple.com');
    expect(
      validateEnvironment({ ...smtp, ALERT_EMAIL_TO: 'a@exemple.com, b@exemple.com,c@exemple.com' }).server.ALERT_EMAIL_TO,
    ).toBe('a@exemple.com, b@exemple.com,c@exemple.com');
  });

  it.each([
    ['quatre adresses', 'a@exemple.com,b@exemple.com,c@exemple.com,d@exemple.com'],
    ['une adresse invalide', 'pas-une-adresse'],
    ['une adresse vide dans la liste', 'a@exemple.com,,b@exemple.com'],
    ['une injection d’en-tête', 'a@exemple.com\nBcc: autre@exemple.com'],
    ['un nom affiché', 'Fatou <a@exemple.com>'],
    ['un point-virgule', 'a@exemple.com;b@exemple.com'],
  ])('refuse %s', (_label, value) => {
    const error = failure({ ...smtp, ALERT_EMAIL_TO: value });
    expect(error.message).toContain('ALERT_EMAIL_TO');
  });

  it('exige le SMTP : sans lui, les alertes ne pourraient pas partir', () => {
    const error = failure({ ...valid, ALERT_EMAIL_TO: 'a@exemple.com' });

    expect(error.message).toContain('ALERT_EMAIL_TO');
    expect(error.message).toContain('SMTP_HOST');
  });

  it('ne recopie jamais l’adresse dans le message d’erreur', () => {
    const error = failure({ ...smtp, ALERT_EMAIL_TO: 'adresse-invalide-fatou.diop@exemple' });

    expect(error.message).not.toContain('fatou.diop');
  });
});
