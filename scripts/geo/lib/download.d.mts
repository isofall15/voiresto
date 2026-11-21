// Types de scripts/geo/lib/download.mjs, pour les tests écrits en TypeScript.
export const ALLOWED_HOSTS: Set<string>;
export function sha256(buffer: Buffer): string;
export function assertAllowedUrl(url: string): URL;
export function fetchVerified(options: {
  url: string;
  sha256: string | undefined;
  cacheDirectory: string;
  fileName: string;
}): Promise<Buffer>;
