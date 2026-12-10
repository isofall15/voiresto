import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LogEntry } from '@/lib/security/logger';

vi.mock('server-only', () => ({}));

const env: Record<string, unknown> = {
  UPSTASH_REDIS_REST_URL: 'https://essai.invalid',
  UPSTASH_REDIS_REST_TOKEN: 'essai-jeton-upstash-00000000',
};
vi.mock('@/lib/env/server', () => ({ serverEnv: env }));

const mailer = vi.fn<() => ((message: unknown) => Promise<void>) | null>(() => null);
vi.mock('../alert-mailer', () => ({ alertMailerFromEnv: () => mailer() }));
vi.mock('@upstash/redis', () => ({ Redis: class {} }));

beforeEach(() => {
  // Chaque test repart d'un module d'installation neuf (l'état « déjà installé » est dans le module).
  vi.resetModules();
  mailer.mockReset().mockReturnValue(null);
});

/** Charge l'installation et le journal DE LA MÊME instance de modules, avec une sortie de journal inspectable. */
async function load() {
  const loggerModule = await import('@/lib/security/logger');
  const logged: LogEntry[] = [];
  loggerModule.setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
  const { installAlerting } = await import('../install');
  return { installAlerting, logger: loggerModule.logger, logged };
}

describe('installation des alertes au démarrage', () => {
  it('sans configuration, ne branche rien et le dit dans le journal', async () => {
    const { installAlerting, logged } = await load();

    expect(installAlerting({ brand: 'Voiresto' })).toBe(false);
    expect(logged.map((line) => line.event)).toEqual(['alerting_not_configured']);
  });

  it('avec une configuration, branche les alertes une seule fois', async () => {
    const sent: unknown[] = [];
    mailer.mockReturnValue(async (message) => {
      sent.push(message);
    });
    const { installAlerting, logger, logged } = await load();

    expect(installAlerting({ brand: 'Voiresto' })).toBe(true);
    expect(installAlerting({ brand: 'Voiresto' })).toBe(true);
    expect(logged.filter((line) => line.event === 'alerting_enabled')).toHaveLength(1);

    logger.error('cron_failed', { job: 'expire-subscriptions' });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
  });
});
