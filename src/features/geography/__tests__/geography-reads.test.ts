import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

type Recorded = {
  table: string;
  select?: string;
  filters: [string, string, unknown][];
  order?: [string, unknown];
  limit?: number;
};
type Reply = { data: unknown; error: { code: string } | null };

const state = vi.hoisted(() => ({
  calls: [] as Recorded[],
  respond: (() => ({ data: [], error: null })) as (call: Recorded, single: boolean) => Reply,
}));

vi.mock('@/lib/supabase/public', () => ({
  createPublicClient: () => ({
    from(table: string) {
      const record: Recorded = { table, filters: [] };
      state.calls.push(record);
      let single = false;
      const builder = {
        select(columns: string) {
          record.select = columns;
          return builder;
        },
        eq(column: string, value: unknown) {
          record.filters.push(['eq', column, value]);
          return builder;
        },
        is(column: string, value: unknown) {
          record.filters.push(['is', column, value]);
          return builder;
        },
        in(column: string, values: unknown) {
          record.filters.push(['in', column, values]);
          return builder;
        },
        order(column: string, options: unknown) {
          record.order = [column, options];
          return builder;
        },
        limit(count: number) {
          record.limit = count;
          return builder;
        },
        abortSignal() {
          return builder;
        },
        maybeSingle() {
          single = true;
          return builder;
        },
        then(resolve: (reply: Reply) => unknown, reject?: (reason: unknown) => unknown) {
          return Promise.resolve(state.respond(record, single)).then(resolve, reject);
        },
      };
      return builder;
    },
  }),
}));

const { MAX_CHILDREN, listGeoChildren, listGeoCountries, listGeoLevels, loadGeoChainContext } =
  await import('../queries/geography-reads');

const COUNTRY = '4a1f0000-0000-4000-8000-000000000001';
const REGION = '4a1f0000-0000-4000-8000-0000000000a1';
const LEVEL_1 = '4a1f0000-0000-4000-8000-0000000000b1';
const LEVEL_2 = '4a1f0000-0000-4000-8000-0000000000b2';

let logged: LogEntry[];
beforeEach(() => {
  state.calls = [];
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});
afterEach(() => {
  // Aucune lecture publique ne demande « tout » ni une colonne de provenance, de date ou de centre.
  for (const call of state.calls) {
    expect(call.select, `lecture de ${call.table}`).not.toContain('*');
    if (call.table === 'administrative_regions') {
      for (const hidden of ['source', 'data_version', 'centroid', 'created_at', 'updated_at']) {
        expect(call.select, `colonne « ${hidden} »`).not.toContain(hidden);
      }
    }
  }
  setLogSink();
});

const countries = [
  {
    id: COUNTRY,
    iso2: 'SN',
    names: { fr: 'Sénégal', en: 'Senegal' },
    is_active: true,
    default_locale: 'fr',
  },
  {
    id: '4a1f0000-0000-4000-8000-000000000002',
    iso2: 'CI',
    names: { fr: 'Côte d’Ivoire', en: 'Ivory Coast' },
    is_active: false,
    default_locale: 'fr',
  },
  {
    id: '4a1f0000-0000-4000-8000-000000000003',
    iso2: 'BJ',
    names: { fr: 'Bénin', en: 'Benin' },
    is_active: true,
    default_locale: 'fr',
  },
];

