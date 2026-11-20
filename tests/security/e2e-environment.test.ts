import { afterEach, describe, expect, it, vi } from 'vitest';

// Les tests de parcours (tests/e2e/helpers/local-stack.ts) lisent la configuration de la pile locale. En intégration continue,
// le flux de travail ne crée AUCUN fichier .env.local : `node scripts/write-local-env.mjs --github-env` pose les variables dans
// l'environnement du processus. Défaut constaté sur GitHub le 20/11/2026 : les tests de parcours d'inscription échouaient tous
// (« NEXT_PUBLIC_SUPABASE_URL ne désigne pas une adresse locale »), car seuls les fichiers étaient lus.
//
// Les variables du processus priment sur les fichiers ; une adresse non locale reste refusée, d'où qu'elle vienne.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('tests de parcours : configuration de la pile locale', () => {
  it('lit les variables du processus, qui priment sur les fichiers .env (intégration continue : aucun fichier)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54421');
    vi.stubEnv('SECURITY_HMAC_KEY', 'cle-de-signature-du-processus');
    vi.resetModules();

    const stack = await import('../e2e/helpers/local-stack');

    expect(stack.hmacKey()).toBe('cle-de-signature-du-processus');
  });

  it('refuse une adresse non locale, même fournie par le processus', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://projet-distant.example.com');
    vi.resetModules();

    await expect(import('../e2e/helpers/local-stack')).rejects.toThrow(/adresse locale/);
  });
});
