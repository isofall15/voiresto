import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Accès des tests de parcours à la pile Supabase LOCALE : variables de .env.local, Mailpit (lecture du code reçu par
 * e-mail), client administrateur (vérifier le contenu de la base) et, pour vieillir un code, la base elle-même.
 * Toute cible non locale est refusée : ces tests créent des comptes.
 */

const root = process.cwd();

/** Variables de .env.local (format CLÉ=valeur, une par ligne). */
function readEnvFile(name: string): Record<string, string> {
  const path = join(root, name);
  if (!existsSync(path)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1] && !line.trimStart().startsWith('#')) values[match[1]] = match[2] ?? '';
  }
  return values;
}

/** Variables définies dans l'environnement du processus (valeurs vides ignorées). */
function processEnv(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (typeof value === 'string' && value !== '') values[name] = value;
  }
  return values;
}

/**
 * Fichiers .env puis variables du processus, qui priment. En intégration continue il n'existe AUCUN fichier :
 * `node scripts/write-local-env.mjs --github-env` pose les variables dans l'environnement (test :
 * tests/security/e2e-environment.test.ts). Une adresse non locale reste refusée, d'où qu'elle vienne (voir plus bas).
 */
function localEnv(): Record<string, string> {
  return {
    ...readEnvFile('.env'),
    ...readEnvFile('.env.local'),
    ...readEnvFile('.env.test.local'),
    ...processEnv(),
  };
}

/** Port d'une section de supabase/config.toml (par exemple « local_smtp » pour Mailpit). */
function configValue(section: string, key: string): string {
  const config = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
  const start = config.indexOf(`\n[${section}]`);
  if (start === -1) throw new Error(`Section [${section}] absente de supabase/config.toml.`);
  const rest = config.slice(start + 1);
  const next = rest.slice(1).search(/^\[/m);
  const body = next === -1 ? rest : rest.slice(0, next + 1);
  const match = new RegExp(String.raw`^${key}\s*=\s*"?([^"\r\n]+)"?`, 'm').exec(body);
  if (!match?.[1]) throw new Error(`Clé « ${key} » absente de la section [${section}].`);
  return match[1].trim();
}

/** Identifiant du projet (clé racine de supabase/config.toml) : le conteneur de la base s'appelle supabase_db_<identifiant>. */
function projectId(): string {
  const config = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
  const match = /^project_id\s*=\s*"([^"]+)"/m.exec(config);
  if (!match?.[1]) throw new Error('project_id absent de supabase/config.toml.');
  return match[1];
}

const env = localEnv();
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(supabaseUrl)) {
  throw new Error(
    'NEXT_PUBLIC_SUPABASE_URL ne désigne pas une adresse locale : tests de parcours refusés.',
  );
}

const mailpit = `http://${new URL(supabaseUrl).hostname}:${configValue('local_smtp', 'port')}`;

/** Adresse de l'API de Mailpit (boîte de réception de la pile locale), pour les helpers de la récupération du mot de passe. */
export function mailpitUrl(): string {
  return mailpit;
}

/** Clé de signature des cookies (SECURITY_HMAC_KEY du serveur de test : la même, lue dans .env.local). */
export function hmacKey(): string {
  const key = env.SECURITY_HMAC_KEY;
  if (!key) throw new Error('SECURITY_HMAC_KEY absente de .env.local.');
  return key;
}

/** Valeurs secrètes de l'environnement de test, pour vérifier qu'aucune n'apparaît dans le journal du serveur. */
export function secretValues(): string[] {
  return [
    'SUPABASE_SERVICE_ROLE_KEY',
    'SECURITY_HMAC_KEY',
    'UPSTASH_REDIS_REST_TOKEN',
    'CRON_SECRET',
    'SMTP_PASSWORD',
    'SAASPAY_API_KEY',
    'SAASPAY_WEBHOOK_SECRET',
  ].flatMap((name) => (env[name] ? [env[name]] : []));
}

/** Client administrateur (clé de service locale) : vérifie le contenu de la base, crée des comptes déjà confirmés. */
export function adminClient(): SupabaseClient {
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY absente de .env.local.');
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Client connecté EN TANT QU'UN COMPTE D'ESSAI (clé publique locale, session du compte) : les tests de sécurité l'utilisent pour
 * appeler l'API directement, comme le ferait un restaurateur qui contourne l'interface ; la RLS s'applique à son identité.
 */
export async function signedInClient(email: string, password: string): Promise<SupabaseClient> {
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!anonKey) throw new Error('NEXT_PUBLIC_SUPABASE_ANON_KEY absente de .env.local.');
  const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Connexion du compte d'essai impossible : ${error.message}`);
  return client;
}

const CODE_PATTERN =/Votre code de vérification\s*:\s*\*?(\d{6})\*?/;

type MailSummary = { ID: string };

async function messagesFor(email: string): Promise<MailSummary[]> {
  const response = await fetch(
    `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
  );
  const { messages } = (await response.json()) as { messages: MailSummary[] };
  return messages;
}

/** Nombre de messages reçus par Mailpit pour cette adresse. */
export async function mailCount(email: string): Promise<number> {
  return (await messagesFor(email)).length;
}

/**
 * Code à six chiffres du dernier message reçu pour cette adresse, en attendant son arrivée (20 s au plus). Les codes de
 * `exclude` (déjà lus) sont ignorés : après un renvoi, on attend le NOUVEAU code.
 */
export async function waitForCode(email: string, exclude: string[] = []): Promise<string> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    for (const { ID } of await messagesFor(email)) {
      const response = await fetch(`${mailpit}/api/v1/message/${ID}`);
      const { Text } = (await response.json()) as { Text: string };
      const code = CODE_PATTERN.exec(Text)?.[1];
      if (code && !exclude.includes(code)) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('Aucun nouveau code reçu dans Mailpit pour l’adresse d’essai.');
}

/**
 * Vieillit le code envoyé à cette adresse dans la base d'authentification (envoi reculé d'une heure) : le service
 * d'authentification le considère alors comme expiré, comme après dix minutes. Passe par le conteneur PostgreSQL local.
 */
export function ageCodeInDatabase(email: string): void {
  if (!/^[a-z0-9._+-]+@[a-z0-9.-]+$/.test(email)) throw new Error('Adresse d’essai inattendue.');
  const container = `supabase_db_${projectId()}`;
  execFileSync(
    'docker',
    [
      'exec',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `update auth.users set confirmation_sent_at = now() - interval '1 hour' where email = '${email}'`,
    ],
    { stdio: 'pipe' },
  );
}

/**
 * Comme `ageCodeInDatabase`, pour le code de RÉINITIALISATION du mot de passe (date d'envoi du code de récupération reculée
 * d'une heure) : le service d'authentification le considère comme expiré, comme après dix minutes.
 */
export function ageRecoveryCodeInDatabase(email: string): void {
  if (!/^[a-z0-9._+-]+@[a-z0-9.-]+$/.test(email)) throw new Error('Adresse d’essai inattendue.');
  const container = `supabase_db_${projectId()}`;
  execFileSync(
    'docker',
    [
      'exec',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `update auth.users set recovery_sent_at = now() - interval '1 hour' where email = '${email}'`,
    ],
    { stdio: 'pipe' },
  );
}
