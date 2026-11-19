import { describe, expect, it } from 'vitest';
import {
  checkEnvironment,
  formatViolations,
  hostOf,
  isLocalHost,
  isLocalUrl,
  parseUrlList,
  productionHosts,
  type EnvSource,
} from '../safety';

const PRODUCTION = 'https://prodproject.supabase.co';
const STAGING = 'https://stagingproject.supabase.co';
const LOCAL = 'http://127.0.0.1:54421';

/** Codes des violations d'un environnement. */
function codes(env: EnvSource, context: 'runtime' | 'test' = 'runtime') {
  return checkEnvironment(env, context).map((violation) => violation.code);
}

describe('parseUrlList', () => {
  it('découpe sur les virgules, espaces, points-virgules et retours à la ligne', () => {
    expect(parseUrlList('https://a.test, https://b.test;https://c.test\nhttps://d.test')).toEqual([
      'https://a.test',
      'https://b.test',
      'https://c.test',
      'https://d.test',
    ]);
  });

  it('retourne une liste vide pour une valeur absente ou vide', () => {
    expect(parseUrlList(undefined)).toEqual([]);
    expect(parseUrlList('')).toEqual([]);
    expect(parseUrlList('  ,  ')).toEqual([]);
  });
});

describe('adresses locales', () => {
  it.each([
    'localhost',
    'app.localhost',
    '127.0.0.1',
    '127.5.4.3',
    '::1',
    '0.0.0.0',
    'host.docker.internal',
    '10.1.2.3',
    '192.168.1.20',
    '172.16.0.1',
    '172.31.255.1',
  ])('%s est locale', (host) => {
    expect(isLocalHost(host)).toBe(true);
  });

  it.each(['abc.supabase.co', 'example.com', '172.32.0.1', '172.15.0.1', '8.8.8.8', '192.169.1.1'])(
    '%s n’est pas locale',
    (host) => {
      expect(isLocalHost(host)).toBe(false);
    },
  );

  it('reconnaît une URL locale, y compris en IPv6, et refuse une URL invalide', () => {
    expect(isLocalUrl('http://[::1]:54421')).toBe(true);
    expect(isLocalUrl('http://LOCALHOST:3000/path')).toBe(true);
    expect(isLocalUrl('https://prodproject.supabase.co')).toBe(false);
    expect(isLocalUrl('pas une url')).toBe(false);
  });

  it('extrait l’hôte en minuscules', () => {
    expect(hostOf('https://ProdProject.Supabase.CO/rest/v1')).toBe('prodproject.supabase.co');
    expect(hostOf('n’importe quoi')).toBeNull();
  });
});

describe('checkEnvironment : environnement local', () => {
  const local = { APP_ENV: 'local', NEXT_PUBLIC_SUPABASE_URL: LOCAL };

  it('accepte Supabase local', () => {
    expect(codes(local)).toEqual([]);
    expect(codes(local, 'test')).toEqual([]);
  });

  it('accepte une construction locale en mode production (APP_ENV=local, hors Vercel)', () => {
    expect(codes({ ...local, NODE_ENV: 'production' })).toEqual([]);
  });

  it('refuse APP_ENV=local avec une base distante', () => {
    expect(codes({ APP_ENV: 'local', NEXT_PUBLIC_SUPABASE_URL: STAGING })).toContain(
      'local-env-remote-url',
    );
  });

  it('accepte un environnement sans aucune URL (rien à cibler)', () => {
    expect(codes({})).toEqual([]);
    expect(codes({}, 'test')).toEqual([]);
  });

  it('refuse une valeur d’APP_ENV inconnue', () => {
    expect(codes({ APP_ENV: 'prod' })).toContain('invalid-app-env');
  });
});

describe('checkEnvironment : les tests ne ciblent jamais la production', () => {
  it('refuse une URL de production en contexte de test', () => {
    const env = { NEXT_PUBLIC_SUPABASE_URL: PRODUCTION, PRODUCTION_SUPABASE_URLS: PRODUCTION };

    expect(codes(env, 'test')).toContain('test-targets-production');
  });

  it('compare les hôtes sans tenir compte de la casse, du chemin ni du port', () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: 'https://PRODPROJECT.supabase.co:443/rest/v1/',
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
    };

    expect(codes(env, 'test')).toContain('test-targets-production');
  });

  it('refuse APP_ENV=production en contexte de test, même avec une URL locale', () => {
    expect(codes({ APP_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: LOCAL }, 'test')).toContain(
      'test-targets-production',
    );
  });

  it('accepte une base distante de préproduction si la production est déclarée et différente', () => {
    const env = {
      APP_ENV: 'staging',
      NEXT_PUBLIC_SUPABASE_URL: STAGING,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
    };

    expect(codes(env, 'test')).toEqual([]);
  });

  it('refuse une base distante dont on ne peut pas prouver qu’elle n’est pas la production', () => {
    expect(codes({ NEXT_PUBLIC_SUPABASE_URL: STAGING }, 'test')).toContain(
      'test-remote-unverifiable',
    );
  });

  it('ne refuse pas la production en contexte d’exécution normale (c’est son rôle)', () => {
    const env = {
      APP_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
    };

    expect(codes(env, 'runtime')).toEqual([]);
  });
});