describe('listGeoCountries', () => {
  it('ne propose que les pays ouverts, triés par nom dans la langue de la page', async () => {
    state.respond = () => ({ data: countries, error: null });
    expect(await listGeoCountries('fr')).toEqual([
      { id: '4a1f0000-0000-4000-8000-000000000003', iso2: 'BJ', name: 'Bénin' },
      { id: COUNTRY, iso2: 'SN', name: 'Sénégal' },
    ]);
    expect((await listGeoCountries('en')).map((country) => country.name)).toEqual([
      'Benin',
      'Senegal',
    ]);
    expect(state.calls[0]?.select).toBe('id, iso2, names, is_active, default_locale');
  });

  it('peut inclure les pays non ouverts (page de contrôle en environnement local)', async () => {
    state.respond = () => ({ data: countries, error: null });
    const all = await listGeoCountries('fr', { includeInactive: true });
    expect(all.map((country) => country.iso2)).toEqual(['BJ', 'CI', 'SN']);
  });

  it('une erreur de lecture est relancée sans détail technique', async () => {
    state.respond = () => ({ data: null, error: { code: '57014' } });
    await expect(listGeoCountries('fr')).rejects.toThrow(
      'Lecture des pays impossible (code 57014)',
    );
  });

  it('une ligne inattendue n’entre jamais dans les résultats (validation avant usage)', async () => {
    state.respond = () => ({ data: [{ id: 'pas-un-uuid', iso2: 'SN' }], error: null });
    await expect(listGeoCountries('fr')).rejects.toThrow();
  });
});

describe('listGeoLevels', () => {
  const levelRows = [
    {
      id: LEVEL_1,
      depth: 1,
      code: 'region',
      labels: { fr: 'Région' },
      hierarchy_level: 'region',
      is_required: true,
    },
    {
      id: LEVEL_2,
      depth: 2,
      code: 'localite',
      labels: {},
      hierarchy_level: 'locality',
      is_required: false,
    },
  ];

  it('renvoie les niveaux dans l’ordre, avec le nom LOCAL (langue officielle du pays à défaut de la langue de la page)', async () => {
    state.respond = (call) => ({
      data: call.table === 'countries' ? countries : levelRows,
      error: null,
    });
    const levels = await listGeoLevels(COUNTRY, 'ar');
    expect(levels).toEqual([
      {
        id: LEVEL_1,
        depth: 1,
        code: 'region',
        label: 'Région',
        hierarchyLevel: 'region',
        isRequired: true,
      },
      {
        id: LEVEL_2,
        depth: 2,
        code: 'localite',
        label: '',
        hierarchyLevel: 'locality',
        isRequired: false,
      },
    ]);
    const levelCall = state.calls.find((call) => call.table === 'country_admin_levels');
    expect(levelCall?.filters).toContainEqual(['eq', 'country_id', COUNTRY]);
    expect(levelCall?.order).toEqual(['depth', { ascending: true }]);
  });
});

