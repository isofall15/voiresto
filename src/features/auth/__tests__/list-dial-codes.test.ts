import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';

vi.mock('server-only', () => ({}));

type CacheOptions = { revalidate?: number | false; tags?: string[] };

// Cache de données de Next.js, simulé : la première lecture réussie est mémorisée, comme le fait Next.js entre deux
// régénérations ou lors du rendu relancé par une action serveur. `calls` garde les paramètres reçus à la création de la
// fonction mise en cache (clé, durée de validité, étiquettes) ; `has` et `value` sont remis à zéro avant chaque test.
const cache = vi.hoisted(() => ({
  calls: [] as { keys: readonly string[]; options: CacheOptions }[],
  has: false,
  value: undefined as unknown,
}));

vi.mock('next/cache', () => ({
  unstable_cache: (
    read: () => Promise<unknown>,
    keys: readonly string[],
    options: CacheOptions,
  ) => {
    cache.calls.push({ keys, options });
    return async () => {
      if (cache.has) return cache.value;
      cache.value = await read();
      cache.has = true;
      return cache.value;
    };
  },
}));

// Client public de la base : la chaîne « from → select → abortSignal » est simulée. `reads` compte les lectures réelles.
const state: {
  result: { data: unknown; error: { code: string; message: string } | null };
  rejects?: Error;
  selected?: string;
  table?: string;
  signal?: AbortSignal;
  reads: number;
} = { result: { data: [], error: null }, reads: 0 };

vi.mock('@/lib/supabase/public', () => ({
  createPublicClient: () => ({
    from: (table: string) => {
      state.table = table;
      return {
        select: (columns: string) => {
          state.selected = columns;
          return {
            abortSignal: (signal: AbortSignal) => {
              state.signal = signal;
              state.reads += 1;
              return state.rejects ? Promise.reject(state.rejects) : Promise.resolve(state.result);
            },
          };
        },
      };
    },
  }),
}));

const { listDialCodes } = await import('../queries/list-dial-codes');

const NAMES = (fr: string, en: string, ar = 'ع') => ({ fr, en, es: fr, pt: fr, ar });
const ROWS = [
  { iso2: 'SN', dial_code: '221', names: NAMES('Sénégal', 'Senegal') },
  { iso2: 'BF', dial_code: '226', names: NAMES('Burkina Faso', 'Burkina Faso') },
  { iso2: 'CI', dial_code: '225', names: NAMES('Côte d’Ivoire', 'Ivory Coast') },
  { iso2: 'BJ', dial_code: '229', names: NAMES('Bénin', 'Benin') },
];

let logged: LogEntry[];

