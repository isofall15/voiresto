import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { defineConfig } from 'vitest/config';

// Tests unitaires et de composants (Vitest + Testing Library).
// Les tests de parcours (Playwright) vivent dans tests/e2e et ne passent pas par Vitest.
export default defineConfig({
  plugins: [
    {
      // Comme Next.js, fournit aux images importées (logo, etc.) leur adresse et leurs dimensions réelles.
      name: 'static-images',
      enforce: 'pre',
      async load(id) {
        const file = id.split('?')[0] ?? id;
        if (!/\.(webp|png|jpe?g|avif)$/i.test(file)) return null;
        const { width, height } = await sharp(file).metadata();
        const image = { src: `/_next/static/media/${basename(file)}`, width, height };
        return `export default ${JSON.stringify(image)};`;
      },
    },
  ],
  resolve: {
    // Même alias d'import que tsconfig.json : « @/ » désigne src/.
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    // Environnement Node par défaut ; un test de composant ajoute en tête de fichier
    // le commentaire « @vitest-environment jsdom ».
    environment: 'node',
    include: [
      'src/**/*.{test,spec}.{ts,tsx}',
      'scripts/**/*.test.ts',
      'tests/security/**/*.test.ts',
    ],
  },
});
