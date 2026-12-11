/**
 * Garde de la cible d'une restauration. Restaurer VIDE d'abord les tables visées : lancée sur la mauvaise base, une
 * restauration détruit des données réelles. La règle est donc une liste d'autorisations, jamais une liste
 * d'interdictions seule :
 *  - une base LOCALE est toujours acceptée (c'est l'essai) ;
 *  - une base hébergée n'est acceptée que si l'appelant retape LA RÉFÉRENCE de son projet (`--confirm-target`),
 *    qui doit correspondre à celle de l'adresse : une faute de copie ne passe pas ;
 *  - la PRODUCTION exige en plus `--allow-production` : décision du propriétaire, jamais par défaut ;
 *  - une adresse dont on ne sait pas lire la référence est refusée.
 *
 * La production est reconnue par la variable PRODUCTION_SUPABASE_URLS (comme le reste du dépôt, src/lib/env/safety.ts)
 * ET par une liste écrite ici : le script s'exécute sur un poste qui n'a pas forcément cette variable.
 *
 * Module pur : aucune sortie, aucune lecture de l'environnement hors du paramètre `env`.
 */
import { hostOf, isLocalUrl, parseUrlList, PRODUCTION_URLS_VARIABLE } from '../../../src/lib/env/safety.ts';

/** Références des projets de PRODUCTION connus (la référence n'est pas un secret : elle est dans l'adresse du site). */
export const KNOWN_PRODUCTION_REFS = Object.freeze(['eutxftaxcrzyassmeufg']);

// Une référence de projet Supabase : 20 caractères minuscules et chiffres.
const REF = /^[a-z0-9]{20}$/;

/** Référence du projet d'une adresse : « db.<réf>.supabase.co », « <réf>.storage.supabase.co », ou utilisateur « <rôle>.<réf> » (pooler). */
export function projectRefOf(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const direct = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(host);
  if (direct) return direct[1];
  // Stockage (phase 31, photos) : « <réf>.storage.supabase.co » ou l'adresse de l'API « <réf>.supabase.co ».
  const storage = /^([a-z0-9]{20})\.(?:storage\.)?supabase\.co$/.exec(host);
  if (storage) return storage[1];
  const user = decodeURIComponent(parsed.username);
  const dot = user.lastIndexOf('.');
  const candidate = dot === -1 ? '' : user.slice(dot + 1);
  return REF.test(candidate) && host.endsWith('.pooler.supabase.com') ? candidate : null;
}

/** Références de production : liste écrite ici + hôtes « <réf>.supabase.co » de PRODUCTION_SUPABASE_URLS. */
export function productionRefs(env = {}) {
  const fromEnv = parseUrlList(env[PRODUCTION_URLS_VARIABLE])
    .map(hostOf)
    .map((host) => /^([a-z0-9]{20})\.supabase\.co$/.exec(host ?? '')?.[1])
    .filter((ref) => ref !== undefined);
  return new Set([...KNOWN_PRODUCTION_REFS, ...fromEnv]);
}

/**
 * Décide si une restauration peut viser `url`. Retourne { ok: true, kind, ref } ou { ok: false, reason } ;
 * le message ne cite jamais l'adresse (elle contient un mot de passe).
 */
export function checkRestoreTarget({ url, confirmRef, allowProduction = false, env = {} }) {
  if (typeof url !== 'string' || hostOf(url) === null) {
    return { ok: false, reason: "L'adresse de la base cible est invalide." };
  }
  const production = productionRefs(env);
  // Une adresse « locale » qui cite pourtant une référence de production (tunnel, redirection de port) n'est PAS locale.
  const mentionsProduction = [...production].some((candidate) => url.includes(candidate));
  if (isLocalUrl(url) && !mentionsProduction) return { ok: true, kind: 'local', ref: null };

  const ref = projectRefOf(url) ?? [...production].find((candidate) => url.includes(candidate)) ?? null;
  if (ref === null) {
    return {
      ok: false,
      reason:
        "Impossible de lire la référence du projet dans l'adresse de la base cible : refus par prudence " +
        '(attendu : db.<référence>.supabase.co, ou un utilisateur « rôle.<référence> » sur le pooler Supabase).',
    };
  }
  const isProduction = production.has(ref);
  if (isProduction && !allowProduction) {
    return {
      ok: false,
      reason:
        "La cible est la PRODUCTION : refusé. Une restauration vide d'abord les tables. " +
        'Seul le propriétaire peut le décider (option --allow-production, avec --confirm-target).',
    };
  }
  if (confirmRef !== ref) {
    return {
      ok: false,
      reason:
        'Confirmation absente ou différente : retaper la référence du projet cible avec --confirm-target ' +
        '(elle doit correspondre à celle de l\'adresse).',
    };
  }
  return { ok: true, kind: isProduction ? 'production' : 'hosted', ref };
}
