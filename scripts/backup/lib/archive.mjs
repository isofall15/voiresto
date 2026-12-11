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

// ── Archive des PHOTOS (phase 31) : le manifeste et le dossier « objects/ » (un sous-dossier par compartiment). ──
export const PHOTOS_MANIFEST_FILE = 'photos-manifest.json';
export const PHOTOS_DIR = 'objects';

/**
 * Vrai si un membre d'archive de photos est autorisé : le manifeste, le dossier « objects » ou un chemin relatif sous « objects/ »
 * (jamais absolu, jamais « .. », jamais de barre oblique inverse ni de segment vide ou « . »).
 */
export function isSafeArchiveMember(name) {
  const trimmed = name.replace(/^\.\//, '').replace(/\/$/, '');
  if (trimmed === PHOTOS_MANIFEST_FILE || trimmed === PHOTOS_DIR) return true;
  if (!trimmed.startsWith(`${PHOTOS_DIR}/`) || trimmed.includes('\\') || trimmed.includes('\u0000')) return false;
  return trimmed.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

export function createPhotosArchive(workDir, archiveName = 'archive.tar') {
  const result = execute('tar', ['-cf', archiveName, PHOTOS_MANIFEST_FILE, PHOTOS_DIR], { cwd: workDir });
  if (result.status !== 0) throw stepFailure("création de l'archive des photos", result);
}

/** Vérifie la liste des membres d'une archive de photos (sans l'extraire) : le manifeste est obligatoire, rien d'étranger n'est toléré. */
export function listPhotosArchive(workDir, archiveName = 'archive.tar') {
  // GNU tar écrit un nom accentué sous forme codée (« "b \303\251" ») selon la langue du poste : on lui demande le nom tel quel.
  // bsdtar (Windows, macOS) ne connaît pas l'option et écrit déjà le nom tel quel.
  let result = execute('tar', ['--quoting-style=literal', '-tf', archiveName], { cwd: workDir });
  if (result.status !== 0) result = execute('tar', ['-tf', archiveName], { cwd: workDir });
  if (result.status !== 0) throw stepFailure("lecture de l'archive des photos", result);
  const names = result.stdout
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line !== '');
  if (names.some((name) => !isSafeArchiveMember(name))) {
    throw new Error("Archive refusée : son contenu n'est pas celui d'une sauvegarde de photos (fichier inattendu ou chemin dangereux).");
  }
  if (!names.map((name) => name.replace(/^\.\//, '')).includes(PHOTOS_MANIFEST_FILE)) {
    throw new Error('Archive incomplète : le manifeste des photos est absent.');
  }
  return names;
}

export function extractPhotosArchive(workDir, archiveName = 'archive.tar') {
  listPhotosArchive(workDir, archiveName);
  const result = execute('tar', ['-xf', archiveName], { cwd: workDir });
  if (result.status !== 0) throw stepFailure("extraction de l'archive des photos", result);
}
