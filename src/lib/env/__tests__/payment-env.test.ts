import { describe, expect, it } from 'vitest';
import {
  EnvValidationError,
  findExposedSecrets,
  parseCodeList,
  PAYMENT_PROVIDER_CODES,
  validateEnvironment,
} from '../schema';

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

const MOCK_SECRET = 'essai-secret-paiement-simule-00000000000';

function failure(env: Record<string, string | undefined>): EnvValidationError {
  try {
    validateEnvironment(env);
  } catch (error) {
    if (error instanceof EnvValidationError) return error;
    throw error;
  }
  throw new Error('La validation aurait dû échouer.');
}

describe('prestataires de paiement : variables d’environnement', () => {
  it('sans variable, aucun prestataire n’est activé (aucun paiement possible)', () => {
    const { server } = validateEnvironment(valid);
    expect(parseCodeList(server.PAYMENT_PROVIDERS)).toEqual([]);
    expect(server.PAYMENT_MOCK_WEBHOOK_SECRET).toBeUndefined();
    expect(
      parseCodeList(
        validateEnvironment({ ...valid, PAYMENT_PROVIDERS: '' }).server.PAYMENT_PROVIDERS,
      ),
    ).toEqual([]);
  });

  it('active le prestataire simulé avec son secret, hors production', () => {
    for (const appEnv of ['local']) {
      const { server } = validateEnvironment({
        ...valid,
        APP_ENV: appEnv,
        PAYMENT_PROVIDERS: 'mock',
        PAYMENT_MOCK_WEBHOOK_SECRET: MOCK_SECRET,
      });
      expect(parseCodeList(server.PAYMENT_PROVIDERS)).toEqual(['mock']);
    }
  });

  it('accepte la liste avec des espaces, des majuscules et des séparateurs variés', () => {
    expect(parseCodeList(' Mock ; mock,  ')).toEqual(['mock', 'mock']);
  });

  it('refuse le prestataire simulé en production (APP_ENV=production)', () => {
    const error = failure({
      ...valid,
      APP_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: 'https://prodproject.supabase.co',
      PAYMENT_PROVIDERS: 'mock',
      PAYMENT_MOCK_WEBHOOK_SECRET: MOCK_SECRET,
    });
    expect(error.message).toContain('PAYMENT_PROVIDERS');
    expect(error.message).toContain('interdit en production');
    // Le message cite des NOMS de variables, jamais leurs valeurs.
    expect(error.message).not.toContain(MOCK_SECRET);
  });

  it('exige le secret quand « mock » est activé', () => {
    const error = failure({ ...valid, PAYMENT_PROVIDERS: 'mock' });
    expect(error.message).toContain('PAYMENT_MOCK_WEBHOOK_SECRET');
  });

  it('refuse un secret trop court ou contenant une espace', () => {
    expect(
      failure({ ...valid, PAYMENT_PROVIDERS: 'mock', PAYMENT_MOCK_WEBHOOK_SECRET: 'court' })
        .message,
    ).toContain('PAYMENT_MOCK_WEBHOOK_SECRET');
    expect(
      failure({
        ...valid,
        PAYMENT_PROVIDERS: 'mock',
        PAYMENT_MOCK_WEBHOOK_SECRET: `${MOCK_SECRET} avec espace`,
      }).message,
    ).toContain('PAYMENT_MOCK_WEBHOOK_SECRET');
  });

  it('refuse un prestataire inconnu', () => {
    // Adaptation (phase 18, adaptateur SasPay) : « saaspay » est désormais livré ; le test garde sa propriété (un prestataire
    // inconnu est refusé) avec un code qui n'existe pas, et la liste des codes connus suit l'ajout.
    const error = failure({ ...valid, PAYMENT_PROVIDERS: 'inconnu' });
    expect(error.message).toContain('PAYMENT_PROVIDERS');
    expect(PAYMENT_PROVIDER_CODES).toEqual(['mock', 'saaspay']);
  });

  it('un secret de paiement ne peut jamais porter le préfixe NEXT_PUBLIC_', () => {
    expect(
      findExposedSecrets({
        ...valid,
        NEXT_PUBLIC_PAYMENT_MOCK_WEBHOOK_SECRET: 'peu-importe-la-valeur',
      }),
    ).toEqual(['NEXT_PUBLIC_PAYMENT_MOCK_WEBHOOK_SECRET']);
  });

  it('une variable publique qui reprend la valeur du secret de paiement est signalée', () => {
    expect(
      findExposedSecrets({
        ...valid,
        PAYMENT_MOCK_WEBHOOK_SECRET: MOCK_SECRET,
        NEXT_PUBLIC_AUTRE: MOCK_SECRET,
      }),
    ).toEqual(['NEXT_PUBLIC_AUTRE']);
  });
});
