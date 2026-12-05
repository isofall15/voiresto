import Image, { type StaticImageData } from 'next/image';
import { cn } from '@/lib/utils/cn';

// Ratios fixes : le cadre réserve sa place avant le chargement, sans décalage de mise en page.
const ratios = {
  card: 'aspect-4/3', // cartes de restaurants
  dish: 'aspect-square', // plats (1:1)
  banner: 'aspect-video', // bannières (16:9)
} as const;

// Un seul rayon pour les images autonomes ; « none » pour une image en tête de carte (la carte rogne).
const radii = {
  lg: 'rounded-lg',
  none: '',
} as const;

export type AppImageRatio = keyof typeof ratios;

type AppImageBase = {
  src: string | StaticImageData;
  ratio: AppImageRatio;
  /** Tailles d'affichage par largeur d'écran, pour ne télécharger que le nécessaire. */
  sizes?: string;
  /** Image principale de la première vue : chargée tout de suite, les autres sont différées. */
  priority?: boolean;
  rounded?: keyof typeof radii;
  /**
   * Image servie telle quelle, sans passer par l'optimiseur de Next.js. Réservé aux adresses SIGNÉES des seaux privés (photos des
   * restaurants) : leur jeton change à chaque affichage, l'optimiseur ne pourrait jamais réutiliser son cache. Ces images sont
   * déjà préparées (WebP, 1 200 px au plus, miniature de 400 px) avant leur envoi.
   */
  unoptimized?: boolean;
  className?: string;
};

// Le texte alternatif est obligatoire. Une image purement décorative doit le déclarer explicitement.
export type AppImageProps = AppImageBase &
  ({ alt: string; decorative?: false } | { decorative: true; alt?: never });

/**
 * Image de l'application, fondée sur next/image : ratio fixe, object-cover, rayon cohérent, espace
 * réservé de couleur neutre, chargement différé par défaut. Seules les images locales et celles du
 * stockage Supabase de Nearesto sont autorisées (liste blanche dans next.config.ts).
 */
export function AppImage({
  src,
  alt,
  decorative,
  ratio,
  sizes = '100vw',
  priority = false,
  rounded = 'lg',
  unoptimized = false,
  className,
}: AppImageProps) {
  if (!decorative && (!alt || alt.trim() === '')) {
    throw new Error(
      'AppImage : le texte alternatif est obligatoire (ou decorative: true pour une image décorative).',
    );
  }

  return (
    <div
      className={cn(
        'relative w-full overflow-hidden bg-surface',
        ratios[ratio],
        radii[rounded],
        className,
      )}
    >
      <Image
        src={src}
        alt={decorative ? '' : (alt ?? '')}
        fill
        sizes={sizes}
        priority={priority}
        // « priority » seul ne demande pas la priorité haute au navigateur (Next.js 16) : sans elle, la photo principale partage
        // le réseau avec tous les scripts, ce qui retarde l'affichage sur une connexion lente.
        fetchPriority={priority ? 'high' : undefined}
        unoptimized={unoptimized}
        className="object-cover"
      />
    </div>
  );
}
