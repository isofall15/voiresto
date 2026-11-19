import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import jsxA11y from 'eslint-plugin-jsx-a11y';

// Classes Tailwind « physiques » interdites : en arabe (droite à gauche), seules les propriétés
// logiques s'adaptent au sens d'écriture (ms-, me-, ps-, pe-, start-, end-, text-start, text-end).
// Sont détectées : ml-, mr-, pl-, pr-, left-, right-, scroll-ml/mr/pl/pr-, text-left/right,
// float-left/right, clear-left/right, border-l/r, rounded-l/r et rounded-tl/tr/bl/br, avec ou
// sans variante (md:, hover:, !) ni signe négatif.
const physicalClasses = String.raw`(^|[\s:!])-?(m[lr]|p[lr]|scroll-m[lr]|scroll-p[lr]|left|right)-|(^|[\s:!])(text-(left|right)|float-(left|right)|clear-(left|right)|border-[lr]|rounded-(l|r|tl|tr|bl|br))(-|\s|$)`;

// Attributs JSX qui portent du texte lu par l'utilisateur ou par un lecteur d'écran.
const uiTextAttributes =
  '/^(aria-label|aria-description|aria-placeholder|aria-roledescription|aria-valuetext|alt|title|placeholder)$/';

const hardcodedTextMessage =
  "Texte d'interface en dur : toute chaîne affichée passe par les fichiers de traduction (src/messages).";
const physicalClassMessage =
  'Classe Tailwind physique interdite (droite à gauche) : utiliser les propriétés logiques ms-, me-, ps-, pe-, start-, end-, text-start, text-end, border-s/e, rounded-s/e.';

// Configuration ESLint de Nearesto : règles de Next.js, TypeScript, accessibilité (jsx-a11y),
// internationalisation et droite à gauche.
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
  {
    // Aucun texte d'interface en dur dans les composants (CLAUDE.md, section 1) et classes
    // logiques uniquement (RTL). Les fichiers de tests sont exclus plus bas.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      // Interdit les textes littéraux dans le JSX : <p>Bonjour</p> ou <p>{'Bonjour'}</p>.
      'react/jsx-no-literals': [
        'error',
        { noStrings: true, allowedStrings: [' '], ignoreProps: true },
      ],
      'no-restricted-syntax': [
        'error',
        // Textes d'interface placés dans des attributs (aria-label, alt, title, placeholder).
        {
          selector: `JSXAttribute[name.name=${uiTextAttributes}] > Literal`,
          message: hardcodedTextMessage,
        },
        {
          selector: `JSXAttribute[name.name=${uiTextAttributes}] > JSXExpressionContainer > Literal`,
          message: hardcodedTextMessage,
        },
        {
          selector: `JSXAttribute[name.name=${uiTextAttributes}] > JSXExpressionContainer > TemplateLiteral`,
          message: hardcodedTextMessage,
        },
        // Classes physiques dans toute chaîne (className, clsx, cva, gabarits de texte).
        { selector: `Literal[value=/${physicalClasses}/]`, message: physicalClassMessage },
        {
          selector: `TemplateElement[value.raw=/${physicalClasses}/]`,
          message: physicalClassMessage,
        },
      ],
    },
  },
  {
    // Les tests écrivent librement des textes et des classes d'essai.
    files: ['**/*.test.{ts,tsx}', '**/__tests__/**', 'tests/**'],
    rules: {
      'react/jsx-no-literals': 'off',
      'no-restricted-syntax': 'off',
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
