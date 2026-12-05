// @vitest-environment node
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../playwright.config';

// La recherche « autour de moi » n'a pas de rayon : TOUT restaurant visible de la base y figure, et son parcours compte les siens.
// Défaut constaté le 04/12/2026 (intégration continue) puis reproduit en local : le parcours du référencement, joué en même temps,
// publiait deux restaurants dont le nom contenait aussi le repère cherché ; le parcours de recherche en recevait 13 ou 14 au lieu
// de 12, et un nom étranger apparaissait en tête du classement alphabétique.

type Project = NonNullable<typeof config.projects>[number];

const projects: Project[] = config.projects ?? [];
const patterns = (value: Project['testMatch']): RegExp[] =>
  value === undefined ? [] : ([value].flat() as RegExp[]);

/** Groupes de parcours qui jouent ce fichier (« testMatch » puis « testIgnore », comme Playwright). */
function projectsRunning(file: string): Project[] {
  const absolute = path.resolve(__dirname, '../e2e', file);
  return projects.filter((project) => {
    const match = patterns(project.testMatch);
    const matched = match.length === 0 || match.some((pattern) => pattern.test(absolute));
    return matched && !patterns(project.testIgnore).some((pattern) => pattern.test(absolute));
  });
}

const namesOf = (list: Project[]) => list.map((project) => project.name as string);

describe('isolement du parcours de recherche', () => {
  const searchProjects = namesOf(projectsRunning('search.spec.ts'));
  const seoProjects = projectsRunning('seo.spec.ts');

  it('la recherche est jouée sur téléphone et sur ordinateur', () => {
    expect(searchProjects).toEqual(['search-mobile', 'search-desktop']);
    expect(projectsRunning('search.spec.ts').map((project) => project.use?.isMobile ?? false)).toEqual([true, false]);
  });

  // Prompt 27 : d'autres parcours (boutons, pages publiques, langues) publient aussi des restaurants visibles.
  it('la recherche est jouée seule : un appareil après l’autre, avant les parcours des deux appareils', () => {
    const dependsOn = (name: string) => projects.find((project) => project.name === name)?.dependencies ?? [];
    expect(dependsOn('search-mobile')).toEqual([]);
    expect(dependsOn('search-desktop')).toEqual(['search-mobile']);
    expect(dependsOn('mobile')).toContain('search-desktop');
    expect(dependsOn('desktop')).toContain('search-desktop');
  });

  it('le référencement reste joué sur les deux appareils', () => {
    expect(seoProjects.map((project) => project.use?.isMobile ?? false).sort()).toEqual([false, true]);
  });

  it('le référencement, qui publie des restaurants visibles, attend la fin de la recherche', () => {
    for (const project of seoProjects) {
      expect(project.dependencies ?? [], project.name).toEqual(expect.arrayContaining(searchProjects));
    }
  });

  it('les parcours qui changent un réglage de tout le site attendent aussi le référencement', () => {
    const exclusive = projects.find((project) => project.name === 'exclusive');
    expect(exclusive?.dependencies ?? []).toEqual(expect.arrayContaining(namesOf(seoProjects)));
  });
});

// Application installable (prompt 25). Le service worker sert des pages gardées sur l'appareil : il ne doit exister que dans
// les parcours qui l'éprouvent, et ceux-ci (restaurant publié, public/sw.js réécrit le temps d'un essai) tournent en dernier.
describe('isolement des parcours de l’application installable', () => {
  const pwaProjects = projectsRunning('pwa.spec.ts');

  it('service workers bloqués pour tous les parcours', () => {
    expect(config.use?.serviceWorkers).toBe('block');
    expect(projects.filter((project) => project.use?.serviceWorkers !== undefined)).toEqual([]);
  });

  it('les parcours de l’application installable sont joués une fois, après les réglages communs', () => {
    expect(namesOf(pwaProjects)).toEqual(['pwa']);
    expect(pwaProjects[0]?.dependencies ?? []).toContain('exclusive');
  });
});
