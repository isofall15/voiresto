import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/** Libellé d'un champ. Il doit désigner son champ avec htmlFor (ou l'entourer). */
export function Label({ className, ...rest }: ComponentProps<'label'>) {
  // eslint-disable-next-line jsx-a11y/label-has-associated-control -- le champ est désigné par htmlFor, fourni par l'appelant
  return <label className={cn('block text-sm font-bold text-ink', className)} {...rest} />;
}
