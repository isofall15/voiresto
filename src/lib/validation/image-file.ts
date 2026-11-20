import { z } from 'zod';

/**
 * Fichiers image. Le type d'un fichier se détermine par sa SIGNATURE BINAIRE (ses premiers octets), jamais par son
 * extension ni par le type déclaré par le navigateur, que l'utilisateur contrôle (docs/security.md, menace M5).
 * Types acceptés : JPEG, PNG et WebP. Le SVG est refusé (il peut contenir du code), de même que le GIF, le HTML et
 * tout exécutable renommé en image.
 *
 * Cette vérification est une première barrière, légère. Le serveur ré-encode ensuite chaque image en WebP
 * (suppression des métadonnées EXIF et de tout contenu parasite), contrôle les dimensions, puis seulement la range
 * dans le stockage ; le seau applique en plus sa propre limite de type et de poids.
 */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

/** Nombre d'octets nécessaires pour reconnaître chaque signature. */
const SIGNATURE_BYTES = 12;

/** Type réel d'une image d'après ses premiers octets ; `null` si ce n'est ni un JPEG, ni un PNG, ni un WebP. */
export function detectImageType(bytes: Uint8Array): ImageMimeType | null {
  const startsWith = (signature: number[], offset = 0) =>
    bytes.length >= offset + signature.length &&
    signature.every((value, index) => bytes[offset + index] === value);

  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // WebP : « RIFF » + taille sur 4 octets + « WEBP ».
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8))
    return 'image/webp';
  return null;
}

export type ImageCheck =
  | { ok: true; mimeType: ImageMimeType }
  | { ok: false; code: 'empty' | 'too_large' | 'unsupported_type' | 'type_mismatch' };

export type ImageCheckInput = {
  /** Au moins les premiers octets du fichier (12 suffisent pour la signature). */
  head: Uint8Array;
  /** Taille réelle du fichier en octets. */
  size: number;
  /** Type annoncé par le navigateur : s'il contredit la signature, le fichier est refusé. */
  declaredType?: string | undefined;
  maxBytes?: number;
};

/** Contrôle une image à partir de ses premiers octets, de sa taille et du type annoncé. */
export function checkImage(input: ImageCheckInput): ImageCheck {
  if (input.size <= 0) return { ok: false, code: 'empty' };
  if (input.size > (input.maxBytes ?? IMAGE_MAX_BYTES)) return { ok: false, code: 'too_large' };

  const detected = detectImageType(input.head);
  if (!detected) return { ok: false, code: 'unsupported_type' };
  // Le type annoncé doit correspondre à la signature : un exécutable ou un HTML « déguisé » est refusé plus haut,
  // un vrai JPEG annoncé comme PNG l'est ici (comportement suspect).
  if (input.declaredType !== undefined && input.declaredType.toLowerCase() !== detected) {
    return { ok: false, code: 'type_mismatch' };
  }
  return { ok: true, mimeType: detected };
}

/** Contrôle un fichier reçu (File ou Blob) : ne lit que ses premiers octets, pas tout le contenu. */
export async function checkImageFile(
  file: Blob,
  options: { maxBytes?: number } = {},
): Promise<ImageCheck> {
  const head = new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer());
  return checkImage({
    head,
    size: file.size,
    declaredType: file.type || undefined,
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
  });
}

/**
 * Schéma Zod (synchrone) d'une image dont le contenu est déjà en mémoire : tableau d'octets. Chaque échec porte le
 * code du contrôle (`empty`, `too_large`, `unsupported_type`).
 */
export const imageBytesSchema = z.instanceof(Uint8Array).check((context) => {
  const result = checkImage({
    head: context.value.subarray(0, SIGNATURE_BYTES),
    size: context.value.length,
  });
  if (!result.ok) {
    context.issues.push({ code: 'custom', message: result.code, input: context.value });
  }
});

/** Métadonnées annoncées d'un envoi (avant lecture du fichier) : type autorisé et taille bornée. */
export const imageUploadMetadataSchema = z.strictObject({
  declaredType: z.enum(IMAGE_MIME_TYPES),
  size: z.number().int().positive().max(IMAGE_MAX_BYTES),
});
