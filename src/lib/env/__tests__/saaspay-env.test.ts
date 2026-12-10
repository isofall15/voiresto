import { describe, expect, it } from 'vitest';
import {
  EnvValidationError,
  findExposedSecrets,
  parseCodeList,
  SAASPAY_ENVIRONMENTS,
  validateEnvironment,
} from '../schema';

/** Environnement valide de base (valeurs d'essai), comme dans payment-env.test.ts. */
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

// Fausses clés assemblées : le scanner de secrets du projet refuse tout littéral « sk_live_… ».
const TEST_KEY = ['sk_test_', 'essai', '0'.repeat(30)].join('');
const LIVE_KEY = ['sk_live_', 'essai', '0'.repeat(30)].join('');
const WEBHOOK_SECRET = 'essai-webhook-saaspay-0000000000000000';

const saaspay = { ...valid, PAYMENT_PROVIDERS: 'saaspay' };
const production = {
  ...valid,
  APP_ENV: 'production',
  // Phase 30 : HTTPS obligatoire hors poste local (adresse du site comprise).
  NEXT_PUBLIC_SITE_URL: 'https://www.exemple.test',
  NEXT_PUBLIC_SUPABASE_URL: 'https://prodproject.supabase.co',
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

describe('SasPay : variables d’environnement', () => {
  it('sans « saaspay » dans PAYMENT_PROVIDERS, aucune de ses variables n’est exigée', () => {
    const { server } = validateEnvironment(valid);
    expect(server.SAASPAY_API_KEY).toBeUndefined();
    expect(server.SAASPAY_WEBHOOK_SECRET).toBeUndefined();
    // Le bac à sable est l'environnement par défaut : un oubli ne touche jamais d'argent réel.
    expect(server.SAASPAY_ENVIRONMENT).toBe('sandbox');
    expect(SAASPAY_ENVIRONMENTS).toEqual(['sandbox', 'production']);
  });

  it('active SasPay en bac à sable hors production avec sa clé d’essai et son secret', () => {
    const { server } = validateEnvironment({
      ...saaspay,
      SAASPAY_API_KEY: TEST_KEY,
      SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
    expect(parseCodeList(server.PAYMENT_PROVIDERS)).toEqual(['saaspay']);
    expect(server.SAASPAY_ENVIRONMENT).toBe('sandbox');
  });

  it('exige la clé d’API et le secret de webhook quand « saaspay » est activé (noms cités, jamais les valeurs)', () => {
    const noKey = failure({ ...saaspay, SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET });
    expect(noKey.message).toContain('SAASPAY_API_KEY');
    const noSecret = failure({ ...saaspay, SAASPAY_API_KEY: TEST_KEY });
    expect(noSecret.message).toContain('SAASPAY_WEBHOOK_SECRET');
    expect(noSecret.message).not.toContain(TEST_KEY);
  });

  it('refuse une clé trop courte, un secret trop court, ou contenant une espace', () => {
    expect(
      failure({
        ...saaspay,
        SAASPAY_API_KEY: 'sk_test_court',
        SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }).message,
    ).toContain('SAASPAY_API_KEY');
    expect(
      failure({ ...saaspay, SAASPAY_API_KEY: TEST_KEY, SAASPAY_WEBHOOK_SECRET: 'court' }).message,
    ).toContain('SAASPAY_WEBHOOK_SECRET');
    expect(
      failure({
        ...saaspay,
        SAASPAY_API_KEY: `${TEST_KEY} x`,
        SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }).message,
    ).toContain('SAASPAY_API_KEY');
  });

  it('refuse une clé de production avec le bac à sable, et une clé d’essai avec la production', () => {
    const wrongKey = failure({
      ...saaspay,
      SAASPAY_API_KEY: LIVE_KEY,
      SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
    expect(wrongKey.message).toContain('sk_test_');
    expect(wrongKey.message).not.toContain(LIVE_KEY);

    const wrongKeyInProduction = failure({
      ...production,
      PAYMENT_PROVIDERS: 'saaspay',
      SAASPAY_ENVIRONMENT: 'production',
      SAASPAY_API_KEY: TEST_KEY,
      SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
    expect(wrongKeyInProduction.message).toContain('sk_live_');
  });

  it('refuse l’environnement « production » (argent réel) hors de la production', () => {
    for (const appEnv of ['local', 'staging']) {
      const error = failure({
        ...saaspay,
        APP_ENV: appEnv,
        SAASPAY_ENVIRONMENT: 'production',
        SAASPAY_API_KEY: LIVE_KEY,
        SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
      });
      expect(error.message).toContain('SAASPAY_ENVIRONMENT');
      expect(error.message).toContain('APP_ENV=production');
    }
  });

  it('refuse le bac à sable en production (des paiements simulés activeraient des abonnements gratuits)', () => {
    const error = failure({
      ...production,
      PAYMENT_PROVIDERS: 'saaspay',
      SAASPAY_API_KEY: TEST_KEY,
      SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
    expect(error.message).toContain('SAASPAY_ENVIRONMENT');
    expect(error.message).toContain('interdit en production');
  });

  it('accepte la production avec une clé de production, en production seulement', () => {
    const { server } = validateEnvironment({
      ...production,
      PAYMENT_PROVIDERS: 'saaspay',
      SAASPAY_ENVIRONMENT: 'production',
      SAASPAY_API_KEY: LIVE_KEY,
      SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
    expect(server.SAASPAY_ENVIRONMENT).toBe('production');
  });

  it('refuse un environnement inconnu', () => {
    const error = failure({
      ...saaspay,
      SAASPAY_ENVIRONMENT: 'prod',
      SAASPAY_API_KEY: TEST_KEY,
      SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
    expect(error.message).toContain('SAASPAY_ENVIRONMENT');
  });

  it('refuse un secret de webhook identique à la clé d’API (une copie par erreur du presse-papiers)', () => {
    const same = TEST_KEY.padEnd(40, '0');
    const error = failure({ ...saaspay, SAASPAY_API_KEY: same, SAASPAY_WEBHOOK_SECRET: same });
    expect(error.message).toContain('SAASPAY_WEBHOOK_SECRET');
    expect(error.message).toContain('SAASPAY_API_KEY');
    expect(error.message).not.toContain(same);
  });

  it('une valeur vide compte comme absente, et « sandbox » reste le défaut', () => {
    const { server } = validateEnvironment({
      ...valid,
      SAASPAY_API_KEY: '',
      SAASPAY_WEBHOOK_SECRET: '',
      SAASPAY_ENVIRONMENT: '',
    });
    expect(server.SAASPAY_API_KEY).toBeUndefined();
    expect(server.SAASPAY_ENVIRONMENT).toBe('sandbox');
  });

  it('un secret de SasPay ne peut jamais porter le préfixe NEXT_PUBLIC_, ni être recopié dans une variable publique', () => {
    expect(
      findExposedSecrets({ ...valid, NEXT_PUBLIC_SAASPAY_API_KEY: 'peu-importe-la-valeur' }),
    ).toEqual(['NEXT_PUBLIC_SAASPAY_API_KEY']);
    expect(
      findExposedSecrets({
        ...valid,
        SAASPAY_API_KEY: TEST_KEY,
        SAASPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
        NEXT_PUBLIC_UNE: TEST_KEY,
        NEXT_PUBLIC_AUTRE: WEBHOOK_SECRET,
      }),
    ).toEqual(['NEXT_PUBLIC_AUTRE', 'NEXT_PUBLIC_UNE']);
  });
});
