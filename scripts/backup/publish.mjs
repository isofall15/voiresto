#!/usr/bin/env node
/**
 * Dépôt des sauvegardes chiffrées dans le dépôt GITHUB PRIVÉ des copies (une « release » par sauvegarde, le fichier
 * chiffré en pièce jointe), vérification du dépôt, puis rotation.
 *
 *   BACKUP_REPO=<propriétaire>/<dépôt-privé> GH_TOKEN=… node scripts/backup/publish.mjs publish --file <fichier>
 *   BACKUP_REPO=… GH_TOKEN=… node scripts/backup/publish.mjs rotate [--dry-run]
 *
 * Le jeton (GH_TOKEN) est un jeton à granularité fine, limité à CE SEUL dépôt privé, avec la seule permission
 * « Contents : lecture et écriture » (docs/runbooks/restauration.md). Il n'est jamais affiché.
 *
 * Sûretés : le dépôt est vérifié (taille ET empreinte SHA-256 relue chez GitHub) AVANT la rotation ; la rotation
 * supprime au plus MAX_DELETIONS sauvegardes par exécution et ne touche que les étiquettes « backup-… » (voir retention.mjs).
 */
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { execute, stepFailure } from './lib/exec.mjs';
import { sha256File } from './lib/manifest.mjs';
import {
  parseBackupFileName,
  parseReleaseTag,
  releaseTagFor,
  RETENTION,
  selectBackupsToDelete,
} from './lib/retention.mjs';
import { scrubSecrets } from './lib/scrub.mjs';

/** Garde-fou : une rotation qui voudrait supprimer plus que cela est considérée comme défectueuse et s'arrête. */
export const MAX_DELETIONS = 10;

const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Exécuteur de « gh » : remplaçable dans les tests. */
export function ghRunner(token) {
  return (args) => execute('gh', args, { env: { GH_TOKEN: token }, secrets: [token] });
}

function assertRepo(repo) {
  if (typeof repo !== 'string' || !REPO.test(repo)) {
    throw new Error('Variable BACKUP_REPO absente ou invalide (attendu : « propriétaire/dépôt »).');
  }
}

function json(result, step) {
  if (result.status !== 0) throw stepFailure(step, result);
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(`Étape « ${step} » : réponse illisible.`);
  }
}

/**
 * Crée la release, y joint le fichier chiffré, puis relit chez GitHub la taille et l'empreinte du fichier reçu.
 * Retourne { tag }. Lève une erreur si quelque chose ne concorde pas.
 */
export async function publishBackup({ file, repo, gh, notes = '' }) {
  assertRepo(repo);
  const name = basename(file);
  const date = parseBackupFileName(name);
  if (date === null) throw new Error("Nom de fichier inattendu : ce n'est pas une sauvegarde.");
  const tag = releaseTagFor(date);
  const bytes = statSync(file).size;
  const sha256 = await sha256File(file);

  const created = gh([
    'release',
    'create',
    tag,
    file,
    '--repo',
    repo,
    '--title',
    `Sauvegarde ${tag.slice('backup-'.length)}`,
    '--notes',
    `${notes}\n\nTaille : ${bytes} octets\nsha256 : ${sha256}`.trim(),
    '--latest=false',
  ]);
  if (created.status !== 0) throw stepFailure('dépôt de la sauvegarde', created);

  // Contrôle indépendant : ce que GitHub dit avoir reçu.
  const release = json(gh(['api', `repos/${repo}/releases/tags/${tag}`]), 'relecture du dépôt');
  const asset = (release.assets ?? []).find((candidate) => candidate.name === name);
  if (!asset) throw new Error('Vérification échouée : le fichier est absent de la release.');
  if (asset.size !== bytes) throw new Error('Vérification échouée : la taille reçue par GitHub diffère.');

  let remote = typeof asset.digest === 'string' ? asset.digest.replace(/^sha256:/, '') : null;
  if (remote === null) {
    // Empreinte non fournie par l'API : le fichier est retéléchargé et haché.
    const directory = mkdtempSync(join(tmpdir(), 'voiresto-verif-'));
    try {
      const downloaded = gh(['release', 'download', tag, '--repo', repo, '--pattern', name, '--dir', directory]);
      if (downloaded.status !== 0) throw stepFailure('téléchargement de contrôle', downloaded);
      remote = await sha256File(join(directory, name));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  if (remote !== sha256) throw new Error("Vérification échouée : l'empreinte reçue par GitHub diffère.");
  return { tag, bytes, sha256 };
}

/** Liste des sauvegardes du dépôt : [{ id: étiquette, date }] ; les autres releases sont ignorées. */
export function listBackups({ repo, gh }) {
  assertRepo(repo);
  const releases = json(
    gh(['release', 'list', '--repo', repo, '--limit', '1000', '--json', 'tagName']),
    'liste des sauvegardes',
  );
  return releases
    .map((release) => ({ id: release.tagName, date: parseReleaseTag(release.tagName) }))
    .filter((item) => item.date !== null);
}

/** Supprime les sauvegardes hors politique de conservation. Retourne { kept, deleted }. */
export function rotateBackups({ repo, gh, policy = RETENTION, dryRun = false, maxDeletions = MAX_DELETIONS }) {
  const items = listBackups({ repo, gh });
  const toDelete = selectBackupsToDelete(items, policy);
  if (toDelete.length > maxDeletions) {
    throw new Error(
      `Rotation interrompue : ${toDelete.length} suppressions demandées (maximum ${maxDeletions} par exécution). Vérifier la liste à la main.`,
    );
  }
  if (!dryRun) {
    for (const tag of toDelete) {
      const result = gh(['release', 'delete', tag, '--repo', repo, '--cleanup-tag', '--yes']);
      if (result.status !== 0) throw stepFailure(`suppression de ${tag}`, result);
    }
  }
  return { kept: items.length - toDelete.length, deleted: toDelete };
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { file: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  const gh = ghRunner(env.GH_TOKEN);
  const repo = env.BACKUP_REPO;
  if (!env.GH_TOKEN) throw new Error('Variable GH_TOKEN absente.');

  if (positionals[0] === 'publish') {
    if (!values.file) throw new Error('Option --file <fichier> obligatoire.');
    const run =
      env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
        ? `Exécution : ${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
        : 'Exécution manuelle.';
    const result = await publishBackup({ file: resolve(values.file), repo, gh, notes: run });
    console.log(`Sauvegarde déposée et vérifiée (${result.tag}, ${result.bytes} octets).`);
  } else if (positionals[0] === 'rotate') {
    const result = rotateBackups({ repo, gh, dryRun: values['dry-run'] });
    console.log(
      `Rotation${values['dry-run'] ? ' (simulation)' : ''} : ${result.kept} conservée(s), ${result.deleted.length} supprimée(s).`,
    );
  } else {
    throw new Error('Usage : publish.mjs publish --file <fichier> | publish.mjs rotate [--dry-run]');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(scrubSecrets(error instanceof Error ? error.message : String(error), [process.env.GH_TOKEN]));
    process.exit(1);
  });
}
