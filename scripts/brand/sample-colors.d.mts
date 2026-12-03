export const DEFAULT_IMAGE: string;
/** Positions relevées dans chaque famille, du plus foncé au plus clair. */
export const POSITIONS: number[];

export type Family = { count: number; colors: string[] };

/** Couleurs mesurées dans le logo, par famille de teinte. */
export function sampleColors(imagePath?: string): Promise<{ green: Family; gold: Family }>;
