/**
 * Noms et rotation des sauvegardes (docs/runbooks/restauration.md, section « Conservation »).
 *
 * Politique : on garde la DERNIÈRE sauvegarde de chacun des 7 derniers jours, de chacune des 4 dernières semaines
 * (lundi à dimanche, UTC) et de chacun des 12 derniers mois ; tout le reste est supprimé.
 *
 * Deux garanties de sûreté, testées :
 *  - les fenêtres partent de la sauvegarde la PLUS RÉCENTE et non de l'horloge : si la sauvegarde cesse de
 *    fonctionner, la rotation ne grignote jamais l'historique existant ;
 *  - la plus récente est toujours conservée, et un nom qui ne ressemble pas à une sauvegarde n'est jamais touché.
 *
 * Module pur, sans entrée-sortie.
 */

export const BACKUP_PREFIX = 'voiresto-';
export const BACKUP_SUFFIX = '.tar.age';
export const RELEASE_TAG_PREFIX = 'backup-';

/** Durées de conservation par défaut (nombre de jours, de semaines et de mois conservés). */
export const RETENTION = Object.freeze({ daily: 7, weekly: 4, monthly: 12 });

const STAMP = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;

/** Horodatage compact en UTC : 20261210T021700Z. */
export function stampOf(date) {
  const iso = date.toISOString(); // 2026-12-10T02:17:00.000Z
  return `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
}

/** Date d'un horodatage compact, ou null s'il est invalide (jour ou heure impossible compris). */
export function parseStamp(stamp) {
  const match = STAMP.exec(stamp);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return stampOf(date) === stamp ? date : null;
}

export function backupFileName(date) {
  return `${BACKUP_PREFIX}${stampOf(date)}${BACKUP_SUFFIX}`;
}

/** Date d'un nom de fichier de sauvegarde, ou null. */
export function parseBackupFileName(name) {
  if (!name.startsWith(BACKUP_PREFIX) || !name.endsWith(BACKUP_SUFFIX)) return null;
  return parseStamp(name.slice(BACKUP_PREFIX.length, name.length - BACKUP_SUFFIX.length));
}

/**
 * Fichier des PHOTOS (compartiments de stockage), chiffré comme la sauvegarde de la base. Il porte le MÊME horodatage que la sauvegarde
 * de la base du même jour : il est joint à la même release, donc suit la même rotation sans qu'elle ait à le connaître.
 */
export const PHOTOS_PREFIX = 'photos-';

export function photosFileName(date) {
  return `${PHOTOS_PREFIX}${stampOf(date)}${BACKUP_SUFFIX}`;
}

/** Date d'un nom de fichier de photos, ou null. */
export function parsePhotosFileName(name) {
  if (!name.startsWith(PHOTOS_PREFIX) || !name.endsWith(BACKUP_SUFFIX)) return null;
  return parseStamp(name.slice(PHOTOS_PREFIX.length, name.length - BACKUP_SUFFIX.length));
}

/** Nom du fichier de photos qui accompagne un fichier de sauvegarde de la base (même horodatage), ou null. */
export function photosFileNameFor(databaseFileName) {
  const date = parseBackupFileName(databaseFileName);
  return date === null ? null : photosFileName(date);
}

export function releaseTagFor(date) {
  return `${RELEASE_TAG_PREFIX}${stampOf(date)}`;
}

/** Date d'une étiquette de release de sauvegarde, ou null. */
export function parseReleaseTag(tag) {
  if (!tag.startsWith(RELEASE_TAG_PREFIX)) return null;
  return parseStamp(tag.slice(RELEASE_TAG_PREFIX.length));
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

function monthKey(date) {
  return date.toISOString().slice(0, 7);
}

/** Lundi 00:00 UTC de la semaine de la date, en clé « AAAA-MM-JJ ». */
function weekKey(date) {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  return dayKey(new Date(midnight - sinceMonday * DAY_MS));
}

/** Les `count` clés précédant (et incluant) l'ancre, de la plus récente à la plus ancienne. */
function recentKeys(anchor, count, step) {
  const keys = new Set();
  let cursor = new Date(anchor.getTime());
  for (let index = 0; index < count; index++) {
    keys.add(step.key(cursor));
    cursor = step.previous(cursor);
  }
  return keys;
}

const DAYS = {
  key: dayKey,
  previous: (date) => new Date(date.getTime() - DAY_MS),
};
const WEEKS = {
  key: weekKey,
  previous: (date) => new Date(date.getTime() - 7 * DAY_MS),
};
const MONTHS = {
  key: monthKey,
  // Premier jour du mois précédent (évite les débordements du type 31 → mois de 30 jours).
  previous: (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1)),
};

/**
 * Choisit les sauvegardes à CONSERVER parmi `items` ([{ id, date }]). Retourne l'ensemble des `id` conservés.
 */
export function selectBackupsToKeep(items, policy = RETENTION) {
  const sorted = [...items].sort((a, b) => b.date.getTime() - a.date.getTime());
  const kept = new Set();
  const newest = sorted[0];
  if (!newest) return kept;
  kept.add(newest.id);

  const windows = [
    [recentKeys(newest.date, policy.daily, DAYS), DAYS],
    [recentKeys(newest.date, policy.weekly, WEEKS), WEEKS],
    [recentKeys(newest.date, policy.monthly, MONTHS), MONTHS],
  ];
  for (const [keys, step] of windows) {
    const taken = new Set();
    // `sorted` va du plus récent au plus ancien : la première sauvegarde rencontrée pour une clé est la dernière de la période.
    for (const item of sorted) {
      const key = step.key(item.date);
      if (keys.has(key) && !taken.has(key)) {
        taken.add(key);
        kept.add(item.id);
      }
    }
  }
  return kept;
}

/** Les `id` à supprimer : tout ce qui n'est pas conservé. */
export function selectBackupsToDelete(items, policy = RETENTION) {
  const kept = selectBackupsToKeep(items, policy);
  return items.filter((item) => !kept.has(item.id)).map((item) => item.id);
}
