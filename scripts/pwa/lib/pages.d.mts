export function isRendered(meta: { status?: number; headers?: Record<string, string> }): boolean;
export function assetsOf(html: string): string[];
export function prerenderedBase(serverDir: string, pathname: string): string | null;
