// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import playwright from '../../playwright.config';

// Réglages de Lighthouse CI (prompt 26) : des seuils sur les pages clés, joués par l'intégration continue, et RIEN d'envoyé
// à l'extérieur (Lighthouse CI sait publier ses rapports sur un stockage public, et Lighthouse signaler ses erreurs).

type Assertion = [string, { minScore?: number; maxNumericValue?: number }];
type Rc = {
  ci: {
    upload?: unknown;
    server?: unknown;
    collect: { numberOfRuns: number; settings: { enableErrorReporting?: boolean; port: number; throttling?: object } };
    assert: { assertMatrix: { matchingUrlPattern: string; assertions: Record<string, Assertion> }[] };
  };
};

const require = createRequire(import.meta.url);
const path = resolve(__dirname, 'lighthouserc.js');

/** Réglages, relus à chaque appel. */
function load(): Rc {
  delete require.cache[path];
  return require(path) as Rc;
}

/** Assertions appliquées à une adresse. */
function assertionsFor(url: string): string[] {
  return load()
    .ci.assert.assertMatrix.filter((entry) => new RegExp(entry.matchingUrlPattern).test(url))
    .flatMap((entry) => Object.keys(entry.assertions));
}

describe('Lighthouse CI', () => {
  it('n’envoie rien à l’extérieur : ni rapports publiés, ni rapports d’erreur', () => {
    const { ci } = load();

    expect(ci.upload).toBeUndefined();
    expect(ci.server).toBeUndefined();
    expect(ci.collect.settings.enableErrorReporting).toBe(false);
    const spec = readFileSync(resolve(__dirname, 'lighthouse.spec.ts'), 'utf8');
    expect(spec).not.toMatch(/['"](upload|autorun)['"]/);
  });

  it('fait échouer la suite au-dessous des seuils, sur trois passages', () => {
    const { ci } = load();
    const assertions = ci.assert.assertMatrix.flatMap((entry) => Object.entries(entry.assertions));

    expect(ci.collect.numberOfRuns).toBe(3);
    expect(assertions.map(([name]) => name).sort()).toEqual([
      'categories:accessibility',
      'categories:best-practices',
      'categories:performance',
      'categories:seo',
      'cumulative-layout-shift',
      'largest-contentful-paint',
      'total-blocking-time',
    ]);
    for (const [name, [level]] of assertions) expect(level, name).toBe('error');
  });

  it('ne dispense de la note de référencement que la connexion et l’inscription, absentes des moteurs', () => {
    const base = 'http://localhost:3100';

    for (const page of ['/fr', '/fr/search', '/fr/restaurants/chez-awa']) {
      expect(assertionsFor(`${base}${page}`), page).toContain('categories:seo');
    }
    for (const page of ['/fr/login', '/fr/signup']) {
      expect(assertionsFor(`${base}${page}`), page).not.toContain('categories:seo');
      expect(assertionsFor(`${base}${page}`), page).toContain('categories:performance');
    }
  });

  it('rejoint le navigateur de test par un port de la machine, sans en lancer un autre', () => {
    const { settings } = load().ci.collect;

    expect(settings.port).toBe(9333);
    const spec = readFileSync(resolve(__dirname, 'lighthouse.spec.ts'), 'utf8');
    expect(spec).toContain('--remote-debugging-port=');
  });

  it('fait partie de la suite de parcours, après les budgets', () => {
    const project = playwright.projects?.find((entry) => entry.name === 'lighthouse');

    expect(String(project?.testMatch)).toContain('lighthouse');
    expect(project?.dependencies).toEqual(['perf']);
  });
});
