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
    // Délais élargis : plusieurs tests lancent des processus (git, node, ESLint) et la suite s'exécute en
    // parallèle sur des postes qui font aussi tourner Docker. Les 5 s par défaut donnaient des échecs
    // intermittents sans rapport avec le code testé. Aucune assertion n'est modifiée.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Environnement Node par défaut ; un test de composant ajoute en tête de fichier
    // le commentaire « @vitest-environment jsdom ».
    environment: 'node',
    include: [
      'src/**/*.{test,spec}.{ts,tsx}',
      'scripts/**/*.test.ts',
      'tests/security/**/*.test.ts',
      // Contrôles de performance sans navigateur (prompt 26) ; les mesures (*.spec.ts) sont des parcours Playwright.
      'tests/performance/**/*.test.ts',
      // Nécessitent la pile Supabase locale : lancés par « npm run test:supabase », exclus de « npm test ».
      'tests/supabase/**/*.test.ts',
      // Cycle sauvegarde → restauration (phase 31) : pile Supabase locale, Docker et « age » ; lancé par « npm run test:backup ».
      'tests/backup/**/*.test.ts',
    ],
  },
});
