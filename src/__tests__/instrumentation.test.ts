import { beforeEach, describe, expect, it } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { onRequestError } from '../instrumentation';

let logged: LogEntry[];

beforeEach(() => {
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

const context = {
  routerKind: 'App Router',
  routePath: '/[locale]/dashboard',
  routeType: 'render',
  renderSource: 'react-server-components',
  revalidateReason: undefined,
  renderType: 'dynamic',
} as const;

describe('onRequestError : journalise toute erreur serveur non gérée', () => {
  it('écrit l’empreinte de l’erreur comme identifiant de corrélation', async () => {
    const error = Object.assign(new Error('échec'), { digest: '3892014471' });

    await onRequestError(error, { path: '/fr/dashboard', method: 'GET', headers: {} }, context);

    expect(logged[0]).toMatchObject({
      level: 'error',
      event: 'server_error',
      errorId: '3892014471',
      path: '/fr/dashboard',
      method: 'GET',
      routeType: 'render',
    });
  });

  it('ne journalise ni les paramètres d’URL, ni les en-têtes, ni le corps', async () => {
    await onRequestError(
      new Error('x'),
      {
        path: '/fr/dashboard?email=awa@exemple.sn&token=abc',
        method: 'POST',
        headers: { cookie: 'sb=secret', authorization: 'Bearer abc' },
      },
      context,
    );

    const serialized = JSON.stringify(logged);
    for (const leak of ['awa@exemple.sn', 'token=abc', 'sb=secret', 'Bearer abc']) {
      expect(serialized).not.toContain(leak);
    }
    expect(logged[0]?.path).toBe('/fr/dashboard');
  });

  it('expurge le message de l’erreur d’origine', async () => {
    await onRequestError(
      new Error('compte awa@exemple.sn introuvable'),
      { path: '/fr', method: 'GET', headers: {} },
      context,
    );

    expect(JSON.stringify(logged)).not.toContain('awa@exemple.sn');
  });

  it('accepte une valeur qui n’est pas une Error et une erreur sans empreinte', async () => {
    await onRequestError('texte', { path: '/fr', method: 'GET', headers: {} }, context);

    expect(logged[0]).toMatchObject({ event: 'server_error' });
    expect(logged[0]?.errorId).toBeUndefined();
  });
});
