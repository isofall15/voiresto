#!/usr/bin/env node
/**
 * Contrôle des dépendances (prompt 28) : chaque paquet déclaré existe réellement et n'a pas été remplacé.
 *
 * Pour chaque dépendance directe, d'après le registre npm :
 *   - le paquet existe (un nom inventé par erreur, ou usurpé puis retiré, est refusé) ;
 *   - il a au moins 90 jours et au moins 1 000 téléchargements par semaine (signes d'un nom piégé récent) ;
 *   - la version installée existe, a au moins 7 jours (même délai que .npmrc) et son empreinte est celle du verrou ;
 *   - elle a été publiée par un éditeur déjà reconnu (scripts/dependency-publishers.json) : un changement d'éditeur doit
 *     être relu avant d'être accepté.
 * Pour tout le verrou : chaque paquet vient du registre npm officiel et porte son empreinte.
 *
 *   node scripts/verify-dependencies.mjs            contrôle (code 0 : conforme ; 1 : écart ; 2 : registre injoignable)
 *   node scripts/verify-dependencies.mjs --record   enregistre les éditeurs actuels, à relire avant de les versionner
 *
 * Seuls des noms de paquets publics sont envoyés au registre.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMITS = { packageDays: 90, versionDays: 7, weeklyDownloads: 1000 };

const DAY = 86_400_000;
const REGISTRY = 'https://registry.npmjs.org/';
const DOWNLOADS = 'https://api.npmjs.org/downloads/point/last-week/';

/** Tous les paquets du verrou viennent du registre officiel, avec une empreinte ; les versions déclarées sont exactes. */
export function checkLockfile(packageJson, lock) {
  const errors = [];
  if (lock.lockfileVersion < 3) errors.push('package-lock.json : version de format trop ancienne');
  const declared = { ...packageJson.dependencies, ...packageJson.devDependencies };
  const locked = { ...lock.packages?.['']?.dependencies, ...lock.packages?.['']?.devDependencies };
  for (const [name, version] of Object.entries(declared)) {
    if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) errors.push(`${name} : version non exacte (« ${version} »)`);
    if (locked[name] !== version) errors.push(`${name} : package.json et package-lock.json ne concordent pas`);
  }
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    // Racine ; paquet livré à l'intérieur d'un autre (couvert par l'empreinte de celui-ci).
    if (path === '' || entry.inBundle) continue;
    if (entry.link || !String(entry.resolved ?? '').startsWith(REGISTRY)) {
      errors.push(`${path} : ne vient pas du registre npm officiel`);
    } else if (!String(entry.integrity ?? '').startsWith('sha512-')) {
      errors.push(`${path} : empreinte absente ou faible`);
    }
  }
  return errors;
}

/** Éditeur d'une version : le compte qui l'a publiée, ou la chaîne de publication de confiance du dépôt. */
export function publisherOf(version) {
  const trusted = version?._npmUser?.trustedPublisher?.id;
  return trusted ? `publication de confiance : ${trusted}` : (version?._npmUser?.name ?? null);
}

/** Écarts d'une dépendance directe. `packument` est nul si le registre ne connaît pas le nom. */
export function checkDependency({ name, locked, packument, downloads, publishers, now }) {
  if (!packument) return [`${name} : introuvable dans le registre npm (nom inventé ou retiré ?)`];
  const errors = [];
  const age = (date) => (date ? Math.floor((now - Date.parse(date)) / DAY) : 0);

  if (age(packument.time?.created) < LIMITS.packageDays) {
    errors.push(`${name} : paquet créé il y a moins de ${LIMITS.packageDays} jours`);
  }
  if (!(downloads >= LIMITS.weeklyDownloads)) {
    errors.push(`${name} : moins de ${LIMITS.weeklyDownloads} téléchargements par semaine (${downloads ?? 'inconnu'})`);
  }

  const version = packument.versions?.[locked.version];
  if (!version) return [...errors, `${name}@${locked.version} : version absente du registre`];
  if (age(packument.time?.[locked.version]) < LIMITS.versionDays) {
    errors.push(`${name}@${locked.version} : publiée il y a moins de ${LIMITS.versionDays} jours`);
  }
  if (version.dist?.integrity !== locked.integrity) {
    errors.push(`${name}@${locked.version} : l’empreinte du verrou n’est pas celle du registre`);
  }
  const publisher = publisherOf(version);
  if (!publisher) {
    errors.push(`${name}@${locked.version} : éditeur inconnu`);
  } else if (!publishers.includes(publisher)) {
    errors.push(`${name}@${locked.version} : éditeur non reconnu (« ${publisher} ») : à relire avant de l’accepter`);
  }
  return errors;
}

async function getJson(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'dependency-check' },
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 404) return null;
      if (response.ok) return await response.json();
      throw new Error(`réponse ${response.status}`);
    } catch (error) {
      if (attempt >= 5) throw new Error(`${url} : ${error.message}`);
      // Le service des téléchargements limite le débit : attente croissante.
      await new Promise((done) => setTimeout(done, attempt * 3000));
    }
  }
}

function lockedEntry(lock, name) {
  const entry = lock.packages?.[`node_modules/${name}`] ?? {};
  return { version: entry.version, integrity: entry.integrity };
}

async function main(root, record) {
  const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const packageJson = read('package.json');
  const lock = read('package-lock.json');
  const publishersFile = 'scripts/dependency-publishers.json';
  const publishers = read(publishersFile);
  const names = Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies }).sort();

  const errors = checkLockfile(packageJson, lock);
  const warnings = [];
  const now = Date.now();
  for (const name of names) {
    const packument = await getJson(`${REGISTRY}${name.replace('/', '%2F')}`);
    const downloads = packument ? (await getJson(`${DOWNLOADS}${name}`))?.downloads : undefined;
    const locked = lockedEntry(lock, name);
    const version = packument?.versions?.[locked.version];
    const publisher = publisherOf(version);
    if (record && publisher) publishers[name] = [...new Set([...(publishers[name] ?? []), publisher])].sort();
    errors.push(
      ...checkDependency({ name, locked, packument, downloads, publishers: publishers[name] ?? [], now }),
    );
    if (version?.deprecated) warnings.push(`${name}@${locked.version} : version signalée comme dépréciée`);
    const created = packument?.time?.created?.slice(0, 10) ?? '?';
    console.log(`${name}@${locked.version} | créé ${created} | ${downloads ?? '?'} / semaine | ${publisher ?? '?'}`);
  }

  for (const name of Object.keys(publishers).filter((key) => !names.includes(key))) {
    warnings.push(`${name} : éditeur enregistré pour un paquet qui n’est plus déclaré`);
  }
  if (record) {
    const ordered = Object.fromEntries(names.filter((name) => publishers[name]).map((name) => [name, publishers[name]]));
    writeFileSync(join(root, publishersFile), `${JSON.stringify(ordered, null, 2)}\n`);
  }

  for (const warning of warnings) console.warn(`AVERTISSEMENT ${warning}`);
  for (const error of errors) console.error(`ÉCART ${error}`);
  console.log(`${names.length} dépendances directes contrôlées : ${errors.length} écart(s), ${warnings.length} avertissement(s).`);
  return errors.length === 0 ? 0 : 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  main(root, process.argv.includes('--record'))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(`Registre npm injoignable : ${error.message}`);
      process.exitCode = 2;
    });
}
