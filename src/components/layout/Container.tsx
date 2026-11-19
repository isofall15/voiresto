import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/** Conteneur de page : centré, largeur limitée, marges latérales adaptées au mobile (dès 360 px). */
export function Container({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cn('mx-auto w-full max-w-5xl px-4 md:px-6', className)} {...rest} />;
}
