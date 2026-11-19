import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export type CardProps = Omit<ComponentProps<'div'>, 'ref'> & {
  as?: 'div' | 'article' | 'section';
};

/**
 * Carte : rayon xl, bordure neutre de 1 px, ombre légère. L'image placée en tête épouse le rayon
 * de la carte, car la carte rogne ses enfants (overflow-hidden).
 */
export function Card({ as: Tag = 'div', className, ...rest }: CardProps) {
  return (
    <Tag
      className={cn('overflow-hidden rounded-xl border border-line bg-white shadow-sm', className)}
      {...rest}
    />
  );
}

/** Contenu d'une carte, avec ses marges intérieures. */
export function CardBody({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-3 p-4', className)} {...rest} />;
}
