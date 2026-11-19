import { describe, expect, it } from 'vitest';
import { validateEnvironment } from '../../src/lib/env/schema';
import { buildLocalEnv, formatEnvFile } from '../write-local-env.mjs';

/** Faux JWT (non signé) portant un rôle : la forme des clés héritées de la pile locale. */
function fakeJwt(role: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ role })}.signature-essai-0000`;
}

const status = {
  API_URL: 'http://127.0.0.1:54421',
  ANON_KEY: fakeJwt('anon'),
  SERVICE_ROLE_KEY: fakeJwt('service_role'),
  PUBLISHABLE_KEY: 'sb_publishable_essai00000000000000',
  SECRET_KEY: 'sb_secret_essai0000000000000000000',
};

describe('scripts/write-local-env.mjs', () => {
  it('produit un environnement local que la validation de l’application accepte', () => {
    const variables = buildLocalEnv(status);

    // Le fichier généré doit démarrer l'application : mêmes règles que next.config.ts.
    expect(() => validateEnvironment(variables)).not.toThrow();
    expect(variables.APP_ENV).toBe('local');
  });

  it('place la clé publique dans la variable publique et la clé secrète dans la variable serveur', () => {
    const variables = buildLocalEnv(status);

    expect(variables.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe(status.ANON_KEY);
    expect(variables.SUPABASE_SERVICE_ROLE_KEY).toBe(status.SERVICE_ROLE_KEY);
    expect(variables.NEXT_PUBLIC_SUPABASE_URL).toBe(status.API_URL);
  });

  it('ne publie aucun secret sous un nom NEXT_PUBLIC_ sauf la clé publique et les URL', () => {
    const publicNames = Object.keys(buildLocalEnv(status)).filter((name) =>
      name.startsWith('NEXT_PUBLIC_'),
    );

    expect(publicNames.sort()).toEqual([
      'NEXT_PUBLIC_SITE_URL',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_URL',
    ]);
  });

  it('génère des secrets aléatoires, distincts et assez longs', () => {
    const first = buildLocalEnv(status);
    const second = buildLocalEnv(status);

    for (const name of ['CRON_SECRET', 'SECURITY_HMAC_KEY', 'UPSTASH_REDIS_REST_TOKEN'] as const) {
      expect(first[name]!.length).toBeGreaterThanOrEqual(32);
      expect(first[name]).not.toBe(second[name]);
    }
    expect(first.CRON_SECRET).not.toBe(first.SECURITY_HMAC_KEY);
  });

  it('refuse un état incomplet en nommant les clés manquantes', () => {
    expect(() => buildLocalEnv({ API_URL: status.API_URL })).toThrow(/ANON_KEY, SERVICE_ROLE_KEY/);
  });

  it('formate un fichier .env lisible, qui se termine par un retour à la ligne', () => {
    const text = formatEnvFile({ APP_ENV: 'local', AUTRE: 'valeur' });

    expect(text).toContain('APP_ENV=local\nAUTRE=valeur\n');
    expect(text.endsWith('\n')).toBe(true);
    expect(text.startsWith('#')).toBe(true);
  });
});
