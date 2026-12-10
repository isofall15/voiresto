import { describe, expect, it } from 'vitest';
import {
  backupFileName,
  parseBackupFileName,
  parseReleaseTag,
  parseStamp,
  releaseTagFor,
  RETENTION,
  selectBackupsToDelete,
  selectBackupsToKeep,
  stampOf,
  type BackupItem,
} from '../backup/lib/retention.mjs';

const at = (iso: string) => new Date(iso);
const item = (iso: string): BackupItem => ({ id: stampOf(at(iso)), date: at(iso) });

/** Une sauvegarde par jour à 02:00 UTC, du premier au dernier jour inclus. */
function daily(from: string, to: string): BackupItem[] {
  const items: BackupItem[] = [];
  for (let day = at(`${from}T02:00:00Z`); day <= at(`${to}T02:00:00Z`); day = new Date(day.getTime() + 86_400_000)) {
    items.push(item(day.toISOString()));
  }
  return items;
}

const kept = (items: BackupItem[], policy = RETENTION) =>
  [...selectBackupsToKeep(items, policy)].map((id) => parseStamp(id)!.toISOString().slice(0, 10)).sort();

describe('noms de sauvegarde', () => {
  it('forme un nom et une étiquette horodatés en UTC, et les relit à l’identique', () => {
    const date = at('2026-12-10T02:17:05Z');

    expect(backupFileName(date)).toBe('voiresto-20261210T021705Z.tar.age');
    expect(releaseTagFor(date)).toBe('backup-20261210T021705Z');
    expect(parseBackupFileName(backupFileName(date))?.toISOString()).toBe(date.toISOString());
    expect(parseReleaseTag(releaseTagFor(date))?.toISOString()).toBe(date.toISOString());
  });

  it.each([
    'voiresto-20261310T021705Z.tar.age', // mois 13
    'voiresto-20261232T021705Z.tar.age', // jour 32
    'voiresto-20261210T251705Z.tar.age', // heure 25
    'voiresto-20260230T021705Z.tar.age', // 30 février
    'voiresto-20261210T021705.tar.age', // sans Z
    'sauvegarde-20261210T021705Z.tar.age',
    'voiresto-20261210T021705Z.tar',
    'voiresto-20261210T021705Z.tar.age.sig',
  ])('refuse le nom « %s »', (name) => {
    expect(parseBackupFileName(name)).toBeNull();
  });

  it('ne prend pas une release quelconque pour une sauvegarde', () => {
    expect(parseReleaseTag('v1.0.0')).toBeNull();
    expect(parseReleaseTag('backup-latest')).toBeNull();
    expect(parseReleaseTag('backup-20261210')).toBeNull();
  });
});

describe('rotation : 7 jours, 4 semaines, 12 mois', () => {
  it('conserve la dernière sauvegarde de chaque jour, semaine et mois, et supprime le reste', () => {
    // 1er octobre → 10 décembre 2026 (un jeudi) : une sauvegarde par jour.
    const items = daily('2026-10-01', '2026-12-10');

    expect(kept(items)).toEqual([
      '2026-10-31', // dernière de octobre
      '2026-11-22', // dernière de la semaine du 16 novembre
      '2026-11-29', // dernière de la semaine du 23 novembre
      '2026-11-30', // dernière de novembre
      '2026-12-04',
      '2026-12-05',
      '2026-12-06', // dimanche : dernière de la semaine du 30 novembre
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
    ]);
  });

  it('garde la dernière sauvegarde d’un jour qui en compte plusieurs', () => {
    const items = [item('2026-12-10T01:00:00Z'), item('2026-12-10T13:00:00Z'), item('2026-12-10T23:00:00Z')];

    // Un seul identifiant est conservé : la dernière sauvegarde du jour (toutes tombent le même jour).
    expect(selectBackupsToKeep(items).size).toBe(1);
    expect(selectBackupsToKeep(items).has(stampOf(at('2026-12-10T23:00:00Z')))).toBe(true);
    expect(kept(items)).toEqual(['2026-12-10']);
  });

  it('supprime les sauvegardes intermédiaires d’un même jour', () => {
    const items = [item('2026-12-10T01:00:00Z'), item('2026-12-10T13:00:00Z'), item('2026-12-10T23:00:00Z')];
    const removed = selectBackupsToDelete(items);

    // Il reste la dernière du jour ; les deux autres ne sont dans aucune fenêtre en propre.
    expect(removed.sort()).toEqual([stampOf(at('2026-12-10T01:00:00Z')), stampOf(at('2026-12-10T13:00:00Z'))].sort());
  });

  it('ne supprime rien quand tout est dans la fenêtre', () => {
    expect(selectBackupsToDelete(daily('2026-12-04', '2026-12-10'))).toEqual([]);
  });

  it('ne supprime jamais la sauvegarde la plus récente, même avec une politique vide', () => {
    const items = daily('2026-12-01', '2026-12-10');

    expect(kept(items, { daily: 0, weekly: 0, monthly: 0 })).toEqual(['2026-12-10']);
  });

  it('ne dépend pas de l’horloge : si la sauvegarde s’arrête, l’historique reste intact', () => {
    // Dernière sauvegarde le 1er novembre : la rotation part de CETTE date, pas de « maintenant ».
    const items = [...daily('2026-10-23', '2026-11-01'), item('2026-09-30T02:00:00Z'), item('2026-08-31T02:00:00Z')];
    const keptDays = kept(items);

    expect(keptDays).toContain('2026-11-01');
    expect(keptDays).toContain('2026-09-30');
    expect(keptDays).toContain('2026-08-31');
    // Les 7 derniers jours sont tous là.
    for (const day of ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']) {
      expect(keptDays).toContain(day);
    }
  });

  it('retient une sauvegarde par mois sur douze mois (le mois courant compris), pas au-delà', () => {
    const monthEnds = [
      '2025-11-30', // hors fenêtre
      '2025-12-31', // hors fenêtre : décembre 2026 + 11 mois précédents = janvier à décembre 2026
      '2026-01-31',
      '2026-06-30',
      '2026-11-30',
      '2026-12-10',
    ].map((day) => item(`${day}T02:00:00Z`));
    const removed = selectBackupsToDelete(monthEnds).map((id) => parseStamp(id)!.toISOString().slice(0, 10));

    expect(removed.sort()).toEqual(['2025-11-30', '2025-12-31']);
  });

  it('gère le changement d’année et les mois de longueurs différentes', () => {
    const items = [item('2027-03-31T02:00:00Z'), item('2027-02-28T02:00:00Z'), item('2027-01-31T02:00:00Z'), item('2026-12-31T02:00:00Z')];

    expect(selectBackupsToDelete(items)).toEqual([]);
  });

  it('retourne un ensemble vide pour une liste vide', () => {
    expect(selectBackupsToKeep([])).toEqual(new Set());
    expect(selectBackupsToDelete([])).toEqual([]);
  });
});
