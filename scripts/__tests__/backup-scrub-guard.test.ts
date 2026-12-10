import { describe, expect, it } from 'vitest';
import { assertPublicRecipient, isPublicRecipient } from '../backup/lib/age.mjs';
import { scrubSecrets, REDACTED } from '../backup/lib/scrub.mjs';
import { checkRestoreTarget, projectRefOf, productionRefs } from '../backup/lib/target-guard.mjs';
import { buildPrelude } from '../backup/restore.mjs';

const PRODUCTION_REF = 'eutxftaxcrzyassmeufg';
const STAGING_REF = 'aaugpjnnynzeacutcvbt';
const pooler = (ref: string) => `postgresql://backup_reader.${ref}:essai-mot-de-passe@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
const direct = (ref: string) => `postgresql://postgres:essai-mot-de-passe@db.${ref}.supabase.co:5432/postgres`;

describe('expurgation des sorties', () => {
  const url = 'postgresql://backup_reader.abcdefghijklmnopqrst:Zx9-essai@pooler.example.test:5432/postgres';

  it('retire une adresse de base connue, son mot de passe, et leurs formes encodées', () => {
    const text = `échec ${url} ; mot de passe Zx9-essai ; encodé ${encodeURIComponent(url)}`;
    const clean = scrubSecrets(text, [url]);

    expect(clean).not.toContain('Zx9-essai');
    expect(clean).not.toContain(encodeURIComponent(url));
    expect(clean).toContain(REDACTED);
  });

  it('retire le mot de passe d’une adresse que l’appelant ne connaissait pas (forme reconnue)', () => {
    const clean = scrubSecrets('connect postgres://utilisateur:SecretInconnu@hote.test:5432/db refusé');

    expect(clean).not.toContain('SecretInconnu');
    expect(clean).toContain('utilisateur');
    expect(clean).toContain('hote.test');
  });

  // Valeurs ASSEMBLÉES à l'exécution : le texte du fichier ne contient jamais une forme de secret d'un seul tenant
  // (l'analyse des secrets de l'intégration continue ne doit rien trouver dans ce test).
  it.each([
    ['clé privée age', ['AGE-SECRET-KEY-1', 'Q'.repeat(58)].join('')],
    ['jeton GitHub', ['github_pat_', '11ABCDEFG0abcdefghijklmnopqrstuvwxyz', '_0123456789'].join('')],
    ['jeton JWT', ['eyJhbGciOiJIUzI1NiJ9', 'eyJyb2xlIjoic2VydmljZSJ9', 'c2lnbmF0dXJlLXZhbHVl'].join('.')],
    ['clé secrète Supabase', ['sb_secret_', 'abcdefghijklmnopqrstuvwx'].join('')],
  ])('retire une valeur de forme reconnue : %s', (_name, value) => {
    expect(scrubSecrets(`erreur ${value} fin`)).toBe(`erreur ${REDACTED} fin`);
  });

  it('laisse intact un texte sans secret, et ignore les valeurs trop courtes pour être des secrets', () => {
    expect(scrubSecrets('Export terminé : 12 tables', ['abc', undefined, ''])).toBe('Export terminé : 12 tables');
  });
});

describe('destinataire age : jamais une clé privée', () => {
  const publicKey = `age1${'q'.repeat(58)}`;

  it('accepte la forme d’une clé publique classique', () => {
    expect(isPublicRecipient(publicKey)).toBe(true);
    expect(() => assertPublicRecipient(publicKey)).not.toThrow();
  });

  it('accepte la forme d’une clé publique hybride post-quantique (défaut de age-keygen 1.4)', () => {
    const hybrid = `age1pq1${'q'.repeat(1950)}`;

    expect(isPublicRecipient(hybrid)).toBe(true);
    expect(isPublicRecipient(`age1pq1${'q'.repeat(10)}`)).toBe(false);
  });

  it('refuse une clé privée sans jamais la répéter dans le message', () => {
    const secret = ['AGE-SECRET-KEY-1', 'Q'.repeat(58)].join('');
    let message = '';
    try {
      assertPublicRecipient(secret);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/PRIVÉE/);
    expect(message).not.toContain(secret);
  });

  it.each([undefined, '', 'age1court', `age1${'b'.repeat(58)}`, `agE1${'q'.repeat(58)}`, ` ${publicKey}`])(
    'refuse « %s »',
    (value) => {
      expect(isPublicRecipient(value)).toBe(false);
      expect(() => assertPublicRecipient(value)).toThrow();
    },
  );
});

