import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export type HeadingLevel = 1 | 2 | 3;

// Échelle typographique fixe de la charte : h1 et h2 en vert 800, h3 en texte principal.
const styles: Record<HeadingLevel, string> = {
  1: 'text-2xl font-bold leading-tight text-green-800 md:text-4xl',
  2: 'text-xl font-semibold leading-snug text-green-800 md:text-2xl',
  3: 'text-lg font-semibold text-ink',
};

export type HeadingProps = ComponentProps<'h1'> & {
  /** Niveau visuel et sémantique. Une seule balise h1 par page. */
  level: HeadingLevel;
  /** Balise réellement rendue, si elle doit différer du niveau visuel (par exemple un h2 stylé comme un h3). */
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
};

export function Heading({ level, as, className, ...rest }: HeadingProps) {
  const Tag = as ?? (`h${level}` as const);
  return <Tag className={cn(styles[level], className)} {...rest} />;
}
