import { join } from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';
import { root } from './helpers';

// Frontière client / serveur : l'import du client Supabase administrateur (clé service_role) et des variables
// secrètes (env/server) est interdit depuis components/ et depuis tout fichier « use client ».
// Ces tests lancent ESLint sur de petits extraits avec la VRAIE configuration du projet (eslint.config.mjs).
let eslint: ESLint;

// Le premier appel charge toute la configuration d'ESLint (Next.js, TypeScript, plugins) : plusieurs
// secondes, davantage sur un poste chargé. On le fait une fois, avec un délai élargi.
beforeAll(async () => {
  eslint = new ESLint({ cwd: root });
  await eslint.lintText('export const amorce = 1;\n', {
    filePath: join(root, 'src/lib/amorce.ts'),
  });
}, 180_000);

/** Règles déclenchées par un extrait de code, comme s'il se trouvait dans le fichier indiqué. */
async function rulesFor(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(root, file) });
  return (result?.messages ?? [])
    .filter((message) => message.severity === 2)
    .map((message) => message.ruleId ?? 'erreur-syntaxe');
}

const component = 'src/components/ui/Exemple.tsx';
const feature = 'src/features/exemple/components/Exemple.tsx';

describe('ESLint : imports interdits depuis components/ (no-restricted-imports)', () => {
  it.each([
    ["import { createAdminClient } from '@/lib/supabase/admin';", 'alias @/'],
    ["import { createAdminClient } from '../../lib/supabase/admin';", 'chemin relatif'],
    ["import { createAdminClient } from '@/lib/supabase/admin.ts';", 'avec extension'],
    ["import { serverEnv } from '@/lib/env/server';", 'env/server, alias @/'],
    ["import { serverEnv } from '../../lib/env/server';", 'env/server, chemin relatif'],
  ])('refuse %s (%s)', async (statement) => {
    const rules = await rulesFor(component, `${statement}\nexport const x = 1;\n`);

    expect(rules).toContain('no-restricted-imports');
  });

  it('autorise les modules sans danger depuis components/', async () => {
    const rules = await rulesFor(
      component,
      "import { clientEnv } from '@/lib/env/client';\nimport { cn } from '@/lib/utils/cn';\nexport const x = [clientEnv, cn];\n",
    );

    expect(rules).not.toContain('no-restricted-imports');
    expect(rules).not.toContain('nearesto/no-server-imports-in-client');
  });
});

describe('ESLint : imports interdits depuis un fichier « use client »', () => {
  const rule = 'nearesto/no-server-imports-in-client';

  it.each([
    ["import { createAdminClient } from '@/lib/supabase/admin';"],
    ["import { serverEnv } from '@/lib/env/server';"],
    ["export { createAdminClient } from '@/lib/supabase/admin';"],
    ["export * from '@/lib/env/server';"],
    ["const charger = () => import('@/lib/supabase/admin');"],
  ])('refuse « %s »', async (statement) => {
    const rules = await rulesFor(feature, `'use client';\n${statement}\nexport const x = 1;\n`);

    expect(rules).toContain(rule);
  });

  it('refuse aussi hors de components/ (dans une fonctionnalité, une page ou lib)', async () => {
    for (const file of [
      feature,
      'src/app/[locale]/(public)/Exemple.tsx',
      'src/lib/utils/exemple.ts',
    ]) {
      const rules = await rulesFor(
        file,
        "'use client';\nimport { serverEnv } from '../env/server';\nexport const x = serverEnv;\n",
      );
      expect(rules, file).toContain(rule);
    }
  });

  it('reconnaît la directive avec des guillemets doubles', async () => {
    const rules = await rulesFor(
      feature,
      '"use client";\nimport { createAdminClient } from "@/lib/supabase/admin";\nexport const x = createAdminClient;\n',
    );

    expect(rules).toContain(rule);
  });

  it('autorise un composant serveur (sans la directive) à importer le client administrateur', async () => {
    const rules = await rulesFor(
      feature,
      "import { createAdminClient } from '@/lib/supabase/admin';\nexport const x = createAdminClient;\n",
    );

    expect(rules).not.toContain(rule);
    expect(rules).not.toContain('no-restricted-imports');
  });

  it('autorise un fichier « use client » à importer les modules sans danger', async () => {
    const rules = await rulesFor(
      feature,
      "'use client';\nimport { createClient } from '@/lib/supabase/client';\nimport { clientEnv } from '@/lib/env/client';\nexport const x = [createClient, clientEnv];\n",
    );

    expect(rules).not.toContain(rule);
  });

  it('ne confond pas un nom proche avec un module interdit', async () => {
    const rules = await rulesFor(
      feature,
      "'use client';\nimport { x } from '@/lib/supabase/administration';\nimport { y } from '@/lib/env/servers';\nexport const z = [x, y];\n",
    );

    expect(rules).not.toContain(rule);
  });
});

// Journalisation : jamais de console.* dans le code applicatif (src/), seul le logger expurge les données personnelles
// et les secrets. Le logger lui-même est la seule exception, déclarée par un commentaire ciblé.
describe('ESLint : aucun console dans le code applicatif (no-console)', () => {
  it.each(['log', 'info', 'warn', 'error', 'debug', 'trace', 'table'])(
    'refuse console.%s dans une fonctionnalité',
    async (method) => {
      const rules = await rulesFor(feature, `export const x = () => console.${method}('essai');\n`);

      expect(rules).toContain('no-console');
    },
  );

  it.each([
    'src/lib/security/exemple.ts',
    'src/app/api/exemple/route.ts',
    'src/proxy.ts',
    'src/instrumentation.ts',
  ])('refuse console.log dans %s', async (file) => {
    const rules = await rulesFor(file, "export const x = () => console.log('essai');\n");

    expect(rules).toContain('no-console');
  });

  it('autorise console dans un test (les essais écrivent librement)', async () => {
    const rules = await rulesFor(
      'src/features/exemple/__tests__/exemple.test.ts',
      "export const x = () => console.log('essai');\n",
    );

    expect(rules).not.toContain('no-console');
  });

  it('le logger est la seule exception : sa sortie console est explicitement autorisée, une ligne à la fois', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(join(root, 'src/lib/security/logger.ts'), 'utf8');

    expect(source.match(/eslint-disable-next-line no-console/g)).toHaveLength(2);
    expect(source).not.toMatch(/eslint-disable(?!-next-line)/);
    expect(await rulesFor('src/lib/security/logger.ts', source)).not.toContain('no-console');
  });

  it('aucun autre fichier de src/ ne désactive la règle', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (
          /\.(ts|tsx)$/.test(name) &&
          !/logger\.ts$/.test(name) &&
          !/\.test\.tsx?$/.test(name)
        ) {
          if (/eslint-disable[^\n]*no-console/.test(readFileSync(path, 'utf8')))
            offenders.push(path);
        }
      }
    };
    walk(join(root, 'src'));

    expect(offenders).toEqual([]);
  });
});
