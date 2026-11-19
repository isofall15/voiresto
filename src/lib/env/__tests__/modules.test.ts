import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// « server-only » échoue volontairement hors d'un composant serveur : on le neutralise pour les tests.
vi.mock('server-only', () => ({}));

// Valeurs d'essai, qui ne sont pas de vrais secrets.
const base = {
  APP_ENV: 'local',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique-000000000000',
  SUPABASE_SERVICE_ROLE_KEY: 'essai-cle-secrete-0000000000000000',
  UPSTASH_REDIS_REST_URL: 'https://essai.invalid',
  UPSTASH_REDIS_REST_TOKEN: 'essai-jeton-upstash-00000000',
  CRON_SECRET: 'essai-cron-0000000000000000000000000000',
  SECURITY_HMAC_KEY: 'essai-hmac-000000000000000000000000000',
  PRODUCTION_SUPABASE_URLS: 'https://prodproject.supabase.co, https://autre.supabase.co',
} as const;

function stub(overrides: Record<string, string> = {}) {
  for (const [name, value] of Object.entries({ ...base, ...overrides })) vi.stubEnv(name, value);
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('src/lib/env/server.ts', () => {
  it('exporte les variables secrètes validées, avec la liste de production découpée', async () => {
    stub();

    const { serverEnv } = await import('../server');

    expect(serverEnv.APP_ENV).toBe('local');
    expect(serverEnv.SUPABASE_SERVICE_ROLE_KEY).toBe(base.SUPABASE_SERVICE_ROLE_KEY);
    expect(serverEnv.PRODUCTION_SUPABASE_URLS).toEqual([
      'https://prodproject.supabase.co',
      'https://autre.supabase.co',
    ]);
  });

  it('retourne une liste de production vide quand elle n’est pas déclarée', async () => {
    stub({ PRODUCTION_SUPABASE_URLS: '' });

    const { serverEnv } = await import('../server');

    expect(serverEnv.PRODUCTION_SUPABASE_URLS).toEqual([]);
  });

  it('échoue à l’import, avec un message clair, quand une variable manque', async () => {
    stub({ SECURITY_HMAC_KEY: '' });

    await expect(import('../server')).rejects.toThrow(/SECURITY_HMAC_KEY : variable manquante/);
  });

  it('échoue à l’import quand un secret est exposé par le préfixe NEXT_PUBLIC_', async () => {
    stub({ NEXT_PUBLIC_CRON_SECRET: 'essai' });

    await expect(import('../server')).rejects.toThrow(/NEXT_PUBLIC_CRON_SECRET/);
  });

  it('échoue à l’import quand l’environnement et les URL sont incohérents', async () => {
    stub({ APP_ENV: 'staging' });

    await expect(import('../server')).rejects.toThrow(/staging/);
  });

  it('déclare « server-only » en première instruction', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');

    expect(source.split('\n')[0]).toBe("import 'server-only';");
  });
});

describe('src/lib/env/client.ts', () => {
  it('exporte uniquement les trois variables publiques', async () => {
    stub();

    const { clientEnv } = await import('../client');

    expect(clientEnv).toEqual({
      NEXT_PUBLIC_SITE_URL: base.NEXT_PUBLIC_SITE_URL,
      NEXT_PUBLIC_SUPABASE_URL: base.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: base.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });
  });

  it('n’expose jamais un secret serveur', async () => {
    stub();

    const { clientEnv } = await import('../client');
    const serialized = JSON.stringify(clientEnv);

    for (const secret of [
      base.SUPABASE_SERVICE_ROLE_KEY,
      base.CRON_SECRET,
      base.SECURITY_HMAC_KEY,
      base.UPSTASH_REDIS_REST_TOKEN,
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('échoue à l’import quand la clé publique manque', async () => {
    stub({ NEXT_PUBLIC_SUPABASE_ANON_KEY: '' });

    await expect(import('../client')).rejects.toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  });

  it('valide côté serveur mais pas dans le navigateur (où les valeurs sont déjà validées et insérées au build)', async () => {
    stub({ NEXT_PUBLIC_SITE_URL: 'pas-une-url' });
    // Serveur : la valeur invalide arrête l'import.
    await expect(import('../client')).rejects.toThrow(/NEXT_PUBLIC_SITE_URL/);

    // Navigateur : aucun appel à Zod, les valeurs sont reprises telles quelles.
    vi.resetModules();
    vi.stubGlobal('window', {});
    const { clientEnv } = await import('../client');
    expect(clientEnv.NEXT_PUBLIC_SITE_URL).toBe('pas-une-url');
    expect(clientEnv.NEXT_PUBLIC_SUPABASE_URL).toBe(base.NEXT_PUBLIC_SUPABASE_URL);
    vi.unstubAllGlobals();
  });

  it('conditionne la validation à « typeof window » (sans cela, Zod serait embarqué dans le navigateur)', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../client.ts', import.meta.url), 'utf8');

    expect(source).toMatch(/typeof window === 'undefined'\s*\?\s*parseClientEnv/);
  });

  it('ne dépend pas de « server-only » ni du module des secrets (il est chargé par le navigateur)', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../client.ts', import.meta.url), 'utf8');

    expect(source).not.toContain('server-only');
    expect(source).not.toMatch(/from ['"]\.\/server['"]/);
    expect(source).not.toContain('SERVICE_ROLE');
  });
});