beforeEach(() => {
  state.result = { data: ROWS, error: null };
  state.reads = 0;
  cache.has = false;
  cache.value = undefined;
  delete state.rejects;
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

describe('listDialCodes', () => {
  it('lit la table countries (code, indicatif, noms) avec le client public', async () => {
    await listDialCodes('fr');

    expect(state.table).toBe('countries');
    expect(state.selected).toBe('iso2, dial_code, names');
  });

  it('libellés « Nom (+indicatif) » dans la langue de la page, triés par nom', async () => {
    const french = await listDialCodes('fr');
    const english = await listDialCodes('en');

    expect(french.map((option) => option.label)).toEqual([
      'Bénin (+229)',
      'Burkina Faso (+226)',
      'Côte d’Ivoire (+225)',
      'Sénégal (+221)',
    ]);
    expect(english.map((option) => option.label)).toEqual([
      'Benin (+229)',
      'Burkina Faso (+226)',
      'Ivory Coast (+225)',
      'Senegal (+221)',
    ]);
  });

  it('fournit le code du pays et l’indicatif sans « + »', async () => {
    const options = await listDialCodes('fr');

    expect(options.find((option) => option.iso2 === 'SN')).toEqual({
      iso2: 'SN',
      dialCode: '221',
      label: 'Sénégal (+221)',
    });
  });

  it('plusieurs pays peuvent partager un indicatif : chacun reste distinct par son code', async () => {
    state.result = {
      data: [
        { iso2: 'RE', dial_code: '262', names: NAMES('La Réunion', 'Réunion') },
        { iso2: 'YT', dial_code: '262', names: NAMES('Mayotte', 'Mayotte') },
      ],
      error: null,
    };

    const options = await listDialCodes('fr');

    expect(options.map((option) => option.iso2).sort()).toEqual(['RE', 'YT']);
  });

  it('un nom absent dans la langue de la page se replie sur le français', async () => {
    state.result = {
      data: [{ iso2: 'SN', dial_code: '221', names: { fr: 'Sénégal' } }],
      error: null,
    };

    expect((await listDialCodes('pt'))[0]?.label).toBe('Sénégal (+221)');
  });

  it('un pays sans aucun nom exploitable est ignoré, les autres restent', async () => {
    state.result = {
      data: [
        { iso2: 'SN', dial_code: '221', names: { fr: '' } },
        { iso2: 'BF', dial_code: '226', names: { fr: 'Burkina Faso' } },
      ],
      error: null,
    };

    expect((await listDialCodes('fr')).map((option) => option.iso2)).toEqual(['BF']);
  });

  it('table vide : liste vide', async () => {
    state.result = { data: [], error: null };

    expect(await listDialCodes('fr')).toEqual([]);
  });

  it('erreur de la base : liste vide (repli sur le champ libre) et incident journalisé sans donnée personnelle', async () => {
    state.result = { data: null, error: { code: '42501', message: 'permission denied' } };

    expect(await listDialCodes('fr')).toEqual([]);
    expect(logged.some((entry) => entry.event === 'dial_codes_unavailable')).toBe(true);
  });

  it('base injoignable ou délai dépassé : liste vide, la page ne casse pas', async () => {
    state.rejects = new Error('fetch failed');

    expect(await listDialCodes('fr')).toEqual([]);
    expect(logged.some((entry) => entry.event === 'dial_codes_unavailable')).toBe(true);
  });

  it.each([
    ['indicatif invalide', [{ iso2: 'SN', dial_code: '0221', names: { fr: 'Sénégal' } }]],
    ['code de pays invalide', [{ iso2: 'sn', dial_code: '221', names: { fr: 'Sénégal' } }]],
    ['noms absents', [{ iso2: 'SN', dial_code: '221' }]],
    ['réponse qui n’est pas une liste', { iso2: 'SN' }],
  ])('ligne inattendue (%s) : liste vide plutôt qu’une liste fausse', async (_label, data) => {
    state.result = { data, error: null };

    expect(await listDialCodes('fr')).toEqual([]);
    expect(logged.some((entry) => entry.event === 'dial_codes_unavailable')).toBe(true);
  });

  it('la lecture est bornée dans le temps (signal d’annulation)', async () => {
    await listDialCodes('fr');

    expect(state.signal).toBeInstanceOf(AbortSignal);
  });
});

// Défaut constaté le 20/11/2026 : un build lancé sur un poste chargé a vu les cinq lectures des pays dépasser 5 secondes ;
// les pages ont été construites SANS liste. À l'exécution, une page ne doit jamais rester suspendue à la base (5 secondes) ;
// à la construction, personne n'attend : le délai est large (30 secondes).
describe('listDialCodes : délai de la lecture', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('à l’exécution, la lecture est abandonnée après 5 secondes', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PHASE', 'phase-production-server');

    await listDialCodes('fr');

    expect(timeout).toHaveBeenCalledWith(5000);
  });

  it('à la construction, la lecture dispose de 30 secondes (poste chargé, base lente à répondre)', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');

    await listDialCodes('fr');

    expect(timeout).toHaveBeenCalledWith(30000);
  });
});

