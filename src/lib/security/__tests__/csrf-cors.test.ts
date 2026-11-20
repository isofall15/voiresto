import { describe, expect, it } from 'vitest';
import { corsHeadersFor } from '../cors';
import {
  checkOrigin,
  hasExpectedContentType,
  isMutatingMethod,
  isServerToServerPath,
  mediaType,
  originOf,
} from '../csrf';

const SITE = 'https://www.nearesto.com';
const base = { fetchSite: null, requestOrigin: 'https://www.nearesto.com', siteUrl: SITE };

describe('checkOrigin : une requête modifiante doit venir de notre origine', () => {
  it('accepte l’origine du site', () => {
    expect(checkOrigin({ ...base, origin: 'https://www.nearesto.com' })).toEqual({ ok: true });
  });

  it('accepte l’origine de la requête elle-même (prévisualisation, serveur de test)', () => {
    const result = checkOrigin({
      origin: 'https://preview-abc.vercel.app',
      fetchSite: null,
      requestOrigin: 'https://preview-abc.vercel.app',
      siteUrl: SITE,
    });

    expect(result.ok).toBe(true);
  });

  it.each([
    'https://evil.example',
    'http://www.nearesto.com', // même domaine mais autre schéma
    'https://www.nearesto.com:8443', // autre port
    'https://evil.nearesto.com', // sous-domaine
    'https://www.nearesto.com.evil.example', // préfixe trompeur
    'null', // iframe isolée, redirection anonymisante
    '',
  ])('refuse l’origine « %s »', (origin) => {
    expect(checkOrigin({ ...base, origin }).ok).toBe(false);
  });

  it('sans Origin : accepte same-origin et none, refuse le reste', () => {
    expect(checkOrigin({ ...base, origin: null, fetchSite: 'same-origin' }).ok).toBe(true);
    expect(checkOrigin({ ...base, origin: null, fetchSite: 'none' }).ok).toBe(true);
    expect(checkOrigin({ ...base, origin: null, fetchSite: 'cross-site' }).ok).toBe(false);
    expect(checkOrigin({ ...base, origin: null, fetchSite: 'same-site' }).ok).toBe(false);
    expect(checkOrigin({ ...base, origin: null, fetchSite: null }).ok).toBe(false);
  });

  it('un Origin étranger l’emporte sur un Sec-Fetch-Site flatteur', () => {
    expect(
      checkOrigin({ ...base, origin: 'https://evil.example', fetchSite: 'same-origin' }).ok,
    ).toBe(false);
  });
});

describe('utilitaires CSRF', () => {
  it('isMutatingMethod : POST, PUT, PATCH, DELETE (sans casse)', () => {
    for (const method of ['POST', 'put', 'Patch', 'DELETE'])
      expect(isMutatingMethod(method)).toBe(true);
    for (const method of ['GET', 'HEAD', 'OPTIONS']) expect(isMutatingMethod(method)).toBe(false);
  });

  it('isServerToServerPath : webhooks et tâches planifiées seulement', () => {
    expect(isServerToServerPath('/api/webhooks/wave')).toBe(true);
    expect(isServerToServerPath('/api/cron/expire')).toBe(true);
    expect(isServerToServerPath('/api/webhooks')).toBe(false);
    expect(isServerToServerPath('/api/restaurants')).toBe(false);
    expect(isServerToServerPath('/api/other/webhooks/x')).toBe(false);
  });

  it('originOf : origine d’une URL, null si invalide', () => {
    expect(originOf('https://www.nearesto.com/fr?x=1')).toBe('https://www.nearesto.com');
    expect(originOf('pas une url')).toBeNull();
  });

  it('mediaType : retire les paramètres et la casse', () => {
    expect(mediaType('Application/JSON; charset=utf-8')).toBe('application/json');
    expect(mediaType(null)).toBeNull();
    expect(mediaType('')).toBeNull();
  });

  it('hasExpectedContentType : exige le type attendu', () => {
    expect(hasExpectedContentType('application/json; charset=utf-8')).toBe(true);
    expect(hasExpectedContentType('text/plain')).toBe(false);
    expect(hasExpectedContentType('multipart/form-data; boundary=x')).toBe(false);
    expect(hasExpectedContentType(null)).toBe(false);
    expect(hasExpectedContentType('application/csp-report', ['application/csp-report'])).toBe(true);
  });
});

describe('corsHeadersFor : aucune ouverture générique', () => {
  it('autorise uniquement l’origine du site, jamais un joker', () => {
    const headers = corsHeadersFor('https://www.nearesto.com', SITE);

    expect(headers['Access-Control-Allow-Origin']).toBe('https://www.nearesto.com');
    expect(headers['Access-Control-Allow-Origin']).not.toBe('*');
    expect(headers.Vary).toBe('Origin');
    expect(headers).not.toHaveProperty('Access-Control-Allow-Credentials');
  });

  it.each([
    null,
    'https://evil.example',
    'null',
    '*',
    'https://www.nearesto.com.evil.example',
    'http://www.nearesto.com',
  ])('n’envoie aucun en-tête CORS pour l’origine %s', (origin) => {
    expect(corsHeadersFor(origin, SITE)).toEqual({});
  });

  it('refuse tout si l’URL du site est invalide', () => {
    expect(corsHeadersFor('https://www.nearesto.com', 'pas une url')).toEqual({});
  });

  it('permet de restreindre méthodes et en-têtes', () => {
    const headers = corsHeadersFor('https://www.nearesto.com', SITE, {
      methods: ['GET'],
      headers: ['X-Essai'],
    });

    expect(headers['Access-Control-Allow-Methods']).toBe('GET');
    expect(headers['Access-Control-Allow-Headers']).toBe('X-Essai');
  });
});
