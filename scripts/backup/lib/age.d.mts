// Types de scripts/backup/lib/age.mjs, pour les tests écrits en TypeScript.
export function isPublicRecipient(value: unknown): boolean;
export function assertPublicRecipient(value: unknown): void;
export function ageVersion(): string | null;
export function encryptFile(input: { input: string; output: string; recipient: string }): void;
export function decryptFile(input: { input: string; output: string; identityFile: string }): void;
export function generateIdentity(input: { output: string }): string;
