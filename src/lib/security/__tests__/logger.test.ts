import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logger, setLogSink, type LogEntry, type LogLevel } from '../logger';

// Faux jeton JWT construit à l'exécution : un jeton écrit en clair dans le dépôt serait (à juste titre) signalé par l'analyse
// des secrets, qui ne tolère que les valeurs d'essai.
const base64url = (text: string) => Buffer.from(text).toString('base64url');
const fakeJwt = [
  base64url('{"alg":"HS256"}'),
  base64url('{"sub":"123"}'),
  base64url('signature-essai'),
].join('.');

let lines: Array<{ level: LogLevel; entry: LogEntry }>;

beforeEach(() => {
  lines = [];
  setLogSink((level, line) => lines.push({ level, entry: JSON.parse(line) as LogEntry }));
});

afterEach(() => {
  setLogSink();
  vi.unstubAllEnvs();
});

describe('logger : une ligne JSON structurée par événement', () => {
  it('écrit niveau, horodatage, événement et champs', () => {
    logger.info('action_executed', { requestId: 'req_1', route: 'restaurant.update' });

    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe('info');
    expect(lines[0]?.entry).toMatchObject({
      level: 'info',
      event: 'action_executed',
      requestId: 'req_1',
      route: 'restaurant.update',
    });
    expect(new Date(lines[0]!.entry.time as string).toString()).not.toBe('Invalid Date');
  });

  it('expurge e-mails, téléphones, mots de passe, jetons et coordonnées', () => {
    logger.error('login_failed', {
      email: 'awa@exemple.sn',
      phone: '+221771234567',
      password: 'MotDePasse-Tres-Secret',
      accessToken: fakeJwt,
      latitude: 14.6928,
      longitude: -17.4467,
      detail: 'utilisateur awa@exemple.sn rejeté',
    });

    const serialized = JSON.stringify(lines[0]?.entry);
    for (const secret of [
      'awa@exemple.sn',
      '+221771234567',
      'MotDePasse-Tres-Secret',
      fakeJwt.slice(0, 12),
      '14.6928',
      '-17.4467',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(lines[0]?.entry).toMatchObject({
      email: '[expurgé]',
      detail: 'utilisateur [expurgé] rejeté',
    });
  });

  it('ne journalise l’adresse IP que condensée', () => {
    logger.warn('rate_limited', { ip: '41.82.10.5', ipHash: 'f'.repeat(64) });

    expect(lines[0]?.entry).toMatchObject({ ip: '[expurgé]', ipHash: 'f'.repeat(64) });
  });

  it('envoie les avertissements et erreurs sur la sortie d’erreur', () => {
    logger.debug('a');
    logger.info('b');
    logger.warn('c');
    logger.error('d');

    expect(lines.map((line) => line.level)).toEqual(['debug', 'info', 'warn', 'error']);
  });

  it('applique le niveau minimal : « info » en production, « debug » ailleurs, LOG_LEVEL prioritaire', () => {
    vi.stubEnv('NODE_ENV', 'production');
    logger.debug('masqué');
    logger.info('visible');
    expect(lines.map((line) => line.entry.event)).toEqual(['visible']);

    lines.length = 0;
    vi.stubEnv('LOG_LEVEL', 'error');
    logger.warn('masqué');
    logger.error('visible');
    expect(lines.map((line) => line.entry.event)).toEqual(['visible']);
  });

  it('journalise une erreur avec nom, message expurgé et trace', () => {
    logger.error('request_failed', { cause: new Error('échec pour awa@exemple.sn') });

    const cause = lines[0]?.entry.cause as { name: string; message: string; stack: string };
    expect(cause.name).toBe('Error');
    expect(cause.message).toContain('[expurgé]');
    expect(cause.stack).not.toContain('awa@exemple.sn');
  });

  it('ne fait jamais échouer la requête si la destination échoue', () => {
    setLogSink(() => {
      throw new Error('disque plein');
    });

    expect(() => logger.error('x', { requestId: 'r' })).not.toThrow();
  });

  it('écrit par défaut une ligne JSON sur la sortie standard, ou sur la sortie d’erreur pour warn et error', () => {
    setLogSink();
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      logger.info('sur_stdout');
      logger.warn('sur_stderr_1');
      logger.error('sur_stderr_2');
      expect(info).toHaveBeenCalledOnce();
      expect(error).toHaveBeenCalledTimes(2);
      expect(String(info.mock.calls[0]?.[0])).toContain('"event":"sur_stdout"');
      expect(String(error.mock.calls[1]?.[0])).toContain('"event":"sur_stderr_2"');
    } finally {
      info.mockRestore();
      error.mockRestore();
    }
  });
});
