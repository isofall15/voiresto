// Types de scripts/backup/lib/photos.mjs, pour les tests écrits en TypeScript.
export const PHOTOS_DIR: string;
export const PHOTOS_MANIFEST_FILE: string;
export const PHOTOS_MANIFEST_FORMAT: number;

export type StorageConfig = { endpoint: string; region: string; accessKeyId: string; secretAccessKey: string };
export type BucketTotals = { files: number; bytes: number };
export type PhotoFile = { bucket: string; path: string; bytes: number; sha256: string };
export type PhotosManifest = {
  format: number;
  createdAt: string;
  source: Record<string, unknown>;
  buckets: Record<string, BucketTotals>;
  totalFiles: number;
  totalBytes: number;
  files: PhotoFile[];
};

export const MAX_UPLOAD_BYTES: number;
export function assertUploadable(bytes: number): void;
export function assertSafeBucketName(name: string): void;
export function assertSafeObjectKey(key: string): void;
export function validateStorage(storage: Partial<StorageConfig>): void;
export function storageFromEnv(env: Readonly<Record<string, string | undefined>>, prefix: string): StorageConfig | null;
export function storageEnv(storage: StorageConfig): Record<string, string>;
export function listBucketsArgs(storage: StorageConfig): string[];
export function syncDownArgs(storage: StorageConfig, bucket: string, directory: string): string[];
export function syncUpArgs(storage: StorageConfig, directory: string, bucket: string): string[];
export function summaryArgs(storage: StorageConfig, bucket: string): string[];
export function parseBucketList(stdout: string): string[];
export function parseSummary(stdout: string): BucketTotals;
export function buildPhotosManifest(input: {
  createdAt: Date;
  files: PhotoFile[];
  source?: Record<string, unknown>;
  buckets?: string[];
}): PhotosManifest;
export function parsePhotosManifest(text: string): PhotosManifest;
export function diffBuckets(
  expected: Record<string, BucketTotals>,
  actual: Record<string, BucketTotals>,
): { bucket: string; expected: BucketTotals; actual: BucketTotals | null }[];
export function awsVersion(): string | null;
export function assertAws(): void;
export function runAws(storage: StorageConfig, args: string[], step: string): { status: number; stdout: string; stderr: string };
export function listBuckets(storage: StorageConfig): string[];
export function bucketSummary(storage: StorageConfig, bucket: string): BucketTotals;
export function downloadBucket(storage: StorageConfig, bucket: string, directory: string): void;
export function uploadBucket(storage: StorageConfig, directory: string, bucket: string): void;
export function sha256OfFile(file: string): Promise<string>;
export function hashTree(objectsDir: string): Promise<PhotoFile[]>;
