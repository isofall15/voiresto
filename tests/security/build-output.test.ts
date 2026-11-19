import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectBrandFiles, findBrandLeaks, root } from './helpers';

// Ce test vérifie la sortie du build : il s'exécute APRÈS « npm run build »
// (script « test:build-output », étape finale de « npm run check » et de l'intégration continue).
// Il est exclu de « npm test », qui s'exécute avant le build.
describe('sortie du build (.next)', () => {
  const buildDir = join(root, '.next');

  it('existe : exécuter « npm run build » avant ce test', () => {
    expect(existsSync(join(buildDir, 'BUILD_ID'))).toBe(true);
  });

  it("ne contient ni l'image de la charte ni les fichiers sources du logo", () => {
    const brandFiles = collectBrandFiles();
    expect(brandFiles.length).toBeGreaterThan(1);

    expect(findBrandLeaks(buildDir, brandFiles)).toEqual([]);
  });
});
