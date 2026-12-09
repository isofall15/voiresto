import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error Script d'outillage en JavaScript, sans déclarations de types.
import { privatePages, serverActions } from '../../scripts/check-guards.mjs';
import { PERMISSION_CODES } from '../../src/lib/security/permissions';
import { root } from './helpers';

// Inventaire des protections (prompt 28) : une page privée sans garde, une action sans enveloppe ou une action publique
// non décidée fait échouer ce test. Les routes HTTP sont couvertes par server-validation.test.ts.

type Page = { file: string; guard: string | null; permissions: string[] };
type Action = { file: string; name: string; access: { kind: string; permission?: string } | null };

const pages = privatePages(root) as Page[];
const actions = serverActions(root) as Action[];

/** Actions accessibles sans compte : uniquement les étapes qui servent à s'en créer un ou à y entrer. */
const PUBLIC_ACTIONS = [
  'requestPasswordResetAction',
  'resendCodeAction',
  'resetPasswordAction',
  'signInAction',
  'signOutAction',
  'signUpAction',
  'verifyEmailAction',
  'verifyResetCodeAction',
];

/** Les deux actions qui servent à OBTENIR le second facteur (elles vérifient elles-mêmes le compte d'administration). */
const SECOND_FACTOR_ACTIONS = ['startEnrolmentAction', 'verifySecondFactorAction'];

describe('pages privées', () => {
  it('les deux espaces privés sont bien inventoriés', () => {
    expect(pages.filter((page) => page.file.includes('/(dashboard)/')).length).toBeGreaterThanOrEqual(13);
    expect(pages.filter((page) => page.file.includes('/(admin)/')).length).toBeGreaterThanOrEqual(25);
  });

  it('chaque page et chaque gabarit privé appelle une garde', () => {
    expect(pages.filter((page) => !page.guard).map((page) => page.file)).toEqual([]);
  });

  it('chaque page d’administration exige le compte à deux facteurs, et sa permission précise', () => {
    const consolePages = pages.filter((page) => page.file.includes('/admin/(console)/'));
    expect(consolePages.filter((page) => page.guard !== 'requireAdminOrRedirect').map((page) => page.file)).toEqual([]);
    // Seuls le gabarit et l'accueil de l'administration n'ont pas de permission propre.
    expect(consolePages.filter((page) => page.permissions.length === 0).map((page) => page.file)).toEqual([
      'src/app/[locale]/(admin)/admin/(console)/layout.tsx',
      'src/app/[locale]/(admin)/admin/(console)/page.tsx',
    ]);
    const unknown = consolePages.flatMap((page) =>
      page.permissions.filter((code) => !(PERMISSION_CODES as readonly string[]).includes(code)),
    );
    expect(unknown).toEqual([]);
  });
});

describe('actions serveur', () => {
  it('chaque action déclare son droit d’accès', () => {
    expect(actions.length).toBeGreaterThanOrEqual(70);
    expect(actions.filter((action) => !action.access).map((action) => action.name)).toEqual([]);
  });

  it('les actions sans compte sont une liste fermée', () => {
    const open = actions.filter((action) => action.access?.kind === 'public').map((action) => action.name);
    expect(open.sort()).toEqual([...PUBLIC_ACTIONS].sort());
  });

  it('chaque action d’administration exige une permission, hors obtention du second facteur', () => {
    const admin = actions.filter((action) => action.file.startsWith('src/features/admin/'));
    expect(admin.length).toBeGreaterThanOrEqual(30);
    const without = admin.filter((action) => action.access?.kind !== 'permission').map((action) => action.name);
    expect(without.sort()).toEqual([...SECOND_FACTOR_ACTIONS].sort());
  });
});

// Le test ci-dessus ne vaut que si l'analyse sait dire « aucune garde » : essai sur un petit projet fabriqué.
describe('l’analyse reconnaît une page sans garde', () => {
  let fixture: string;
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(fixture, path)), { recursive: true });
    writeFileSync(join(fixture, path), content);
  };

  beforeAll(() => {
    fixture = mkdtempSync(join(tmpdir(), 'gardes-'));
    write('src/lib/security/page-guard.ts', 'export async function requireUserOrRedirect() {}\n');
    write(
      'src/features/a/Screen.tsx',
      "import { requireUserOrRedirect } from '@/lib/security/page-guard';\nexport async function Screen() { await requireUserOrRedirect(); return null; }\n",
    );
    // Composant du navigateur : il ne protège rien, même s'il nomme une garde.
    write(
      'src/features/a/Client.tsx',
      "'use client';\nimport { requireUserOrRedirect } from '@/lib/security/page-guard';\nexport function Client() { requireUserOrRedirect(); return null; }\n",
    );
    const page = (body: string, imports = '') => `${imports}export default async function Page() { ${body} }\n`;
    write(
      'src/app/[locale]/(dashboard)/protege/page.tsx',
      page('return <Screen />;', "import { Screen } from '@/features/a/Screen';\n"),
    );
    write('src/app/[locale]/(dashboard)/ouverte/page.tsx', page('return null;'));
    write(
      'src/app/[locale]/(dashboard)/navigateur/page.tsx',
      page('return <Client />;', "import { Client } from '@/features/a/Client';\n"),
    );
    // Une fonction qui porte le nom d'une garde sans venir de src/lib/security ne compte pas.
    write(
      'src/app/[locale]/(admin)/imitation/page.tsx',
      page('await requireUser(); return null;', "import { requireUser } from '@/features/a/Screen';\n"),
    );
  });

  afterAll(() => rmSync(fixture, { recursive: true, force: true }));

  it('distingue la page protégée des pages ouvertes', () => {
    const found = (privatePages(fixture) as Page[]).map((entry) => [entry.file.split('/').at(-2), entry.guard]);
    expect(found).toEqual([
      ['imitation', null],
      ['navigateur', null],
      ['ouverte', null],
      ['protege', 'requireUserOrRedirect'],
    ]);
  });
});
