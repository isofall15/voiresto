import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findSecretsIn, scanDirectory, SECRET_VARIABLE_NAMES } from './secret-scanner';

// Ce test vérifie le SCANNER lui-même : il plante des secrets factices et exige qu'ils soient détectés.
// Sans lui, un scanner devenu aveugle laisserait passer une fuite dans tests/security/client-bundle.test.ts.

/** Faux JWT (non signé) portant un rôle. */
function fakeJwt(role: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role, iss: 'essai' })}.signature-essai-0000`;
}

describe('findSecretsIn : ce qui doit être détecté', () => {
  it('détecte le mot service_role, quelle que soit la casse', () => {
    expect(findSecretsIn('const r = "service_role";')).toHaveLength(1);
    expect(findSecretsIn('SERVICE_ROLE')).toHaveLength(1);
  });

  it.each(SECRET_VARIABLE_NAMES)('détecte le nom de la variable secrète %s', (name) => {
    expect(findSecretsIn(`process.env.${name}`).join(' ')).toContain(name);
  });

  it('détecte une clé secrète Supabase complète (sb_secret_ suivi d’un jeton)', () => {
    expect(findSecretsIn('"sb_secret_essai_abcdefghijklmnop"')).toEqual([
      'une clé secrète Supabase (sb_secret_…)',
    ]);
  });

  it('détecte un JWT de rôle service_role', () => {
    const reasons = findSecretsIn(`const k = "${fakeJwt('service_role')}";`);

    expect(reasons.join(' ')).toContain('service_role');
  });

  it('détecte tout JWT dont le rôle n’est ni anon ni authenticated', () => {
    expect(findSecretsIn(`"${fakeJwt('supabase_admin')}"`).join(' ')).toContain('supabase_admin');
  });

  it('détecte la valeur littérale d’un secret serveur', () => {
    const reasons = findSecretsIn('x="essai-valeur-du-secret-0123456789"', [
      'essai-valeur-du-secret-0123456789',
    ]);

    expect(reasons).toEqual(["la valeur d'un secret serveur (n° 1)"]);
  });

  it('ne recopie jamais une valeur dans ses raisons', () => {
    const value = 'essai-valeur-du-secret-0123456789';
    const reasons = findSecretsIn(`${value} sb_secret_essai_abcdefghijklmnop`, [value]);

    expect(reasons.join(' ')).not.toContain(value);
    expect(reasons.join(' ')).not.toContain('essai_abcdefghijklmnop');
  });
});

describe('findSecretsIn : ce qui ne doit pas être signalé', () => {
  it('laisse passer une clé publique (JWT de rôle anon ou authenticated, clé publiable)', () => {
    expect(findSecretsIn(`"${fakeJwt('anon')}" "${fakeJwt('authenticated')}"`)).toEqual([]);
    expect(findSecretsIn('"sb_publishable_abcdefghijklmnopqrstuvwx"')).toEqual([]);
  });

  it('laisse passer le préfixe sb_secret_ seul, tel qu’il apparaît dans le code d’une bibliothèque', () => {
    expect(findSecretsIn('key.startsWith("sb_secret_")')).toEqual([]);
  });

  it('laisse passer du code ordinaire et ignore les valeurs trop courtes pour être un secret', () => {
    expect(findSecretsIn('function ajouter(a,b){return a+b}', ['abc'])).toEqual([]);
  });
});

describe('scanDirectory', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'nearesto-scan-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('retrouve une fuite plantée dans un sous-dossier, avec le chemin du fichier', () => {
    mkdirSync(join(dir, 'chunks'));
    writeFileSync(join(dir, 'chunks', 'propre.js'), 'console.log("bonjour");');
    writeFileSync(join(dir, 'chunks', 'fuite.js'), 'const k = process.env.CRON_SECRET;');

    const leaks = scanDirectory(dir);

    expect(leaks).toHaveLength(1);
    expect(leaks[0]?.file).toMatch(/chunks\/fuite\.js$/);
    expect(leaks[0]?.reason).toContain('CRON_SECRET');
  });

  it('scanne aussi les pages HTML, les cartes de sources et le JSON', () => {
    writeFileSync(join(dir, 'page.html'), '<script>var k="service_role"</script>');
    writeFileSync(join(dir, 'carte.js.map'), '{"sourcesContent":["SECURITY_HMAC_KEY"]}');
    writeFileSync(join(dir, 'data.json'), '{"k":"sb_secret_essai_abcdefghijklmnop"}');

    expect(scanDirectory(dir)).toHaveLength(3);
  });

  it('ne signale rien dans un dossier propre ou inexistant', () => {
    writeFileSync(join(dir, 'app.js'), 'export const x = 1;');

    expect(scanDirectory(dir)).toEqual([]);
    expect(scanDirectory(join(dir, 'absent'))).toEqual([]);
  });
});
