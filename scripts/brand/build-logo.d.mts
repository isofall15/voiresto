export type Rgba = { data: Buffer; width: number; height: number };
export type Comparison = { sameSize: boolean; meanAbs: number; ratioOver: number };

export const LAYOUT: { wordmarkTop: number; sloganTop: number };
export const SETTINGS: {
  full: { width: number; quality: number; maxBytes: number };
  icon: { height: number; quality: number; maxBytes: number };
  horizontal: {
    height: number;
    wordmarkHeight: number;
    gap: number;
    quality: number;
    maxBytes: number;
  };
  white: { quality: number; alphaQuality: number; maxBytes: number };
};

/** Fichiers à produire : { chemin relatif depuis la racine du dépôt: contenu }. */
export function buildAll(): Promise<Record<string, Buffer>>;
export function decodeRgba(bufferOrPath: Buffer | string): Promise<Rgba>;
export function compareImages(a: Rgba, b: Rgba, threshold?: number): Comparison;
/** Le logo complet tel que la source le donne, à la taille de la variante, sans codage avec perte. */
export function referenceFull(): Promise<Rgba>;
export function fileSize(relativePath: string): number;
export function readFile(relativePath: string): Buffer;