describe('garde de la cible d’une restauration', () => {
  it('lit la référence du projet dans une adresse directe ou du pooler', () => {
    expect(projectRefOf(direct(STAGING_REF))).toBe(STAGING_REF);
    expect(projectRefOf(pooler(STAGING_REF))).toBe(STAGING_REF);
    expect(projectRefOf('postgresql://postgres:x@db.example.test:5432/postgres')).toBeNull();
    expect(projectRefOf('pas une adresse')).toBeNull();
  });

  it('accepte une base locale sans confirmation', () => {
    expect(checkRestoreTarget({ url: 'postgresql://postgres:postgres@127.0.0.1:54422/postgres' })).toEqual({
      ok: true,
      kind: 'local',
      ref: null,
    });
  });

  it('exige de retaper la référence pour une base hébergée', () => {
    const missing = checkRestoreTarget({ url: direct(STAGING_REF) });
    const wrong = checkRestoreTarget({ url: direct(STAGING_REF), confirmRef: 'zzzzzzzzzzzzzzzzzzzz' });
    const right = checkRestoreTarget({ url: pooler(STAGING_REF), confirmRef: STAGING_REF });

    expect(missing.ok).toBe(false);
    expect(wrong.ok).toBe(false);
    expect(right).toEqual({ ok: true, kind: 'hosted', ref: STAGING_REF });
  });

  it('refuse la production, même confirmée, sans l’autorisation explicite', () => {
    const refused = checkRestoreTarget({ url: direct(PRODUCTION_REF), confirmRef: PRODUCTION_REF });

    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.reason).toMatch(/PRODUCTION/);
  });

  it('n’accepte la production qu’avec l’autorisation ET la confirmation', () => {
    const url = pooler(PRODUCTION_REF);

    expect(checkRestoreTarget({ url, allowProduction: true }).ok).toBe(false);
    expect(checkRestoreTarget({ url, confirmRef: PRODUCTION_REF, allowProduction: true })).toEqual({
      ok: true,
      kind: 'production',
      ref: PRODUCTION_REF,
    });
  });

  it('reconnaît aussi la production déclarée par PRODUCTION_SUPABASE_URLS', () => {
    const other = 'zzzzzzzzzzzzzzzzzzzz';
    const env = { PRODUCTION_SUPABASE_URLS: `https://${other}.supabase.co` };

    expect(productionRefs(env).has(other)).toBe(true);
    expect(checkRestoreTarget({ url: direct(other), confirmRef: other, env }).ok).toBe(false);
  });

  it('refuse une adresse « locale » qui cache une référence de production (tunnel)', () => {
    const tunnel = `postgresql://postgres.${PRODUCTION_REF}:x@127.0.0.1:6543/postgres`;

    expect(checkRestoreTarget({ url: tunnel }).ok).toBe(false);
  });

  it('refuse une adresse dont la référence est illisible, et une adresse invalide', () => {
    expect(checkRestoreTarget({ url: 'postgresql://postgres:x@db.example.test:5432/postgres', confirmRef: 'x' }).ok).toBe(false);
    expect(checkRestoreTarget({ url: 'n’importe quoi' }).ok).toBe(false);
  });

  it('ne reprend jamais l’adresse (ni son mot de passe) dans ses messages', () => {
    const result = checkRestoreTarget({ url: direct(PRODUCTION_REF) });

    expect(JSON.stringify(result)).not.toContain('essai-mot-de-passe');
    expect(JSON.stringify(result)).not.toContain('supabase.co');
  });
});

describe('script de chargement de la restauration', () => {
  it('neutralise les déclencheurs et vide, entre guillemets, les tables de la sauvegarde (sans TRUNCATE ni CASCADE)', () => {
    const script = buildPrelude(['public.countries', 'auth.users', 'public.a"b']);

    expect(script).toBe(
      'SET session_replication_role = replica;\n' +
        'DELETE FROM "public"."countries";\n' +
        'DELETE FROM "auth"."users";\n' +
        'DELETE FROM "public"."a""b";\n',
    );
    expect(script).not.toMatch(/TRUNCATE|CASCADE/i);
  });
});
