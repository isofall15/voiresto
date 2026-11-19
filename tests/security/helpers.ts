import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Racine du dépôt. */
export const root = fileURLToPath(new URL('../../', import.meta.url));

/** Fichiers de marque qui ne doivent jamais être servis (charte et sources du logo). */
export const brandImagePath = join(root, 'docs', 'brand', 'charte-graphique.jpg');
export const brandSourceDir = join(root, 'docs', 'brand', 'source');

/** Liste récursivement tous les fichiers d'un dossier (sans suivre les liens symboliques). */
export function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

export type BrandFile = { path: string; name: string; size: number; sha256: string };

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Empreintes de l'image de la charte et de tous les fichiers sources du logo. */
export function collectBrandFiles(): BrandFile[] {
  const paths = [brandImagePath, ...listFiles(brandSourceDir)];
  return paths
    .filter((path) => existsSync(path))
    .map((path) => ({
      path,
      name: basename(path),
      size: statSync(path).size,
      sha256: sha256(path),
    }));
}

/**
 * Cherche dans un dossier tout fichier identique (par nom ou par contenu) à un fichier de marque.
 * Le contenu n'est comparé que lorsque la taille correspond, pour rester rapide.
 */
export function findBrandLeaks(dir: string, brandFiles: BrandFile[]): string[] {
  const names = new Set(brandFiles.map((file) => file.name.toLowerCase()));
  const sizes = new Set(brandFiles.map((file) => file.size));
  const hashes = new Set(brandFiles.map((file) => file.sha256));
  const leaks: string[] = [];

  for (const file of listFiles(dir)) {
    const sameName = names.has(basename(file).toLowerCase());
    const sameContent = sizes.has(statSync(file).size) && hashes.has(sha256(file));
    if (sameName || sameContent) leaks.push(relative(root, file));
  }
  return leaks;
}
