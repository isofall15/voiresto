import Image from 'next/image';
import { cn } from '@/lib/utils/cn';
import { BRAND_NAME } from './brand';
import horizontalLogo from './assets/logo-horizontal.webp';
import fullLogo from './assets/logo-full.webp';
import iconLogo from './assets/logo-icon.webp';
import whiteLogo from './assets/logo-white.webp';

const assets = {
  /** Logo complet : dessin (Afrique, repère, cloche) et nom « Voiresto », sans les slogans. */
  full: fullLogo,
  /** Dessin seul : Afrique, repère et cloche. */
  icon: iconLogo,
  /** Dessin et nom côte à côte (en-tête). */
  horizontal: horizontalLogo,
  /** Monochrome blanc, transparent, pour les fonds foncés (pied de page). */
  white: whiteLogo,
} as const;

// Hauteurs autorisées : au moins 32 px (h-8). La largeur suit toujours (w-auto) : le logo n'est jamais
// déformé ni étiré. Les classes sont écrites en entier pour que Tailwind les détecte.
const heights = {
  sm: 'h-8',
  md: 'h-10',
  lg: 'h-16',
  xl: 'h-32',
} as const;

export type LogoVariant = keyof typeof assets;
export type LogoSize = keyof typeof heights;

export type LogoProps = {
  variant?: LogoVariant;
  size?: LogoSize;
  /** Image de la première vue : chargée tout de suite. */
  priority?: boolean;
  className?: string;
};

/**
 * Le logo de Voiresto est toujours rendu par ce composant. Il n'est jamais recoloré ni déformé, et il
 * n'est pas inversé en arabe (le nom, en caractères latins, garde son sens). Les dimensions du fichier
 * sont réservées pour éviter tout décalage de mise en page.
 */
export function Logo({
  variant = 'horizontal',
  size = 'md',
  priority = false,
  className,
}: LogoProps) {
  return (
    <Image
      src={assets[variant]}
      alt={BRAND_NAME}
      priority={priority}
      // Les variantes sont déjà optimisées (WebP de quelques Ko) : on les sert telles quelles.
      unoptimized
      className={cn(heights[size], 'w-auto max-w-none', className)}
    />
  );
}
