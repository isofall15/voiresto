import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests unitaires et de composants (Vitest + Testing Library).
// Les tests de parcours (Playwright) vivent dans tests/e2e et ne passent pas par Vitest.
export default defineConfig({
  resolve: {
    // Même alias d'import que tsconfig.json : « @/ » désigne src/.
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    // Environnement Node par défaut ; un test de composant ajoute en tête de fichier
    // le commentaire « @vitest-environment jsdom ».
    environment: 'node',
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'tests/security/**/*.test.ts'],
  },
});
