/**
 * Emplacements publicitaires et format des bannières. Module sans dépendance : partagé par le serveur, l'administration et
 * l'affichage public.
 */
export const AD_PLACEMENTS = ['home_bottom', 'search_bottom'] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

export const AD_BUCKET = 'ad-images';

/** Bannière 3 sur 1, légère : 900 × 300 pixels ; la limite du seau est de 512 Kio. */
export const AD_IMAGE = {
  ratio: 3,
  width: 900,
  height: 300,
  minWidth: 300,
  maxWidth: 1200,
  targetBytes: 100 * 1024,
  maxBytes: 512 * 1024,
} as const;

/** Publicité telle que le navigateur d'un visiteur la reçoit : rien d'autre. */
export type PublicAd = { advertiser: string; imageUrl: string; href: string };
