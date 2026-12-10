import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { zodIssues } from '../client-schema';
import {
  clientEnvSchema,
  EnvValidationError,
  findExposedSecrets,
  jwtRole,
  parseClientEnv,
  validateEnvironment,
} from '../schema';

// Valeurs d'essai : ce ne sont PAS de vrais secrets (aucune ne correspond à un service réel).
const SERVICE_KEY = 'essai-cle-secrete-0000000000000000';
const CRON = 'essai-cron-0000000000000000000000000000';
const HMAC = 'essai-hmac-000000000000000000000000000';
const UPSTASH_TOKEN = 'essai-jeton-upstash-00000000';

const valid = {
  APP_ENV: 'local',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique-000000000000',
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  UPSTASH_REDIS_REST_URL: 'https://essai.invalid',
  UPSTASH_REDIS_REST_TOKEN: UPSTASH_TOKEN,
  CRON_SECRET: CRON,
  SECURITY_HMAC_KEY: HMAC,
  PRODUCTION_SUPABASE_URLS: 'https://prodproject.supabase.co',
} as const;

const required = [
  'APP_ENV',
  'NEXT_PUBLIC_SITE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'CRON_SECRET',
  'SECURITY_HMAC_KEY',
] as const;

/** Construit un faux JWT (non signé) portant un rôle, comme les clés héritées de Supabase. */
function fakeJwt(role: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role, iss: 'essai' })}.signature-essai-0000`;
}

/** Message de l'erreur levée par la validation (échoue le test si elle ne lève rien). */
function failure(env: Record<string, string | undefined>): EnvValidationError {
  try {
    validateEnvironment(env);
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError);
    return error as EnvValidationError;
  }
  throw new Error('La validation aurait dû échouer, elle a réussi.');
}

describe('validateEnvironment : durée absolue maximale des sessions (SESSION_MAX_AGE_DAYS)', () => {
  it('facultative : 30 jours par défaut (absente ou vide)', () => {
    expect(validateEnvironment(valid).server.SESSION_MAX_AGE_DAYS).toBe(30);
    expect(validateEnvironment({ ...valid, SESSION_MAX_AGE_DAYS: '' }).server.SESSION_MAX_AGE_DAYS).toBe(30);
  });

  it('accepte un entier de 1 à 365 jours', () => {
    for (const days of ['1', '7', '90', '365']) {
      expect(validateEnvironment({ ...valid, SESSION_MAX_AGE_DAYS: days }).server.SESSION_MAX_AGE_DAYS).toBe(
        Number(days),
      );
    }
  });

  it.each(['0', '-1', '366', '1.5', 'abc', '7 jours'])('refuse « %s » en citant le NOM de la variable', (days) => {
    const error = failure({ ...valid, SESSION_MAX_AGE_DAYS: days });

    expect(error.message).toContain('SESSION_MAX_AGE_DAYS');
    expect(error.message).not.toContain(days === 'abc' ? 'abc' : '\u0000');
  });
});

describe('validateEnvironment : environnement valide', () => {
  it('accepte un jeu complet de variables', () => {
    const { client, server } = validateEnvironment(valid);

    expect(client.NEXT_PUBLIC_SUPABASE_URL).toBe(valid.NEXT_PUBLIC_SUPABASE_URL);
    expect(server.APP_ENV).toBe('local');
    expect(server.CRON_SECRET).toBe(CRON);
  });

  it('accepte une liste de production vide ou absente', () => {
    const without: Record<string, string | undefined> = { ...valid };
    delete without.PRODUCTION_SUPABASE_URLS;

    expect(validateEnvironment(without).server.PRODUCTION_SUPABASE_URLS).toBeUndefined();
    expect(validateEnvironment({ ...valid, PRODUCTION_SUPABASE_URLS: '' }).server).toBeDefined();
  });

  it('accepte une clé publique au format publiable et une clé secrète au format sb_secret_', () => {
    const env = {
      ...valid,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_essai0000000000000',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_essai000000000000000000',
    };

    expect(() => validateEnvironment(env)).not.toThrow();
  });
});

describe('validateEnvironment : variable manquante', () => {
  it.each(required)('échoue, avec un message clair, quand %s manque', (name) => {
    const env: Record<string, string | undefined> = { ...valid };
    delete env[name];

    const error = failure(env);

    expect(error.message).toContain(name);
    expect(error.message).toContain('variable manquante');
    expect(error.message).toContain('.env.example');
  });

  it.each(required)('traite %s vide comme manquante', (name) => {
    expect(failure({ ...valid, [name]: '   ' }).message).toContain(`${name} : variable manquante`);
  });

  it('signale toutes les variables en cause en une seule fois', () => {
    const error = failure({});

    expect(error.issues.length).toBeGreaterThanOrEqual(required.length);
    for (const name of required) expect(error.message).toContain(name);
    expect(error.message).toContain(`${error.issues.length} problèmes`);
  });
});

describe('validateEnvironment : mauvais format', () => {
  it.each([
    ['NEXT_PUBLIC_SITE_URL', 'pas-une-url'],
    ['NEXT_PUBLIC_SITE_URL', 'ftp://exemple.test'],
    ['NEXT_PUBLIC_SUPABASE_URL', 'localhost:54421'],
    ['UPSTASH_REDIS_REST_URL', 'http://essai.invalid'],
    ['APP_ENV', 'prod'],
    ['CRON_SECRET', 'trop-court'],
    ['SECURITY_HMAC_KEY', 'a'.repeat(31)],
    ['UPSTASH_REDIS_REST_TOKEN', 'court'],
    ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'courte'],
    ['SUPABASE_SERVICE_ROLE_KEY', 'clé avec des espaces dans la valeur 000000'],
    ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'clé publique avec des espaces 000000000'],
    ['PRODUCTION_SUPABASE_URLS', 'https://prod.test, pas-une-url'],
  ])('refuse %s = « %s »', (name, value) => {
    expect(failure({ ...valid, [name]: value }).message).toContain(name);
  });

  it('accepte exactement la longueur minimale des secrets', () => {
    const env = { ...valid, CRON_SECRET: 'a'.repeat(32), SECURITY_HMAC_KEY: 'b'.repeat(32) };

    expect(() => validateEnvironment(env)).not.toThrow();
  });
});

describe('validateEnvironment : secrets exposés avec le préfixe NEXT_PUBLIC_', () => {
  it.each([
    'NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY',
    'NEXT_PUBLIC_CRON_SECRET',
    'NEXT_PUBLIC_SECURITY_HMAC_KEY',
    'NEXT_PUBLIC_UPSTASH_REDIS_REST_TOKEN',
    'NEXT_PUBLIC_API_KEY',
    'NEXT_PUBLIC_DB_PASSWORD',
    'NEXT_PUBLIC_STRIPE_PRIVATE_KEY',
  ])('refuse la variable %s', (name) => {
    const error = failure({ ...valid, [name]: 'une-valeur-quelconque' });

    expect(error.message).toContain(name);
    expect(error.message).toContain('NEXT_PUBLIC_');
  });

  it('refuse une variable publique qui recopie la valeur d’un secret serveur', () => {
    const error = failure({ ...valid, NEXT_PUBLIC_RECOPIE: CRON });

    expect(error.message).toContain('NEXT_PUBLIC_RECOPIE');
    // La valeur du secret n'est jamais recopiée dans le message.
    expect(error.message).not.toContain(CRON);
  });

  it('ne reproche rien aux variables publiques légitimes', () => {
    expect(findExposedSecrets(valid)).toEqual([]);
  });

  it('liste les variables fautives, triées', () => {
    expect(
      findExposedSecrets({
        NEXT_PUBLIC_B_TOKEN: 'x',
        NEXT_PUBLIC_A_SECRET: 'x',
        NEXT_PUBLIC_SITE_URL: 'http://localhost',
        AUTRE_TOKEN: 'x',
      }),
    ).toEqual(['NEXT_PUBLIC_A_SECRET', 'NEXT_PUBLIC_B_TOKEN']);
  });
});

describe('validateEnvironment : clés Supabase', () => {
  it('refuse une clé secrète (sb_secret_) dans la variable publique', () => {
    const error = failure({
      ...valid,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_essai0000000000000000',
    });

    expect(error.message).toContain('NEXT_PUBLIC_SUPABASE_ANON_KEY');
    expect(error.message).toContain('SECRÈTE');
  });

  it('refuse un JWT de rôle service_role dans la variable publique', () => {
    const error = failure({ ...valid, NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt('service_role') });

    expect(error.message).toContain('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  });

  it('accepte un JWT de rôle anon comme clé publique', () => {
    expect(() =>
      validateEnvironment({ ...valid, NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt('anon') }),
    ).not.toThrow();
  });

  it('refuse la clé publique à la place de la clé secrète', () => {
    for (const publicKey of ['sb_publishable_essai000000000000', fakeJwt('anon')]) {
      const error = failure({ ...valid, SUPABASE_SERVICE_ROLE_KEY: publicKey });

      expect(error.message).toContain('SUPABASE_SERVICE_ROLE_KEY');
    }
  });

  it('accepte un JWT de rôle service_role comme clé secrète', () => {
    expect(() =>
      validateEnvironment({ ...valid, SUPABASE_SERVICE_ROLE_KEY: fakeJwt('service_role') }),
    ).not.toThrow();
  });

  it('lit le rôle d’un JWT, et rien pour une autre forme de clé', () => {
    expect(jwtRole(fakeJwt('service_role'))).toBe('service_role');
    expect(jwtRole(fakeJwt('anon'))).toBe('anon');
    expect(jwtRole('sb_publishable_essai')).toBeUndefined();
    expect(jwtRole('a.b.c')).toBeUndefined();
    expect(jwtRole('')).toBeUndefined();
  });
});

describe('validateEnvironment : cohérence entre environnements', () => {
  it('refuse la préproduction sur le projet de production', () => {
    const error = failure({
      ...valid,
      APP_ENV: 'staging',
      NEXT_PUBLIC_SUPABASE_URL: 'https://prodproject.supabase.co',
    });

    expect(error.message).toContain('production');
  });

  it('refuse NODE_ENV=production avec une URL locale hors construction locale', () => {
    const error = failure({ ...valid, NODE_ENV: 'production', APP_ENV: 'staging' });

    expect(error.message).toContain('NODE_ENV=production');
  });

  // Phase 30 : HTTPS obligatoire dès que l'application n'est plus sur un poste local (HSTS, témoins Secure, adresses de retour).
  describe('HTTPS obligatoire hors poste local', () => {
    const remote = {
      ...valid,
      NEXT_PUBLIC_SITE_URL: 'https://preprod.exemple.test',
      NEXT_PUBLIC_SUPABASE_URL: 'https://preprod.supabase.co',
    };

    it.each(['staging', 'production'])('accepte %s avec des adresses HTTPS', (appEnv) => {
      const url = appEnv === 'production' ? 'https://prodproject.supabase.co' : remote.NEXT_PUBLIC_SUPABASE_URL;
      expect(() => validateEnvironment({ ...remote, APP_ENV: appEnv, NEXT_PUBLIC_SUPABASE_URL: url })).not.toThrow();
    });

    it.each(['staging', 'production'])('refuse l’adresse du site en HTTP en %s', (appEnv) => {
      const url = appEnv === 'production' ? 'https://prodproject.supabase.co' : remote.NEXT_PUBLIC_SUPABASE_URL;
      const error = failure({ ...remote, APP_ENV: appEnv, NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SITE_URL: 'http://www.exemple.test' });

      expect(error.message).toContain('NEXT_PUBLIC_SITE_URL');
      expect(error.message).toContain('HTTPS');
    });

    it('refuse l’adresse de Supabase en HTTP en préproduction', () => {
      const error = failure({ ...remote, APP_ENV: 'staging', NEXT_PUBLIC_SUPABASE_URL: 'http://preprod.supabase.co' });

      expect(error.message).toContain('NEXT_PUBLIC_SUPABASE_URL');
      expect(error.message).toContain('HTTPS');
    });

    it('garde le HTTP sur un poste local (développement et tests)', () => {
      expect(() => validateEnvironment(valid)).not.toThrow();
      expect(valid.NEXT_PUBLIC_SITE_URL.startsWith('http://')).toBe(true);
    });
  });
});

describe('messages d’erreur : jamais de valeur', () => {
  it('ne recopient aucune valeur de variable, même invalide', () => {
    const marker = 'valeur-sensible-qui-ne-doit-jamais-sortir';
    const error = failure({
      ...valid,
      CRON_SECRET: 'court',
      SUPABASE_SERVICE_ROLE_KEY: `${marker} avec espace`,
      NEXT_PUBLIC_SITE_URL: marker,
      NEXT_PUBLIC_SECRET_TOKEN: marker,
    });

    expect(error.message).not.toContain(marker);
    expect(error.message).not.toContain(SERVICE_KEY);
    for (const secret of [CRON, HMAC, UPSTASH_TOKEN]) expect(error.message).not.toContain(secret);
  });
});

describe('parseClientEnv', () => {
  it('ne valide que les trois variables publiques', () => {
    const parsed = parseClientEnv({
      NEXT_PUBLIC_SITE_URL: valid.NEXT_PUBLIC_SITE_URL,
      NEXT_PUBLIC_SUPABASE_URL: valid.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: valid.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });

    expect(Object.keys(parsed).sort()).toEqual([
      'NEXT_PUBLIC_SITE_URL',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_URL',
    ]);
  });

  it('échoue, en citant la variable, quand l’une manque', () => {
    expect(() =>
      parseClientEnv({
        NEXT_PUBLIC_SITE_URL: valid.NEXT_PUBLIC_SITE_URL,
        NEXT_PUBLIC_SUPABASE_URL: valid.NEXT_PUBLIC_SUPABASE_URL,
      }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY : variable manquante/);
  });

  it('ne connaît aucun secret : la clé secrète est refusée côté serveur, par validateEnvironment', () => {
    const publicOnly = {
      NEXT_PUBLIC_SITE_URL: valid.NEXT_PUBLIC_SITE_URL,
      NEXT_PUBLIC_SUPABASE_URL: valid.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeJwt('service_role'),
    };

    // Le validateur léger (navigateur) ne cite pas les secrets : il ne détecte pas ce cas...
    expect(() => parseClientEnv(publicOnly)).not.toThrow();
    // ... qui est arrêté au démarrage du serveur (next.config.ts) et à l'import de env/server.
    expect(failure({ ...valid, ...publicOnly }).message).toContain('SECRÈTE');
  });

  it('est défini dans un module qui ne cite aucun secret (il est livré au navigateur)', () => {
    const source = readFileSync(new URL('../client-schema.ts', import.meta.url), 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

    for (const forbidden of [
      /service_role/i,
      /SERVICE_ROLE/,
      /CRON_SECRET/,
      /HMAC/,
      /UPSTASH/,
      /sb_secret_/,
      /SUPABASE_SERVICE/,
    ]) {
      expect(code).not.toMatch(forbidden);
    }
    // client.ts n'importe pas le schéma complet (schema.ts), qui nomme les secrets.
    const client = readFileSync(new URL('../client.ts', import.meta.url), 'utf8');
    expect(client).not.toMatch(/from ['"]\.\/schema['"]/);
  });
});

describe('schéma léger du navigateur et schéma complet : mêmes règles pour les variables publiques', () => {
  const publicOnly = {
    NEXT_PUBLIC_SITE_URL: valid.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_SUPABASE_URL: valid.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: valid.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };

  /** Problèmes relevés par le schéma complet (Zod classique) et par le schéma léger (zod/mini). */
  function both(env: Record<string, string | undefined>) {
    const full = clientEnvSchema.safeParse(env);
    let light: string[] = [];
    try {
      parseClientEnv(env);
    } catch (error) {
      light = [...(error as EnvValidationError).issues];
    }
    return { full: full.success ? [] : zodIssues(full.error), light };
  }

  it.each([
    ['valide', {}],
    ['clé manquante', { NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined }],
    ['URL du site manquante', { NEXT_PUBLIC_SITE_URL: undefined }],
    ['variable vide', { NEXT_PUBLIC_SUPABASE_URL: '  ' }],
    ['URL invalide', { NEXT_PUBLIC_SITE_URL: 'pas-une-url' }],
    ['protocole refusé', { NEXT_PUBLIC_SUPABASE_URL: 'ftp://exemple.test' }],
    ['clé trop courte', { NEXT_PUBLIC_SUPABASE_ANON_KEY: 'courte' }],
    [
      'clé avec une espace',
      { NEXT_PUBLIC_SUPABASE_ANON_KEY: 'clé publique avec des espaces 0000000' },
    ],
    [
      'tout invalide',
      {
        NEXT_PUBLIC_SITE_URL: 'x',
        NEXT_PUBLIC_SUPABASE_URL: 'y',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'z',
      },
    ],
  ])('%s : mêmes problèmes, mêmes messages', (_nom, changes) => {
    const { full, light } = both({ ...publicOnly, ...changes });

    expect(light).toEqual(full);
  });
});
