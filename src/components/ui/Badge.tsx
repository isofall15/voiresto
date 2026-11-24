import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { Icon } from './Icon';
import type { IconName } from './icon-data';

export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'sponsored' | 'neutral';

// Pastille de statut : fond clair de la teinte sémantique, texte foncé, bordure et icône distincte
// (coche, triangle, croix, « i »). La couleur n'est jamais seule à porter le sens.
const tones: Record<BadgeTone, { classes: string; icon?: IconName }> = {
  success: { classes: 'border-success-border bg-success-bg text-success-text', icon: 'success' },
  warning: { classes: 'border-warning-border bg-warning-bg text-warning-text', icon: 'alert' },
  error: { classes: 'border-error-border bg-error-bg text-error-text', icon: 'error' },
  info: { classes: 'border-info-border bg-info-bg text-info-text', icon: 'info' },
  // Badge « Sponsorisé » : fond or 100, bordure or 400, texte or 900 (seule nuance dorée pour du texte).
  sponsored: { classes: 'border-gold-400 bg-gold-100 text-gold-900' },
  // État sans connotation (par exemple « Fermé pour le moment ») : fond neutre, texte principal ; le pictogramme est fourni par l'appelant.
  neutral: { classes: 'border-line bg-surface text-ink' },
};

export type BadgeProps = ComponentProps<'span'> & {
  tone: BadgeTone;
  /** Pictogramme propre à ce badge (par exemple un statut qui a le sien) ; à défaut, celui de la teinte. */
  icon?: IconName;
};

export function Badge({ tone, icon: iconOverride, className, children, ...rest }: BadgeProps) {
  const { classes, icon: toneIcon } = tones[tone];
  const icon = iconOverride ?? toneIcon;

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
