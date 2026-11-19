import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { Icon } from './Icon';

/** Message d'erreur d'un champ : texte foncé et icône de croix, jamais la couleur seule. */
export function FieldError({ className, children, ...rest }: ComponentProps<'p'>) {
  return (
    <p
      role="alert"
      className={cn('flex items-start gap-2 text-sm font-bold text-error-text', className)}
      {...rest}
    >
      <Icon name="error" size="sm" className="mt-0.5" />
      <span>{children}</span>
    </p>
  );
}
