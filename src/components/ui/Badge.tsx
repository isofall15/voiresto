import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { Icon } from './Icon';
import type { IconName } from './icon-data';

export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'sponsored';

// Pastille de statut : fond clair de la teinte sémantique, texte foncé, bordure et icône distincte
// (coche, triangle, croix, « i »). La couleur n'est jamais seule à porter le sens.
const tones: Record<BadgeTone, { classes: string; icon?: IconName }> = {
  success: { classes: 'border-success-border bg-success-bg text-success-text', icon: 'success' },
  warning: { classes: 'border-warning-border bg-warning-bg text-warning-text', icon: 'alert' },
  error: { classes: 'border-error-border bg-error-bg text-error-text', icon: 'error' },
  info: { classes: 'border-info-border bg-info-bg text-info-text', icon: 'info' },
  // Badge « Sponsorisé » : fond or 100, bordure or 400, texte or 900 (seule nuance dorée pour du texte).
  sponsored: { classes: 'border-gold-400 bg-gold-100 text-gold-900' },
};

export type BadgeProps = ComponentProps<'span'> & {
  tone: BadgeTone;
};

export function Badge({ tone, className, children, ...rest }: BadgeProps) {
  const { classes, icon } = tones[tone];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-bold',
        classes,
        className,
      )}
      {...rest}
    >
      {icon ? <Icon name={icon} size="sm" /> : null}
      {children}
    </span>
  );
}
