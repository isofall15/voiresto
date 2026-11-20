import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { Icon } from './Icon';
import type { IconName } from './icon-data';

export type LabelProps = ComponentProps<'label'> & {
  /** Pictogramme placé avant le texte : il aide à reconnaître le champ sans lire (décoratif, masqué aux lecteurs d'écran). */
  icon?: IconName;
};

/** Libellé d'un champ. Il doit désigner son champ avec htmlFor (ou l'entourer). */
export function Label({ icon, className, children, ...rest }: LabelProps) {
  return (
    <label
      className={cn(
        'block text-sm font-bold text-ink',
        icon && 'flex items-center gap-2',
        className,
      )}
      {...rest}
    >
      {icon ? <Icon name={icon} size="md" className="text-green-700" /> : null}
      {children}
    </label>
  );
}
