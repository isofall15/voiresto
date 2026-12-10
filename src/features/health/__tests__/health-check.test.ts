import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const select = vi.fn();
vi.mock('@/lib/supabase/public', () => ({
  createPublicClient: () => ({
    from: (table: string) => ({
      select: (columns: string) => ({
        limit: () => ({
          abortSignal: () => select(table, columns),
        }),
      }),
    }),
  }),
}));

const { HEALTH_CACHE_MS, createHealthChecker, databaseProbe } = await import('../services/health-check');
const { setLogSink } = await import('@/lib/security/logger');

describe('vérification de santé : mise en cache et regroupement', () => {
  it('retourne « ok » quand la sonde répond, « degraded » sinon, sans jamais lever', async () => {
    expect(await createHealthChecker({ probe: async () => true }).check()).toBe('ok');
    expect(await createHealthChecker({ probe: async () => false }).check()).toBe('degraded');
    expect(
      await createHealthChecker({
        probe: async () => {
          throw new Error('panne');
        },
      }).check(),
    ).toBe('degraded');
  });

  it('garde le résultat 20 secondes : la base ne reçoit pas une requête par appel', async () => {
    let now = 1_000_000;
    const probe = vi.fn(async () => true);
    const checker = createHealthChecker({ probe, now: () => now });

    for (let index = 0; index < 50; index += 1) await checker.check();
    expect(probe).toHaveBeenCalledTimes(1);

    now += HEALTH_CACHE_MS + 1;
    await checker.check();
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('regroupe les appels simultanés en une seule vérification', async () => {
    let release: (value: boolean) => void = () => undefined;
    const probe = vi.fn(() => new Promise<boolean>((resolve) => (release = resolve)));
    const checker = createHealthChecker({ probe });

    const calls = Promise.all([checker.check(), checker.check(), checker.check()]);
    release(true);

    expect(await calls).toEqual(['ok', 'ok', 'ok']);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('retrouve « ok » dès que la base répond de nouveau', async () => {
    let now = 0;
    let healthy = false;
    const checker = createHealthChecker({ probe: async () => healthy, now: () => now });

    expect(await checker.check()).toBe('degraded');
    healthy = true;
    now += HEALTH_CACHE_MS + 1;
    expect(await checker.check()).toBe('ok');
  });
});

describe('sonde de la base : une lecture publique, sans fuite', () => {
  it('lit une ligne des pays avec la clé publique et retourne vrai', async () => {
    select.mockResolvedValueOnce({ data: [{ id: 'x' }], error: null });

    expect(await databaseProbe()).toBe(true);
    expect(select).toHaveBeenCalledWith('countries', 'id');
  });

  it('journalise une erreur de la base par son code seulement, jamais son message', async () => {
    const lines: string[] = [];
    setLogSink((_level, line) => lines.push(line));
    select.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST301', message: 'connexion à db.exemple.supabase.co refusée pour fatou.diop@exemple.com' },
    });

    expect(await databaseProbe()).toBe(false);
    setLogSink();

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ level: 'error', event: 'health_database_unreachable', code: 'PGRST301' });
    expect(lines[0]).not.toContain('supabase.co');
    expect(lines[0]).not.toContain('fatou.diop');
  });

  it('une exception (délai dépassé, réseau coupé) donne faux et ne remonte pas', async () => {
    setLogSink(() => undefined);
    select.mockRejectedValueOnce(new Error('délai dépassé'));

    expect(await databaseProbe()).toBe(false);
    setLogSink();
  });
});
