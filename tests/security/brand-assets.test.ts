import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { brandImagePath, brandSourceDir, collectBrandFiles, findBrandLeaks, root } from './helpers';

describe('ressources de marque (charte et sources du logo)', () => {
  it('sont présentes dans docs/brand/', () => {
    expect(existsSync(brandImagePath), 'docs/brand/charte-graphique.jpg').toBe(true);
    expect(existsSync(brandSourceDir), 'docs/brand/source/').toBe(true);
    expect(readdirSync(brandSourceDir).length).toBeGreaterThan(0);
  });

  it('ne sont jamais copiées dans public/ (ni par nom, ni par contenu)', () => {
    const brandFiles = collectBrandFiles();
    expect(brandFiles.length).toBeGreaterThan(1);

    expect(findBrandLeaks(join(root, 'public'), brandFiles)).toEqual([]);
  });

  it('sont explicitement exclues des fichiers embarqués dans les fonctions déployées', () => {
    const config = readFileSync(join(root, 'next.config.ts'), 'utf8');

    expect(config).toContain('outputFileTracingExcludes');
    expect(config).toContain("'docs/**'");
  });

  it('sont exclues des envois par la ligne de commande de Vercel (.vercelignore)', () => {
    const ignore = readFileSync(join(root, '.vercelignore'), 'utf8');

    expect(ignore).toMatch(/^docs\/$/m);
  });
});
