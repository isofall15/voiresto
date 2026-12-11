// Types de scripts/backup/lib/retention.mjs, pour les tests écrits en TypeScript.
export const BACKUP_PREFIX: string;
export const BACKUP_SUFFIX: string;
export const RELEASE_TAG_PREFIX: string;
export const RETENTION: Readonly<{ daily: number; weekly: number; monthly: number }>;
export type RetentionPolicy = { daily: number; weekly: number; monthly: number };
export type BackupItem = { id: string; date: Date };
export function stampOf(date: Date): string;
export function parseStamp(stamp: string): Date | null;
export function backupFileName(date: Date): string;
export function parseBackupFileName(name: string): Date | null;
export const PHOTOS_PREFIX: string;
export function photosFileName(date: Date): string;
export function parsePhotosFileName(name: string): Date | null;
export function photosFileNameFor(databaseFileName: string): string | null;
export function releaseTagFor(date: Date): string;
export function parseReleaseTag(tag: string): Date | null;
export function selectBackupsToKeep(items: BackupItem[], policy?: RetentionPolicy): Set<string>;
export function selectBackupsToDelete(items: BackupItem[], policy?: RetentionPolicy): string[];
