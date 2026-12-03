#!/usr/bin/env node
/**
 * Amorçage de l'administration (prompt 20), à lancer À LA MAIN sur un poste de confiance. Jamais exposé par une route.
 * Mode d'emploi complet : docs/runbooks/admin-bootstrap.md.
 *
 *   node scripts/create-superadmin.mjs --email <adresse> [--confirm <hôte>]
 *       Donne le rôle « superadmin » à un compte DÉJÀ inscrit et dont l'adresse est vérifiée. Refusé s'il existe déjà un
 *       superadministrateur (les suivants se nomment dans l'espace d'administration).
 *
 *   node scripts/create-superadmin.mjs --reset-mfa --email <adresse> [--confirm <hôte>]
 *       Téléphone perdu : retire les facteurs de double authentification d'un compte d'administration, qui devra en
 *       configurer un nouveau à sa prochaine visite.
 *
 * Le script ne crée aucun compte et ne manipule aucun mot de passe. Il lit NEXT_PUBLIC_SUPABASE_URL et
 * SUPABASE_SERVICE_ROLE_KEY dans l'environnement du processus (à défaut, dans les fichiers .env du dossier) et n'affiche
 * jamais la clé. Hors base locale, l'option --confirm doit reprendre exactement l'hôte visé : on ne touche pas à une base
 * distante par distraction.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { hostOf, isLocalHost } from '../src/lib/env/safety.ts';
import { collectEnvironment } from './assert-safe-env.mjs';

export const USAGE =
  'Usage : node scripts/create-superadmin.mjs --email <adresse> [--reset-mfa] [--confirm <hôte de la base distante>]';

/** Refus expliqué à l'opérateur (aucune pile d'appels). */
export class Refusal extends Error {}

/** Compte désigné par son adresse : profil actif et adresse vérifiée auprès du service d'authentification. */
async function findAccount(client, email) {
  const profile = await client.from('profiles').select('id, is_active').eq('email', email).maybeSingle();
  if (profile.error) throw new Error(`Lecture du profil impossible (code ${profile.error.code})`);
  if (!profile.data) {
    throw new Refusal('Aucun compte avec cette adresse : la personne doit d’abord s’inscrire sur le site.');
  }
  if (!profile.data.is_active) throw new Refusal('Ce compte est suspendu : réactivez-le d’abord.');

  const auth = await client.auth.admin.getUserById(profile.data.id);
  if (auth.error || !auth.data.user) throw new Error('Compte d’authentification illisible');
  if (!auth.data.user.email_confirmed_at) {
    throw new Refusal('L’adresse e-mail de ce compte n’est pas vérifiée.');
  }
  return profile.data.id;
}

async function rolesOf(client, userId) {
  const { data, error } = await client.from('user_roles').select('role').eq('user_id', userId);
  if (error) throw new Error(`Lecture des rôles impossible (code ${error.code})`);
  return data.map((row) => row.role);
}

/**
 * Nomme le PREMIER superadministrateur. La base inscrit elle-même le changement dans le journal d'audit (auteur nul : le
 * serveur). Retourne « promoted » ou « already » (ce compte l'est déjà).
 */
export async function promoteFirstSuperadmin(client, email) {
  const userId = await findAccount(client, email);
  if ((await rolesOf(client, userId)).includes('superadmin')) return 'already';

  const existing = await client
    .from('user_roles')
    .select('user_id', { count: 'exact', head: true })
    .eq('role', 'superadmin');
  if (existing.error) throw new Error(`Lecture des rôles impossible (code ${existing.error.code})`);
  if ((existing.count ?? 0) > 0) {
    throw new Refusal(
      'Un superadministrateur existe déjà : les suivants se nomment dans l’espace d’administration.',
    );
  }

  const inserted = await client.from('user_roles').insert({ user_id: userId, role: 'superadmin' });
  if (inserted.error) throw new Error(`Attribution du rôle impossible (code ${inserted.error.code})`);
  return 'promoted';
}

/** Retire tous les facteurs de double authentification d'un compte d'administration. Retourne leur nombre. */
export async function resetSecondFactor(client, email) {
  const userId = await findAccount(client, email);
  const roles = await rolesOf(client, userId);
  if (!roles.includes('admin') && !roles.includes('superadmin')) {
    throw new Refusal('Ce compte n’est pas un compte d’administration.');
  }

  const factors = await client.auth.admin.mfa.listFactors({ userId });
  if (factors.error) throw new Error('Lecture des facteurs impossible');
  for (const factor of factors.data.factors) {
    const removed = await client.auth.admin.mfa.deleteFactor({ id: factor.id, userId });
    if (removed.error) throw new Error('Retrait d’un facteur impossible');
  }

  const audited = await client.from('audit_logs').insert({
    action: 'user.mfa_reset',
    resource_type: 'user',
    resource_id: userId,
    outcome: 'success',
    after_state: { factors_removed: factors.data.factors.length },
  });
  if (audited.error) throw new Error(`Écriture du journal impossible (code ${audited.error.code})`);
  return factors.data.factors.length;
}

/** Base visée et clé secrète ; refuse une base distante sans la confirmation exacte de son hôte. */
export function readTarget(environment, confirm) {
  const url = environment.NEXT_PUBLIC_SUPABASE_URL;
  const key = environment.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Refusal('NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requises.');
  }
  const host = hostOf(url);
  if (!host) throw new Refusal('NEXT_PUBLIC_SUPABASE_URL est invalide.');
  if (!isLocalHost(host) && confirm !== host) {
    throw new Refusal(
      `Base DISTANTE : ${host}. Vérifiez que c’est bien celle visée, puis relancez avec --confirm ${host}`,
    );
  }
  return { url, key, host };
}

export async function main(argv = process.argv.slice(2), environment = collectEnvironment()) {
  let options;
  try {
    options = parseArgs({
      args: argv,
      options: {
        email: { type: 'string' },
        'reset-mfa': { type: 'boolean', default: false },
        confirm: { type: 'string' },
      },
      allowPositionals: false,
    }).values;
  } catch {
    console.error(USAGE);
    return 2;
  }
  const email = options.email?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.error(USAGE);
    return 2;
  }

  try {
    const target = readTarget(environment, options.confirm);
    console.log(`Base visée : ${target.host}`);
    const client = createClient(target.url, target.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (options['reset-mfa']) {
      const removed = await resetSecondFactor(client, email);
      console.log(
        `Double authentification réinitialisée (${removed} facteur(s) retiré(s)). La personne en configure un nouveau en ouvrant /admin.`,
      );
      return 0;
    }

    const result = await promoteFirstSuperadmin(client, email);
    console.log(
      result === 'already'
        ? 'Ce compte est déjà superadministrateur : rien à faire.'
        : 'Superadministrateur créé. Connectez-vous, ouvrez /admin et configurez la double authentification.',
    );
    return 0;
  } catch (error) {
    console.error(error instanceof Refusal ? `Refus : ${error.message}` : `Échec : ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = await main();
}
