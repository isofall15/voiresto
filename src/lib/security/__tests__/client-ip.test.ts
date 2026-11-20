import { describe, expect, it } from 'vitest';
import { UNKNOWN_IP, getClientIp } from '../client-ip';

const onVercel = { VERCEL: '1' };

describe('getClientIp : seuls les en-têtes posés par Vercel sont crus', () => {
  it('lit x-vercel-forwarded-for sur Vercel', () => {
    const headers = new Headers({ 'x-vercel-forwarded-for': '41.82.10.5' });

    expect(getClientIp(headers, onVercel)).toBe('41.82.10.5');
  });

  it('prend la première adresse d’une liste', () => {
    const headers = new Headers({ 'x-vercel-forwarded-for': '41.82.10.5, 10.0.0.1' });

    expect(getClientIp(headers, onVercel)).toBe('41.82.10.5');
  });

  it('accepte une adresse IPv6', () => {
    const headers = new Headers({ 'x-vercel-forwarded-for': '2001:db8::1' });

    expect(getClientIp(headers, onVercel)).toBe('2001:db8::1');
  });

  it('retombe sur x-real-ip, aussi posé par Vercel', () => {
    expect(getClientIp(new Headers({ 'x-real-ip': '41.82.10.5' }), onVercel)).toBe('41.82.10.5');
  });

  it.each(['x-forwarded-for', 'forwarded', 'x-client-ip', 'cf-connecting-ip', 'true-client-ip'])(
    'ignore l’en-tête %s, que le client peut falsifier',
    (name) => {
      const headers = new Headers({ [name]: '6.6.6.6' });

      expect(getClientIp(headers, onVercel)).toBe(UNKNOWN_IP);
    },
  );

  it('ignore x-forwarded-for même quand un en-tête de Vercel est présent', () => {
    const headers = new Headers({
      'x-forwarded-for': '6.6.6.6',
      'x-vercel-forwarded-for': '41.82.10.5',
    });

    expect(getClientIp(headers, onVercel)).toBe('41.82.10.5');
  });

  it('refuse une valeur qui n’est pas une adresse IP', () => {
    expect(getClientIp(new Headers({ 'x-vercel-forwarded-for': '<script>' }), onVercel)).toBe(
      UNKNOWN_IP,
    );
  });

  it('hors Vercel, aucun en-tête n’est digne de confiance', () => {
    const headers = new Headers({
      'x-vercel-forwarded-for': '41.82.10.5',
      'x-real-ip': '41.82.10.5',
    });

    expect(getClientIp(headers, {})).toBe(UNKNOWN_IP);
  });

  it('retourne « unknown » quand aucun en-tête n’existe', () => {
    expect(getClientIp(new Headers(), onVercel)).toBe(UNKNOWN_IP);
  });
});

describe('getClientIp : adresse IP propre à chaque test de parcours (E2E_TRUST_IP_HEADER)', () => {
  const header = new Headers({ 'x-vercel-forwarded-for': '10.20.30.40' });

  it('en local, avec la variable de test : lit l’en-tête de Vercel', () => {
    expect(getClientIp(header, { APP_ENV: 'local', E2E_TRUST_IP_HEADER: '1' })).toBe('10.20.30.40');
  });

  it('en local, sans la variable : « unknown » (comportement habituel)', () => {
    expect(getClientIp(header, { APP_ENV: 'local' })).toBe(UNKNOWN_IP);
  });

  it.each(['staging', 'production', 'preview', undefined])(
    'environnement « %s » : la variable de test est sans effet (double verrou)',
    (appEnv) => {
      const env: Record<string, string | undefined> = { E2E_TRUST_IP_HEADER: '1' };
      if (appEnv) env.APP_ENV = appEnv;

      expect(getClientIp(header, env)).toBe(UNKNOWN_IP);
    },
  );

  it.each(['0', 'true', 'oui', ''])('la valeur « %s » n’active pas le mode de test', (value) => {
    expect(getClientIp(header, { APP_ENV: 'local', E2E_TRUST_IP_HEADER: value })).toBe(UNKNOWN_IP);
  });

  it('même avec la variable, x-forwarded-for reste ignoré et une adresse invalide aussi', () => {
    const env = { APP_ENV: 'local', E2E_TRUST_IP_HEADER: '1' };

    expect(getClientIp(new Headers({ 'x-forwarded-for': '6.6.6.6' }), env)).toBe(UNKNOWN_IP);
    expect(getClientIp(new Headers({ 'x-vercel-forwarded-for': 'pas-une-ip' }), env)).toBe(
      UNKNOWN_IP,
    );
  });
});
