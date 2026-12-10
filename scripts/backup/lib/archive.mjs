/**
 * Archive d'une sauvegarde : un fichier tar de quatre membres exactement. Les chemins sont toujours RELATIFS au
 * dossier de travail (le « tar » de Git Bash lit « C:\… » comme « machine C ») et la liste des membres est vérifiée
 * avant toute extraction : un fichier ajouté, un chemin absolu ou « .. » font refuser l'archive.
 */
import { execute, stepFailure } from './exec.mjs';

export const SCHEMA_FILE = 'schema.sql';
export const DATA_FILE = 'data.sql';
export const MIGRATIONS_FILE = 'migrations.json';
export const MANIFEST_FILE = 'manifest.json';

/** Les seuls membres autorisés d'une archive de sauvegarde. */
export const ARCHIVE_MEMBERS = [DATA_FILE, MANIFEST_FILE, MIGRATIONS_FILE, SCHEMA_FILE];

export function createArchive(workDir, archiveName = 'archive.tar') {
  const result = execute('tar', ['-cf', archiveName, ...ARCHIVE_MEMBERS], { cwd: workDir });
  if (result.status !== 0) throw stepFailure("création de l'archive", result);
}

/** Vérifie la liste des membres d'une archive (sans l'extraire). */
export function listArchive(workDir, archiveName = 'archive.tar') {
  const result = execute('tar', ['-tf', archiveName], { cwd: workDir });
  if (result.status !== 0) throw stepFailure("lecture de l'archive", result);
  const names = result.stdout
    .split('\n')
    .map((line) => line.trim().replace(/^\.\//, ''))
    .filter((line) => line !== '');
  const unexpected = names.filter((name) => !ARCHIVE_MEMBERS.includes(name));
  if (unexpected.length > 0 || new Set(names).size !== names.length) {
    throw new Error("Archive refusée : son contenu n'est pas celui d'une sauvegarde (fichier inattendu ou en double).");
  }
  const missing = ARCHIVE_MEMBERS.filter((name) => !names.includes(name));
  if (missing.length > 0) throw new Error(`Archive incomplète : ${missing.join(', ')} manquant.`);
  return names;
}

export function extractArchive(workDir, archiveName = 'archive.tar') {
  listArchive(workDir, archiveName);
  const result = execute('tar', ['-xf', archiveName], { cwd: workDir });
  if (result.status !== 0) throw stepFailure("extraction de l'archive", result);
}
