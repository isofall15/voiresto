import type { DbClient } from '@/lib/security/identity';
import {
  formatOfPath,
  maxBytesFor,
  verifyPhotoBytes,
  type PhotoErrorCode,
  type PhotoKind,
} from './photo-rules';

/**
 * Contrôle d'un fichier DÉJÀ présent dans un seau de stockage (photos des restaurants, photos des menus) : le serveur ne se fie
 * à rien de ce que le navigateur annonce. Fonctions partagées par l'enregistrement d'une photo de restaurant et d'une photo de menu.
 * Elles reçoivent le client DE L'UTILISATEUR : la RLS du stockage s'applique à chaque lecture et suppression.
 */

export type CheckedFile =
  | { ok: true; size: number; width: number; height: number; type: string }
  | { ok: false; code: PhotoErrorCode };

/** Supprime des fichiers : aucun fichier invalide ne reste dans le stockage. */
export async function removeStoredFiles(
  supabase: DbClient,
  bucket: string,
  paths: readonly string[],
): Promise<void> {
  if (paths.length === 0) return;
  await supabase.storage.from(bucket).remove([...paths]);
}

/** Taille déclarée par le stockage pour un fichier d'un dossier de restaurant ; nulle si le fichier n'existe pas. */
export async function storedFileSize(
  supabase: DbClient,
  bucket: string,
  path: string,
): Promise<number | null> {
  const slash = path.indexOf('/');
  const folder = path.slice(0, slash);
  const name = path.slice(slash + 1);
  const { data, error } = await supabase.storage.from(bucket).list(folder, { search: name, limit: 5 });
  if (error) throw new Error('Lecture du stockage impossible');
  const entry = data.find((item) => item.name === name);
  const size = entry?.metadata?.size;
  return typeof size === 'number' ? size : entry ? 0 : null;
}

/**
 * Contrôle un fichier du stockage : taille (AVANT de le télécharger), puis signature binaire, extension et dimensions. `square`
 * exige une image carrée (photos des menus, ratio 1:1).
 */
export async function checkStoredFile(
  supabase: DbClient,
  bucket: string,
  path: string,
  kind: PhotoKind,
  options: { square?: boolean } = {},
): Promise<CheckedFile> {
  const format = formatOfPath(path);
  if (!format) return { ok: false, code: 'unsupported_type' };

  const size = await storedFileSize(supabase, bucket, path);
  if (size === null) return { ok: false, code: 'missing_file' };
  // Un fichier démesuré n'est jamais téléchargé : il est refusé d'après la taille déclarée par le stockage.
  if (size > maxBytesFor(kind)) return { ok: false, code: 'too_large' };

  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) return { ok: false, code: 'missing_file' };
  const bytes = new Uint8Array(await data.arrayBuffer());

  const verdict = verifyPhotoBytes(bytes, { kind, format, ...(options.square ? { square: true } : {}) });
  if (!verdict.ok) return verdict;
  return {
    ok: true,
    size: verdict.size,
    width: verdict.info.width,
    height: verdict.info.height,
    type: verdict.info.type,
  };
}
