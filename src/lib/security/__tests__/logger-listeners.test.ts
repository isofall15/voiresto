import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addLogListener, logger, setLogSink, type LogEntry } from '../logger';

let lines: string[];
beforeEach(() => {
  lines = [];
  setLogSink((_level, line) => lines.push(line));
});
afterEach(() => setLogSink());

describe('écouteurs du journal (supervision, phase 31)', () => {
  it('reçoivent l’événement DÉJÀ expurgé, jamais les champs d’origine', () => {
    const received: LogEntry[] = [];
    const remove = addLogListener((entry) => received.push(entry));

    logger.error('server_error', { email: 'fatou.diop@exemple.com', detail: 'échec pour fatou.diop@exemple.com', password: 'secret' });
    remove();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ level: 'error', event: 'server_error', email: '[expurgé]', password: '[expurgé]' });
    expect(JSON.stringify(received[0])).not.toContain('fatou.diop');
  });

  it('peuvent être retirés', () => {
    const listener = vi.fn();
    const remove = addLogListener(listener);

    logger.error('un_evenement');
    remove();
    logger.error('un_evenement');

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('un écouteur qui échoue ne fait pas échouer la requête et n’empêche pas les autres', () => {
    const second = vi.fn();
    const removeFirst = addLogListener(() => {
      throw new Error('écouteur défaillant');
    });
    const removeSecond = addLogListener(second);

    expect(() => logger.error('un_evenement')).not.toThrow();
    removeFirst();
    removeSecond();

    expect(second).toHaveBeenCalledTimes(1);
    expect(lines).toHaveLength(1);
  });

  it('ne reçoivent pas les événements sous le niveau minimal (aucune alerte pour du débogage)', () => {
    const listener = vi.fn();
    const remove = addLogListener(listener);
    vi.stubEnv('LOG_LEVEL', 'error');

    logger.warn('un_avertissement');
    logger.error('une_erreur');
    remove();
    vi.unstubAllEnvs();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0]).toMatchObject({ event: 'une_erreur' });
  });
});
