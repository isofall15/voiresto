export type Rgb = [number, number, number];
export type Lab = [number, number, number];

export function hexToRgb(hex: string): Rgb;
export function rgbToHex(rgb: Rgb): string;
export function relativeLuminance(rgb: Rgb): number;
export function contrastRatio(foregroundHex: string, backgroundHex: string): number;
export function rgbToLab(rgb: Rgb): Lab;
export function deltaE2000(lab1: Lab, lab2: Lab): number;
export function deltaE2000Hex(hexA: string, hexB: string): number;
export function parseColorTokens(css: string): Record<string, string>;
