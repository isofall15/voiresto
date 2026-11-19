import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

// Vérifie les règles ESLint d'internationalisation et de droite à gauche (eslint.config.mjs) :
// aucun texte d'interface en dur et uniquement des classes Tailwind logiques.
let eslint: ESLint;

beforeAll(async () => {
  eslint = new ESLint({ cwd: process.cwd() });
  // Premier appel : chargement de la configuration ESLint et de ses extensions (quelques secondes).
  await eslint.lintText('export {};', { filePath: 'src/i18n/echauffement.ts' });
}, 120_000);

/** Retourne les identifiants des règles i18n et RTL déclenchées par un extrait de code. */
async function violations(code: string, filePath = 'src/components/layout/Exemple.tsx') {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? [])
    .map((message) => message.ruleId)
    .filter((id) => id === 'react/jsx-no-literals' || id === 'no-restricted-syntax');
}

const jsx = (body: string) => `export function Exemple() { return ${body}; }`;

describe('règle : aucun texte d’interface en dur dans le JSX', () => {
  it('refuse un texte littéral dans un élément', async () => {
    expect(await violations(jsx('<p>Bonjour</p>'))).toEqual(['react/jsx-no-literals']);
  });

  it('refuse une chaîne littérale placée dans une expression', async () => {
    expect(await violations(jsx("<p>{'Bonjour'}</p>"))).toEqual(['react/jsx-no-literals']);
  });

  it('refuse un texte d’interface dans aria-label, alt, title ou placeholder', async () => {
    for (const attribute of ['aria-label', 'alt', 'title', 'placeholder']) {
      expect(await violations(jsx(`<input ${attribute}="Texte" />`)), attribute).toEqual([
        'no-restricted-syntax',
      ]);
    }
    expect(await violations(jsx("<input aria-label={'Texte'} />"))).toEqual([
      'no-restricted-syntax',
    ]);
  });

  it('accepte les textes qui viennent des traductions et les attributs techniques', async () => {
    expect(await violations(jsx('<p className="text-lg">{t("title")}</p>'))).toEqual([]);
    expect(await violations(jsx('<input aria-label={label} type="text" />'))).toEqual([]);
  });

  it('autorise les textes littéraux dans les fichiers de tests', async () => {
    const code = jsx('<p>Bonjour</p>');
    expect(await violations(code, 'src/features/home/__tests__/Exemple.test.tsx')).toEqual([]);
    expect(await violations(code, 'tests/e2e/exemple.test.tsx')).toEqual([]);
  });
});

describe('règle : classes Tailwind logiques uniquement (droite à gauche)', () => {
  it('refuse les classes physiques, avec variante, signe négatif ou dans un gabarit', async () => {
    const forbidden = [
      'ml-4',
      'mr-2',
      'pl-3',
      'pr-1',
      'left-0',
      'right-4',
      'text-left',
      'text-right',
      'md:pl-2',
      'hover:mr-1',
      '-ml-2',
      '!pr-4',
      'border-l',
      'border-r-2',
      'rounded-l-lg',
      'rounded-tr',
      'float-left',
      'flex ml-4 items-center',
    ];
    for (const classes of forbidden) {
      expect(await violations(jsx(`<div className="${classes}" />`)), classes).toEqual([
        'no-restricted-syntax',
      ]);
    }
    expect(await violations(jsx('<div className={`px-2 ${x} ml-1`} />'))).toEqual([
      'no-restricted-syntax',
    ]);
  });

  it('accepte les propriétés logiques', async () => {
    const allowed = [
      'ms-4 me-2 ps-3 pe-1',
      'start-0 end-0',
      'text-start text-end',
      'border-s border-e rounded-s-lg rounded-ee',
      'px-4 py-2 mx-auto',
      'md:ps-2 hover:me-1 -ms-2',
    ];
    for (const classes of allowed) {
      expect(await violations(jsx(`<div className="${classes}" />`)), classes).toEqual([]);
    }
  });

  it('ne signale pas les mots qui ressemblent à une classe mais n’en sont pas une', async () => {
    expect(await violations("export const side = 'left'; export const note = 'html-ml';")).toEqual(
      [],
    );
  });
});