describe('checkEnvironment : NODE_ENV=production n’utilise jamais une URL locale', () => {
  it('refuse une adresse locale avec APP_ENV=staging', () => {
    expect(
      codes({
        NODE_ENV: 'production',
        APP_ENV: 'staging',
        NEXT_PUBLIC_SUPABASE_URL: LOCAL,
        PRODUCTION_SUPABASE_URLS: PRODUCTION,
      }),
    ).toContain('production-url-local');
  });

  it('refuse une adresse locale si APP_ENV est absent', () => {
    expect(codes({ NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: LOCAL })).toContain(
      'production-url-local',
    );
  });

  it('refuse une adresse locale sur Vercel, même avec APP_ENV=local', () => {
    expect(
      codes({
        NODE_ENV: 'production',
        VERCEL: '1',
        APP_ENV: 'local',
        NEXT_PUBLIC_SUPABASE_URL: LOCAL,
      }),
    ).toContain('production-url-local');
  });

  it('refuse APP_ENV=production avec une adresse locale (une seule violation de ce code)', () => {
    const found = codes({
      NODE_ENV: 'production',
      APP_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: LOCAL,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
    });

    expect(found.filter((code) => code === 'production-url-local')).toHaveLength(1);
  });
});

describe('checkEnvironment : préproduction et production', () => {
  const staging = {
    APP_ENV: 'staging',
    NEXT_PUBLIC_SUPABASE_URL: STAGING,
    PRODUCTION_SUPABASE_URLS: PRODUCTION,
  };

  it('accepte la préproduction sur son propre projet', () => {
    expect(codes(staging)).toEqual([]);
  });

  it('refuse la préproduction sur le projet de production', () => {
    expect(codes({ ...staging, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION })).toContain(
      'staging-targets-production',
    );
  });

  it('refuse la préproduction sur une adresse locale', () => {
    expect(codes({ ...staging, NEXT_PUBLIC_SUPABASE_URL: LOCAL })).toContain('staging-url-local');
  });

  it('exige la liste des URL de production en préproduction', () => {
    expect(codes({ APP_ENV: 'staging', NEXT_PUBLIC_SUPABASE_URL: STAGING })).toContain(
      'staging-list-empty',
    );
  });

  it('exige que la production figure dans la liste des URL de production', () => {
    const env = {
      APP_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: STAGING,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
    };

    expect(codes(env)).toContain('production-url-undeclared');
    expect(codes({ ...env, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION })).toEqual([]);
  });

  it('refuse une liste de production qui contient une adresse locale', () => {
    expect(codes({ PRODUCTION_SUPABASE_URLS: `${PRODUCTION},${LOCAL}` })).toContain(
      'production-list-local',
    );
  });

  it('expose les hôtes de production déclarés', () => {
    expect(productionHosts({ PRODUCTION_SUPABASE_URLS: `${PRODUCTION}, ${STAGING}` })).toEqual([
      'prodproject.supabase.co',
      'stagingproject.supabase.co',
    ]);
  });
});

describe('checkEnvironment : références à la production hors production', () => {
  it('signale, par leur nom, les variables qui contiennent l’hôte de production', () => {
    const env = {
      APP_ENV: 'local',
      NEXT_PUBLIC_SUPABASE_URL: LOCAL,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
      DATABASE_URL: 'postgresql://postgres:motdepasse@db.prodproject.supabase.co:5432/postgres',
    };

    const violations = checkEnvironment(env, 'test');
    const reference = violations.find((v) => v.code === 'production-reference-in-env');

    expect(reference?.message).toContain('DATABASE_URL');
    // Ni le mot de passe ni l'hôte ne sont recopiés dans le message.
    expect(reference?.message).not.toContain('motdepasse');
    expect(reference?.message).not.toContain('prodproject');
  });

  it('ne reproche rien à l’environnement de production lui-même', () => {
    const env = {
      APP_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
      DATABASE_URL: 'postgresql://postgres:x@db.prodproject.supabase.co:5432/postgres',
    };

    expect(codes(env)).toEqual([]);
  });
});

describe('messages', () => {
  it('ne citent jamais une valeur de variable', () => {
    const env = {
      APP_ENV: 'staging',
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
      SECRET_MARQUEUR: 'valeur-qui-ne-doit-pas-sortir',
    };

    const text = formatViolations(checkEnvironment(env, 'test'));

    expect(text).not.toContain('prodproject');
    expect(text).not.toContain('valeur-qui-ne-doit-pas-sortir');
    expect(text.length).toBeGreaterThan(0);
  });
});
