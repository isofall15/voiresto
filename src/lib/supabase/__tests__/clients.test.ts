import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const createBrowserClient = vi.fn<(...args: unknown[]) => object>(() => ({ kind: 'browser' }));
const createServerClient = vi.fn<(...args: unknown[]) => object>(() => ({ kind: 'server' }));
vi.mock('@supabase/ssr', () => ({ createBrowserClient, createServerClient }));

const createSupabaseClient = vi.fn<(...args: unknown[]) => object>(() => ({ kind: 'admin' }));
vi.mock('@supabase/supabase-js', () => ({ createClient: createSupabaseClient }));

const cookieStore = {
  getAll: vi.fn(() => [{ name: 'sb-session', value: 'valeur' }]),
  set: vi.fn(),
};
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => cookieStore) }));

// Valeurs d'essai, qui ne sont pas de vrais secrets.
const PUBLIC_KEY = 'essai-cle-publique-000000000000';
const SERVICE_KEY = 'essai-cle-secrete-0000000000000000';
const local = {
  APP_ENV: 'local',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: PUBLIC_KEY,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  UPSTASH_REDIS_REST_URL: 'https://essai.invalid',
  UPSTASH_REDIS_REST_TOKEN: 'essai-jeton-upstash-00000000',
  CRON_SECRET: 'essai-cron-0000000000000000000000000000',
  SECURITY_HMAC_KEY: 'essai-hmac-000000000000000000000000000',
  PRODUCTION_SUPABASE_URLS: 'https://prodproject.supabase.co',
};
const staging = {
  ...local,
  APP_ENV: 'staging',
  // Phase 30 : HTTPS obligatoire hors poste local (adresse du site comprise).
  NEXT_PUBLIC_SITE_URL: 'https://preprod.exemple.test',
  NEXT_PUBLIC_SUPABASE_URL: 'https://stagingproject.supabase.co',
};

function stub(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('client navigateur (client.ts)', () => {
  it('utilise l’URL et la clé PUBLIQUE uniquement', async () => {
    stub(local);
    vi.stubGlobal('window', { location: { protocol: 'http:' } });

    const { createClient } = await import('../client');
    createClient();

    const [url, key, options] = createBrowserClient.mock.calls[0] ?? [];
    expect(url).toBe(local.NEXT_PUBLIC_SUPABASE_URL);
    expect(key).toBe(PUBLIC_KEY);
    expect(JSON.stringify(createBrowserClient.mock.calls)).not.toContain(SERVICE_KEY);
    expect(options).toEqual({ cookieOptions: { sameSite: 'lax', secure: false } });
  });

  it('marque le cookie de session « Secure » quand la page est en HTTPS', async () => {
    stub(local);
    vi.stubGlobal('window', { location: { protocol: 'https:' } });

    const { createClient } = await import('../client');
    createClient();

    expect(createBrowserClient.mock.calls[0]?.[2]).toEqual({
      cookieOptions: { sameSite: 'lax', secure: true },
    });
  });

  it('n’importe ni la clé secrète ni les modules réservés au serveur', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../client.ts', import.meta.url), 'utf8');

    expect(source).not.toContain('server-only');
    expect(source).not.toMatch(/env\/server|supabase\/admin|SERVICE_ROLE/);
  });
});

describe('client serveur (server.ts)', () => {
  it('utilise la clé PUBLIQUE et lit la session dans les cookies de la requête', async () => {
    stub(local);

    const { createClient } = await import('../server');
    await createClient();

    const [url, key, options] = createServerClient.mock.calls[0] ?? [];
    expect(url).toBe(local.NEXT_PUBLIC_SUPABASE_URL);
    expect(key).toBe(PUBLIC_KEY);
    expect(JSON.stringify(createServerClient.mock.calls)).not.toContain(SERVICE_KEY);

    const { cookies } = options as { cookies: { getAll: () => unknown } };
    expect(cookies.getAll()).toEqual([{ name: 'sb-session', value: 'valeur' }]);
  });

  it('n’impose pas « Secure » en local (HTTP) mais l’impose ailleurs', async () => {
    stub(local);
    const localModule = await import('../server');
    await localModule.createClient();
    expect(createServerClient.mock.calls[0]?.[2]).toMatchObject({
      cookieOptions: { sameSite: 'lax', secure: false },
    });

    vi.resetModules();
    createServerClient.mockClear();
    stub(staging);
    const stagingModule = await import('../server');
    await stagingModule.createClient();
    expect(createServerClient.mock.calls[0]?.[2]).toMatchObject({
      cookieOptions: { sameSite: 'lax', secure: true },
    });
  });

  it('le cookie de session est « httpOnly » (jamais lisible par le JavaScript de la page), en local comme ailleurs', async () => {
    stub(local);
    const localModule = await import('../server');
    await localModule.createClient();
    expect(createServerClient.mock.calls[0]?.[2]).toMatchObject({
      cookieOptions: { httpOnly: true, sameSite: 'lax' },
    });

    vi.resetModules();
    createServerClient.mockClear();
    stub(staging);
    const stagingModule = await import('../server');
    await stagingModule.createClient();
    expect(createServerClient.mock.calls[0]?.[2]).toMatchObject({
      cookieOptions: { httpOnly: true, sameSite: 'lax', secure: true },
    });
  });

  it('écrit les cookies de session quand c’est possible', async () => {
    stub(local);
    const { createClient } = await import('../server');
    await createClient();
    const { cookies } = (createServerClient.mock.calls[0]?.[2] ?? {}) as {
      cookies: { setAll: (items: unknown[]) => void };
    };

    cookies.setAll([{ name: 'sb-session', value: 'v', options: { path: '/' } }]);

    expect(cookieStore.set).toHaveBeenCalledWith('sb-session', 'v', { path: '/' });
  });

  it('ignore sans erreur l’écriture refusée dans un Server Component (le proxy rafraîchit)', async () => {
    stub(local);
    cookieStore.set.mockImplementationOnce(() => {
      throw new Error('Cookies can only be modified in a Server Action or Route Handler');
    });
    const { createClient } = await import('../server');
    await createClient();
    const { cookies } = (createServerClient.mock.calls[0]?.[2] ?? {}) as {
      cookies: { setAll: (items: unknown[]) => void };
    };

    expect(() => cookies.setAll([{ name: 'a', value: 'b', options: {} }])).not.toThrow();
  });

  it('crée un nouveau client à chaque appel (jamais partagé entre requêtes)', async () => {
    stub(local);
    const { createClient } = await import('../server');

    await createClient();
    await createClient();

    expect(createServerClient).toHaveBeenCalledTimes(2);
  });
});

describe('client administrateur (admin.ts)', () => {
  it('utilise la clé secrète, sans session ni rafraîchissement automatique', async () => {
    stub(local);

    const { createAdminClient } = await import('../admin');
    createAdminClient();

    expect(createSupabaseClient).toHaveBeenCalledWith(local.NEXT_PUBLIC_SUPABASE_URL, SERVICE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
  });

  it('échoue à l’import si la clé secrète manque', async () => {
    stub({ ...local, SUPABASE_SERVICE_ROLE_KEY: '' });

    await expect(import('../admin')).rejects.toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it('déclare « server-only » en première instruction', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of ['admin.ts', 'server.ts']) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      expect(source.split('\n')[0], file).toBe("import 'server-only';");
    }
  });
});
