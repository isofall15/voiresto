import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/**
 * Espace réservé pendant un chargement. Décoratif : masqué aux lecteurs d'écran (la page annonce son
 * chargement par ailleurs). La pulsation est supprimée si l'utilisateur réduit les animations.
 * La taille vient des classes passées par l'appelant (par exemple « h-4 w-3/4 »).
 */
export function Skeleton({ className, ...rest }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded-lg bg-line motion-reduce:animate-none', className)}
      {...rest}
    />
  );
}
