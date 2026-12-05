import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assetsOf, isRendered, prerenderedBase } from '../../../../scripts/pwa/lib/pages.mjs';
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

// Premier déploiement de la phase 25 (04/12/2026) : « Page hors connexion non pré-rendue » chez Vercel, alors que la
// construction réussissait sur le poste et sur GitHub. L'hébergeur construit avec un adaptateur de Next, qui range les
// pages préparées ailleurs.
describe('construction du service worker : où « next build » range les pages', () => {
  let root: string;

  /** Écrit un faux « .next/server » contenant la page demandée et renvoie son chemin. */
  function serverWith(name: string, ...segments: string[]): string {
    const server = join(root, name);
    mkdirSync(join(server, ...segments.slice(0, -1)), { recursive: true });
    writeFileSync(`${join(server, ...segments)}.html`, '<html></html>');
    return server;
  }

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'voiresto-pages-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('construction ordinaire (poste, GitHub) : sous « app »', () => {
    const server = serverWith('ordinaire', 'app', 'fr', 'offline');
    expect(prerenderedBase(server, '/fr/offline')).toBe(join(server, 'app', 'fr', 'offline'));
  });

  it('construction chez l’hébergeur (adaptateur) : sous « route-cache », quelle que soit l’empreinte', () => {
    const server = serverWith('hebergeur', 'route-cache', 'APP_PAGE', '0a1b2c', '$', 'fr', 'offline');
    // Une autre route a son propre dossier : il ne doit pas être pris pour celui de la page.
    serverWith('hebergeur', 'route-cache', 'APP_PAGE', '000000', '$', 'fr', 'search');
    expect(prerenderedBase(server, '/fr/offline')).toBe(
      join(server, 'route-cache', 'APP_PAGE', '0a1b2c', '$', 'fr', 'offline'),
    );
  });

  it('page absente : rien (la construction du service worker s’arrête alors avec un message)', () => {
    const server = serverWith('absente', 'route-cache', 'APP_PAGE', '0a1b2c', '$', 'en', 'offline');
    expect(prerenderedBase(server, '/fr/offline')).toBeNull();
    expect(prerenderedBase(join(root, 'rien'), '/fr/offline')).toBeNull();
  });
});
