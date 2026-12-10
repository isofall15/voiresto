import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';

const installAlerting = vi.fn();
vi.mock('../lib/monitoring/install', () => ({ installAlerting }));

let logged: LogEntry[];
beforeEach(() => {
  installAlerting.mockReset();
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});
afterEach(() => {
  vi.unstubAllEnvs();
  setLogSink();
});

describe('register : branche les alertes au démarrage du serveur', () => {
  it('installe les alertes dans l’exécution Node, sous le nom de la marque', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    const { register } = await import('../instrumentation');

    await register();

    expect(installAlerting).toHaveBeenCalledWith({ brand: 'Voiresto' });
  });

  it('ne fait rien dans l’exécution « edge » (ni SMTP ni Redis n’y existent)', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    const { register } = await import('../instrumentation');

    await register();

    expect(installAlerting).not.toHaveBeenCalled();
  });

  it('une installation qui échoue ne fait jamais échouer le démarrage : un avertissement est journalisé', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    installAlerting.mockImplementation(() => {
      throw new Error('Redis injoignable');
    });
    const { register } = await import('../instrumentation');

    await expect(register()).resolves.toBeUndefined();

    expect(logged.map((entry) => entry.event)).toEqual(['alerting_install_failed']);
  });
});
