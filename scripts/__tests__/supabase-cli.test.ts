import { describe, expect, it, vi } from 'vitest';
import { isTransientFailure, withRetries, type CliResult } from '../lib/supabase-cli.mjs';

const ok: CliResult = { status: 0, stdout: 'All tests successful.', stderr: '' };
const connection: CliResult = {
  status: 1,
  stdout: '',
  stderr:
    '{"_tag":"Error","error":{"code":"DbConnectError","message":"failed to connect to postgres: Connection terminated unexpectedly"}}',
};
const realFailure: CliResult = {
  status: 1,
  stdout: '00-environment.test.sql .. 1/8 Failed test 1\nResult: FAIL',
  stderr: '',
};

describe('isTransientFailure : seules les erreurs de connexion sont passagères', () => {
  it.each([
    ['DbConnectError', 'DbConnectError : failed to connect'],
    ['connexion interrompue', 'Connection terminated unexpectedly'],
    ['délai de santé dépassé', 'HealthCheckTimeoutError : container is not ready'],
    ['connexion réinitialisée', 'read ECONNRESET'],
    ['connexion refusée', 'connect ECONNREFUSED 127.0.0.1:54422'],
  ])('%s : rejouable', (_nom, message) => {
    expect(isTransientFailure({ status: 1, stdout: '', stderr: message })).toBe(true);
  });

  it('ne rejoue jamais un vrai échec de test', () => {
    expect(isTransientFailure(realFailure)).toBe(false);
    expect(
      isTransientFailure({ status: 1, stdout: 'not ok 3 - la RLS est activée', stderr: '' }),
    ).toBe(false);
  });

  it('ne rejoue jamais un succès, même si le texte cite une erreur de connexion', () => {
    expect(isTransientFailure({ status: 0, stdout: 'DbConnectError évitée', stderr: '' })).toBe(
      false,
    );
  });
});

describe('withRetries', () => {
  const sleep = () => undefined;

  it('exécute une seule fois ce qui réussit', () => {
    const run = vi.fn(() => ok);

    expect(withRetries(run, { retries: 2, sleep })).toEqual(ok);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('rejoue une erreur de connexion passagère jusqu’au succès', () => {
    const run = vi.fn<() => CliResult>().mockReturnValueOnce(connection).mockReturnValueOnce(ok);

    expect(withRetries(run, { retries: 2, sleep })).toEqual(ok);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('s’arrête après le nombre de tentatives prévu et retourne le dernier échec', () => {
    const run = vi.fn(() => connection);

    expect(withRetries(run, { retries: 2, sleep })).toEqual(connection);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('ne rejoue JAMAIS un vrai échec de test', () => {
    const run = vi.fn(() => realFailure);

    expect(withRetries(run, { retries: 2, sleep })).toEqual(realFailure);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('ne rejoue rien par défaut (zéro nouvelle tentative)', () => {
    const run = vi.fn(() => connection);

    withRetries(run, { sleep });

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('attend entre deux tentatives', () => {
    const wait = vi.fn();
    const run = vi.fn<() => CliResult>().mockReturnValueOnce(connection).mockReturnValueOnce(ok);

    withRetries(run, { retries: 1, delayMs: 1234, sleep: wait });

    expect(wait).toHaveBeenCalledWith(1234);
  });
});
