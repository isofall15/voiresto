import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main, scanHistory, scanLine, scanWorktree } from '../scan-secrets.mjs';

// Les faux secrets sont ASSEMBLÉS à l'exécution : ce fichier ne contient aucun motif complet, donc il ne se
// signale pas lui-même quand « npm run scan:secrets » analyse le dépôt.
const fakeJwt = () => [`eyJ${'a'.repeat(12)}`, `eyJ${'b'.repeat(12)}`, 'c'.repeat(12)].join('.');
const fakeSecretKey = () => `sb_secret_${'x'.repeat(20)}`;
const fakePem = () => `-----BEGIN ${'RSA PRIVATE'} KEY-----`;
const fakeAws = () => `AKIA${'A'.repeat(16)}`;
const fakeGithub = () => `ghp_${'b'.repeat(36)}`;
const fakeStripe = () => `sk_live_${'c'.repeat(20)}`;
const fakeSlack = () => `xoxb-${'1'.repeat(12)}`;
const fakeSaaSPayTestKey = () => `sk_test_${'d'.repeat(30)}`;
const fakeAssignment = (name = 'CRON_SECRET') => `${name}=${'z'.repeat(32)}`;

describe('scanLine : ce qui est détecté', () => {
  it.each([
    ['un jeton JWT', fakeJwt()],
    ['une clé secrète Supabase', fakeSecretKey()],
    ['une clé privée PEM', fakePem()],
    ['une clé AWS', fakeAws()],
    ['un jeton GitHub', fakeGithub()],
    ['une clé Stripe de production', fakeStripe()],
    ['un jeton Slack', fakeSlack()],
    ['la valeur de CRON_SECRET', fakeAssignment('CRON_SECRET')],
    ['la valeur de SECURITY_HMAC_KEY', fakeAssignment('SECURITY_HMAC_KEY')],
    ['la valeur de SUPABASE_SERVICE_ROLE_KEY', `SUPABASE_SERVICE_ROLE_KEY: "${'q'.repeat(30)}"`],
    ['la valeur de UPSTASH_REDIS_REST_TOKEN', fakeAssignment('UPSTASH_REDIS_REST_TOKEN')],
    ['la valeur de PAYMENT_MOCK_WEBHOOK_SECRET', fakeAssignment('PAYMENT_MOCK_WEBHOOK_SECRET')],
    ['une clé d’essai SasPay (sk_test_)', fakeSaaSPayTestKey()],
    ['la valeur de SAASPAY_API_KEY', fakeAssignment('SAASPAY_API_KEY')],
    ['la valeur de SAASPAY_WEBHOOK_SECRET', fakeAssignment('SAASPAY_WEBHOOK_SECRET')],
  ])('signale %s', (_nom, line) => {
    expect(scanLine(`const x = ${line};`).length).toBeGreaterThan(0);
  });

  it('ne retourne jamais la valeur du secret, seulement sa nature', () => {
    const found = scanLine(fakeSecretKey());

    expect(found.join(' ')).not.toContain('xxxxxxxx');
  });
});

describe('scanLine : ce qui est toléré', () => {
  it.each([
    'CRON_SECRET=essai-cron-0000000000000000000000',
    'SUPABASE_SERVICE_ROLE_KEY: "placeholder-0000000000000000"',
    'SECURITY_HMAC_KEY=ci-placeholder-cle-000000000000',
    "SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_essai00000000000000000'",
    'CRON_SECRET=',
    'PAYMENT_MOCK_WEBHOOK_SECRET=essai-secret-paiement-parcours-0123456789',
    'PAYMENT_MOCK_WEBHOOK_SECRET=',
    'PAYMENT_MOCK_WEBHOOK_SECRET: PAYMENT_SECRET,',
    'SAASPAY_API_KEY=',
    'SAASPAY_WEBHOOK_SECRET=',
    'SAASPAY_API_KEY=sk_test_essai0000000000000000000000',
    'SAASPAY_WEBHOOK_SECRET=essai-secret-webhook-saaspay-0123456789',
    'const cle = "sk_test_essai0000000000000000000000";',
    'apiKey: serverEnv.SAASPAY_API_KEY,',
    'SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,',
    'process.env.CRON_SECRET',
    'const jeton = "court";',
  ])('ne signale pas « %s »', (line) => {
    expect(scanLine(line)).toEqual([]);
  });
});

// Chaque test lance plusieurs commandes Git : sous Windows (antivirus), chacune peut prendre plusieurs secondes.
describe('analyse d’un dépôt Git', { timeout: 90_000 }, () => {
  let cwd: string;

  const git = (...args: string[]) =>
    spawnSync(
      'git',
      [
        '-c',
        'user.name=Essai',
        '-c',
        'user.email=essai@exemple.test',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    );

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'nearesto-scan-secrets-'));
    git('init', '-q');
  }, 90_000);

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('retrouve dans l’historique un secret supprimé depuis, avec la révision et le fichier', () => {
    writeFileSync(join(cwd, 'config.txt'), `clé = ${fakeSecretKey()}\n`);
    git('add', '.');
    git('commit', '-q', '-m', 'ajout par erreur');
    writeFileSync(join(cwd, 'config.txt'), 'rien à voir\n');
    git('commit', '-q', '-am', 'suppression du secret');

    const history = scanHistory(cwd);

    expect(history).toHaveLength(1);
    expect(history[0]?.file).toBe('config.txt');
    expect(history[0]?.where).toMatch(/^historique \([0-9a-f]{7}\)$/);
    // Le secret n'est plus dans l'arbre de travail : seul l'historique le révèle.
    expect(scanWorktree(cwd)).toEqual([]);
  });

  it('échoue (code 1) sur l’historique, réussit (code 0) avec --worktree seul', () => {
    writeFileSync(join(cwd, 'a.txt'), `${fakeJwt()}\n`);
    git('add', '.');
    git('commit', '-q', '-m', 'ajout');
    writeFileSync(join(cwd, 'a.txt'), 'propre\n');
    git('commit', '-q', '-am', 'nettoyage');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    expect(main([], cwd)).toBe(1);
    expect(main(['--worktree'], cwd)).toBe(0);
  });

  it('analyse aussi les fichiers non suivis, mais pas ceux que Git ignore', () => {
    writeFileSync(join(cwd, '.gitignore'), '.env.local\n');
    writeFileSync(join(cwd, '.env.local'), `${fakeAssignment()}\n`);
    writeFileSync(join(cwd, 'nouveau.txt'), `${fakeAssignment()}\n`);

    const found = scanWorktree(cwd);

    expect(found.map((f) => f.file)).toEqual(['nouveau.txt']);
    expect(found[0]?.line).toBe(1);
  });

  it('n’affiche jamais la valeur du secret dans le rapport', () => {
    const value = 'z'.repeat(32);
    writeFileSync(join(cwd, 'secret.txt'), `CRON_SECRET=${value}\n`);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(main(['--worktree'], cwd)).toBe(1);

    const report = errors.mock.calls.flat().join('\n');
    expect(report).toContain('secret.txt');
    expect(report).not.toContain(value);
  });

  it('réussit sur un dépôt propre, ou sans aucune révision', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    writeFileSync(join(cwd, 'propre.txt'), 'rien\n');

    expect(main([], cwd)).toBe(0);
  });
});
