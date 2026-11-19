import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import jsxA11y from 'eslint-plugin-jsx-a11y';

// Configuration ESLint de Nearesto : règles de Next.js, TypeScript et accessibilité (jsx-a11y).
const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Accessibilité : règles recommandées de jsx-a11y. Le plugin est déjà enregistré par
      // eslint-config-next ; on n'ajoute que les règles, car ESLint refuse qu'un même plugin
      // soit défini deux fois (« Cannot redefine plugin »).
      ...jsxA11y.flatConfigs.recommended.rules,
      // CLAUDE.md, section 4 : aucun « any » non justifié.
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'blob-report/**',
    'next-env.d.ts',
  ]),
]);

export default eslintConfig;