describe('listGeoChildren', () => {
  const rows = [
    {
      id: '4a1f0000-0000-4000-8000-0000000000c2',
      name: 'Thiès',
      translations: {},
      level_id: LEVEL_1,
    },
    {
      id: '4a1f0000-0000-4000-8000-0000000000c1',
      name: 'Dakar',
      translations: { ar: 'داكار' },
      level_id: LEVEL_1,
    },
  ];

  it('premier niveau : unités sans parent, actives, colonnes minimales, triées dans la langue', async () => {
    state.respond = () => ({ data: rows, error: null });
    const options = await listGeoChildren(COUNTRY, null, 'fr');
    expect(options).toEqual([
      { id: '4a1f0000-0000-4000-8000-0000000000c1', name: 'Dakar', levelId: LEVEL_1 },
      { id: '4a1f0000-0000-4000-8000-0000000000c2', name: 'Thiès', levelId: LEVEL_1 },
    ]);
    const call = state.calls[0]!;
    expect(call.table).toBe('administrative_regions');
    expect(call.select).toBe('id, name, translations, level_id');
    expect(call.filters).toEqual([
      ['eq', 'country_id', COUNTRY],
      ['eq', 'is_active', true],
      ['is', 'parent_id', null],
    ]);
    expect(call.limit).toBe(MAX_CHILDREN);
  });

  it('enfants d’une unité : filtre sur le parent (paramètre, jamais du SQL assemblé) ; noms traduits', async () => {
    state.respond = () => ({ data: rows, error: null });
    const options = await listGeoChildren(COUNTRY, REGION, 'ar');
    expect(options[0]?.name).toBe('داكار');
    expect(state.calls[0]?.filters).toContainEqual(['eq', 'parent_id', REGION]);
  });

  it('une liste qui atteint le plafond est journalisée (réponses minimales, aucune surprise silencieuse)', async () => {
    const many = Array.from({ length: MAX_CHILDREN }, (_unused, index) => ({
      id: `4a1f0000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      name: `Unité ${index}`,
      translations: {},
      level_id: LEVEL_1,
    }));
    state.respond = () => ({ data: many, error: null });
    await listGeoChildren(COUNTRY, REGION, 'fr');
    expect(logged.map((entry) => entry.event)).toContain('geography_children_truncated');
  });

  it('une erreur de lecture est relancée sans détail technique', async () => {
    state.respond = () => ({ data: null, error: { code: '42501' } });
    await expect(listGeoChildren(COUNTRY, null, 'fr')).rejects.toThrow(
      'Lecture des unités impossible (code 42501)',
    );
  });
});

describe('loadGeoChainContext', () => {
  const unitRow = (id: string, parent: string | null, level: string) => ({
    id,
    country_id: COUNTRY,
    parent_id: parent,
    level_id: level,
    is_active: true,
  });

  function reply(call: Recorded, single: boolean): Reply {
    if (call.table === 'countries') {
      expect(single).toBe(true);
      return {
        data: {
          id: COUNTRY,
          bbox_west: -17.5,
          bbox_south: 12.3,
          bbox_east: -11.4,
          bbox_north: 16.7,
        },
        error: null,
      };
    }
    if (call.table === 'country_admin_levels') {
      return {
        data: [
          { id: LEVEL_1, depth: 1, code: 'region', hierarchy_level: 'region', is_required: true },
        ],
        error: null,
      };
    }
    return { data: [unitRow(REGION, null, LEVEL_1)], error: null };
  }

  it('lit le pays (avec son emprise), ses niveaux et les unités désignées, avec des colonnes minimales', async () => {
    state.respond = reply;
    const { context, bounds } = await loadGeoChainContext(COUNTRY, [REGION]);
    expect(context.country).toEqual({ id: COUNTRY });
    expect(context.levels).toEqual([
      {
        id: LEVEL_1,
        countryId: COUNTRY,
        depth: 1,
        code: 'region',
        hierarchyLevel: 'region',
        isRequired: true,
      },
    ]);
    expect(context.units).toEqual([
      { id: REGION, countryId: COUNTRY, parentId: null, levelId: LEVEL_1, isActive: true },
    ]);
    expect(bounds).toEqual({ west: -17.5, south: 12.3, east: -11.4, north: 16.7 });

    const unitCall = state.calls.find((call) => call.table === 'administrative_regions');
    expect(unitCall?.select).toBe('id, country_id, parent_id, level_id, is_active');
    expect(unitCall?.filters).toContainEqual(['in', 'id', [REGION]]);
  });

  it('sans identifiant d’unité, la table des subdivisions n’est pas interrogée', async () => {
    state.respond = reply;
    await loadGeoChainContext(COUNTRY, []);
    expect(state.calls.some((call) => call.table === 'administrative_regions')).toBe(false);
  });

  it('pays inexistant : contexte sans pays et sans emprise ; emprise incomplète : ignorée', async () => {
    state.respond = (call, single) =>
      call.table === 'countries' ? { data: null, error: null } : reply(call, single);
    expect((await loadGeoChainContext(COUNTRY, [])).context.country).toBeNull();

    state.respond = (call, single) =>
      call.table === 'countries'
        ? {
            data: {
              id: COUNTRY,
              bbox_west: null,
              bbox_south: null,
              bbox_east: null,
              bbox_north: null,
            },
            error: null,
          }
        : reply(call, single);
    expect((await loadGeoChainContext(COUNTRY, [])).bounds).toBeNull();
  });

  it('une erreur de lecture est relancée sans détail technique', async () => {
    state.respond = (call, single) =>
      call.table === 'administrative_regions'
        ? { data: null, error: { code: '57014' } }
        : reply(call, single);
    await expect(loadGeoChainContext(COUNTRY, [REGION])).rejects.toThrow(
      'Lecture des unités impossible (code 57014)',
    );
  });
});
