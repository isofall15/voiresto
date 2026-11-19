import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Vérifie qu'un morceau d'interface ne présente aucune violation d'accessibilité détectable par axe.
 * Deux règles sont écartées car jsdom n'a pas de mise en page : le contraste des couleurs (vérifié par
 * les tests de contraste des jetons et par axe dans les parcours Playwright) et la présence de
 * repères (« region »), qui n'a de sens que pour une page entière.
 */
export async function expectNoA11yViolations(container: Element) {
  const results = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  const summary = results.violations.map(
    (violation) =>
      `${violation.id} : ${violation.help} (${violation.nodes.map((node) => node.target.join(' ')).join(' ; ')})`,
  );
  expect(summary).toEqual([]);
}
