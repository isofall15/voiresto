import type { NextConfig } from 'next';

type RemotePattern = NonNullable<NonNullable<NextConfig['images']>['remotePatterns']>[number];

/**
 * Liste blanche des images distantes : uniquement le stockage public de notre projet Supabase
 * (chemin /storage/v1/object/public/). Sans URL valide en HTTPS, aucune image distante n'est autorisée.
 * Utilisée par next.config.ts pour next/image (donc par le composant AppImage).
 */
export function supabaseImagePatterns(supabaseUrl: string | undefined): RemotePattern[] {
  if (!supabaseUrl) return [];

  let url: URL;
  try {
    url = new URL(supabaseUrl);
  } catch {
    return [];
  }
  if (url.protocol !== 'https:') return [];

  return [{ protocol: 'https', hostname: url.hostname, pathname: '/storage/v1/object/public/**' }];
}
