import { describe, expect, it } from 'vitest';
import { assetsOf, isRendered } from '../../../../scripts/pwa/lib/pages.mjs';
import { offlineLocaleFor } from '../services/cache-rules';

describe('construction du service worker : lecture des pages pré-rendues', () => {
  it('une langue désactivée au moment de la construction (renvoi) n’a pas de page hors connexion à garder', () => {
    expect(isRendered({ headers: {} })).toBe(true);
    expect(isRendered({ status: 200 })).toBe(true);
    expect(isRendered({ status: 307, headers: { location: '/fr' } })).toBe(false);
    expect(isRendered({ status: 404 })).toBe(false);
  });

  it('ses adresses utilisent alors la page française, comme en ligne', () => {
    const kept = ['fr', 'en'];
    expect(offlineLocaleFor('en', kept)).toBe('en');
    expect(offlineLocaleFor('ar', kept)).toBe('fr');
  });

  it('fichiers gardés : ceux que la page cite, une seule fois, sans les scripts des très vieux navigateurs', () => {
    const html =
      '<link rel="stylesheet" href="/_next/static/a.css"><script src="/_next/static/chunks/b.js"></script>' +
      '<script src="/_next/static/chunks/b.js"></script><script src="/_next/static/chunks/old.js" noModule=""></script>' +
      '<a href="/fr/search">x</a>';
    expect(assetsOf(html)).toEqual(['/_next/static/a.css', '/_next/static/chunks/b.js']);
  });
});
