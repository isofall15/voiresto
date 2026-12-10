import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { clientEnvSchema, serverEnvSchema } from '../../src/lib/env/schema';
import { root } from './helpers';

// Configuration de déploiement (phase 30) : en-têtes HTTPS, variables d'environnement documentées, adresses de retour de
// l'authentification, guides d'exploitation et test de fumée. Ces contrôles ne lisent que des fichiers : aucun réseau.
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8');

// next.config.ts valide l'environnement dès qu'on l'importe (et arrête le processus s'il est invalide) : on lui fournit des
// valeurs d'essai locales, comme le job de vérification de l'intégration continue.
const localEnvironment = {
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
let nextConfig: (typeof import('../../next.config'))['default'];
beforeAll(async () => {
  for (const [name, value] of Object.entries(localEnvironment)) vi.stubEnv(name, value);
  nextConfig = (await import('../../next.config')).default;
});
afterAll(() => vi.unstubAllEnvs());

describe('HTTPS : en-tête Strict-Transport-Security', () => {
  it('est posé sur TOUTES les réponses, pour un an et les sous-domaines', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const everything = rules.find((rule) => rule.source === '/:path*');

    expect(everything).toBeDefined();
    expect(everything?.headers).toContainEqual({
      key: 'Strict-Transport-Security',
      value: 'max-age=31536000; includeSubDomains',
    });
  });

  it('n’active pas le préchargement : il se demande seulement avec l’accord écrit du propriétaire (docs/runbooks/dns.md)', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const values = rules.flatMap((rule) => rule.headers.map((header) => `${header.key}: ${header.value}`));

    expect(values.some((value) => /preload/i.test(value))).toBe(false);
  });

  it('aucune règle ne remplace ou n’affaiblit l’en-tête sur un chemin particulier', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const others = rules.filter((rule) => rule.source !== '/:path*');

    for (const rule of others) {
      expect(rule.headers.map((header) => header.key), rule.source).not.toContain('Strict-Transport-Security');
    }
  });
});

describe('variables d’environnement : .env.example et guide', () => {
  const names = [...Object.keys(clientEnvSchema.shape), ...Object.keys(serverEnvSchema.shape)];
  const example = read('.env.example');
  const declared = [...example.matchAll(/^([A-Z][A-Z0-9_]*)=$/gm)].map((match) => match[1]!);
  const guide = read('docs', 'runbooks', 'environments.md');

  it('.env.example déclare chaque variable que l’application valide au démarrage', () => {
    expect(names.length).toBeGreaterThan(10);
    for (const name of names) expect(declared, name).toContain(name);
  });

  it('.env.example ne déclare aucune variable inconnue de la validation (pas de reste d’une ancienne version)', () => {
    for (const name of declared) expect(names, name).toContain(name);
  });

  it('le guide des environnements nomme chaque variable', () => {
    for (const name of names) expect(guide, name).toContain(name);
  });
});

describe('authentification : adresses de retour et configuration locale de Supabase', () => {
  const config = read('supabase', 'config.toml');

  it('les adresses de retour autorisées sont des adresses locales, jamais un joker ni un autre domaine', () => {
    const line = /^additional_redirect_urls = \[(.*)\]$/m.exec(config);
    expect(line).not.toBeNull();
    const urls = [...(line?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((match) => match[1]!);

    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url, url).not.toContain('*');
      expect(new URL(url).hostname, url).toMatch(/^(localhost|127\.0\.0\.1)$/);
    }
    expect(/^site_url = "(.+)"$/m.exec(config)?.[1]).toMatch(/^http:\/\/localhost:/);
  });

  it('la liste blanche des domaines de production est dans le guide (console Supabase), jamais dans un fichier versionné', () => {
    const guide = read('docs', 'runbooks', 'deploiement.md');

    expect(guide).toMatch(/Site URL/);
    expect(guide).toMatch(/Redirect URLs/);
  });
});

describe('guides d’exploitation (docs/runbooks)', () => {
  const guides: Record<string, string[]> = {
    'deploiement.md': ['npm ci', 'npm run lint', 'npx tsc --noEmit', 'npm test', 'npm run build', 'smoke-test', 'db push', 'CRON_SECRET'],
    'rollback.md': ['Promote', 'migration corrective', 'jamais', 'historique'],
    'dns.md': ['CNAME', 'HTTPS', 'Strict-Transport-Security', 'préchargement'],
    'environments.md': ['Préproduction', 'Production'],
  };

  it.each(Object.entries(guides))('%s existe et couvre ses points essentiels', (file, expected) => {
    const path = join(root, 'docs', 'runbooks', file);
    expect(existsSync(path), file).toBe(true);
    const content = readFileSync(path, 'utf8');
    for (const text of expected) expect(content, `${file} : ${text}`).toContain(text);
  });

  it('les guides ne contiennent aucune valeur de secret (seulement des noms de variables)', () => {
    for (const file of Object.keys(guides)) {
      const content = read('docs', 'runbooks', file);
      expect(content, file).not.toMatch(/sb_secret_[A-Za-z0-9_-]{16,}|sk_live_[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{20,}\.eyJ/);
    }
  });
});

describe('test de fumée post-déploiement', () => {
  it('est lancé par « npm run smoke » et ne dépend d’aucun paquet supplémentaire', () => {
    const manifest = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

    expect(manifest.scripts.smoke).toBe('node scripts/smoke-test.mjs');
    expect(existsSync(join(root, 'scripts', 'smoke-test.mjs'))).toBe(true);
  });

  it('n’envoie que des requêtes de lecture et n’écrit nulle part', () => {
    const script = read('scripts', 'smoke-test.mjs');

    expect(script).not.toMatch(/method:\s*'(POST|PUT|PATCH|DELETE)'/);
    expect(script).not.toMatch(/writeFile|appendFile|createWriteStream/);
  });
});