// Défaut constaté le 20/11/2026 : la page d'inscription est régénérée toutes les heures. Une lecture en échec à ce moment
// (base lente ou indisponible) donnait une liste VIDE, que la mise en cache conservait pendant une heure pour tous les
// visiteurs. En production, à l'exécution, l'échec doit donc faire échouer la régénération : la page précédente (complète)
// reste servie et la lecture est retentée à la requête suivante.
describe('listDialCodes : régénération de la page en production', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function runInProduction(phase: 'phase-production-server' | 'phase-production-build'): void {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PHASE', phase);
  }

  it('à l’exécution, une lecture qui échoue (délai, base injoignable) fait échouer le rendu au lieu de produire une liste vide', async () => {
    runInProduction('phase-production-server');
    state.rejects = new Error('fetch failed');

    await expect(listDialCodes('fr')).rejects.toThrow();
    expect(logged.some((entry) => entry.event === 'dial_codes_unavailable')).toBe(true);
  });

  it('à l’exécution, une erreur renvoyée par la base fait aussi échouer le rendu', async () => {
    runInProduction('phase-production-server');
    state.result = { data: null, error: { code: '57014', message: 'canceling statement' } };

    await expect(listDialCodes('fr')).rejects.toThrow();
  });

  it('à l’exécution, une ligne inattendue fait échouer le rendu plutôt que de publier une liste fausse', async () => {
    runInProduction('phase-production-server');
    state.result = {
      data: [{ iso2: 'sn', dial_code: '221', names: { fr: 'Sénégal' } }],
      error: null,
    };

    await expect(listDialCodes('fr')).rejects.toThrow();
  });

  it('à l’exécution, une table réellement vide n’est pas un échec : liste vide', async () => {
    runInProduction('phase-production-server');
    state.result = { data: [], error: null };

    expect(await listDialCodes('fr')).toEqual([]);
  });

  it('à l’exécution, une lecture réussie donne la liste complète', async () => {
    runInProduction('phase-production-server');

    expect(await listDialCodes('fr')).toHaveLength(4);
  });

  it('à la construction (intégration continue sans base), l’échec donne une liste vide : le build passe', async () => {
    runInProduction('phase-production-build');
    state.rejects = new Error('fetch failed');

    expect(await listDialCodes('fr')).toEqual([]);
    expect(logged.some((entry) => entry.event === 'dial_codes_unavailable')).toBe(true);
  });
});

// Défaut constaté le 20/11/2026 (parcours d'inscription sur un poste chargé) : l'action d'inscription pose un cookie, donc
// Next.js refait le rendu de la page d'inscription DANS la requête de l'action, et ce rendu relisait la table countries.
// Une lecture lente faisait alors échouer l'inscription elle-même (réponse d'erreur alors que le compte était créé). La lecture
// passe donc par le cache de données de Next.js : après une première lecture réussie (construction ou régénération), ni le
// rendu relancé par une action ni la régénération suivante ne dépendent plus de la base.
describe('listDialCodes : cache de données de Next.js', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('la lecture est mise en cache : clé dédiée, validité d’une heure (celle de la page), étiquette « countries »', () => {
    expect(cache.calls).toHaveLength(1);
    expect(cache.calls[0]?.keys).toEqual(['auth-dial-codes']);
    expect(cache.calls[0]?.options).toEqual({ revalidate: 3600, tags: ['countries'] });
  });

  it('un second appel (rendu relancé par une action) ne relit pas la base', async () => {
    await listDialCodes('fr');
    await listDialCodes('en');

    expect(state.reads).toBe(1);
  });

  it('après une lecture réussie, une base devenue injoignable ne vide pas la liste et ne fait pas échouer le rendu, même en production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PHASE', 'phase-production-server');
    expect(await listDialCodes('fr')).toHaveLength(4);

    state.rejects = new Error('fetch failed');

    expect(await listDialCodes('fr')).toHaveLength(4);
    expect(logged.some((entry) => entry.event === 'dial_codes_unavailable')).toBe(false);
  });

  it('une lecture en échec n’est jamais mémorisée : la suivante relit la base', async () => {
    state.rejects = new Error('fetch failed');
    expect(await listDialCodes('fr')).toEqual([]);

    delete state.rejects;

    expect(await listDialCodes('fr')).toHaveLength(4);
    expect(state.reads).toBe(2);
  });
});
