import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';
import { Icon } from './Icon';
import type { IconName } from './icon-data';

export type AlertTone = 'success' | 'warning' | 'error' | 'info';

const tones: Record<AlertTone, { classes: string; icon: IconName; role: 'alert' | 'status' }> = {
  success: {
    classes: 'border-success-border bg-success-bg text-success-text',
    icon: 'success',
    role: 'status',
  },
  warning: {
    classes: 'border-warning-border bg-warning-bg text-warning-text',
    icon: 'alert',
    role: 'alert',
  },
  error: {
    classes: 'border-error-border bg-error-bg text-error-text',
    icon: 'error',
    role: 'alert',
  },
  info: { classes: 'border-info-border bg-info-bg text-info-text', icon: 'info', role: 'status' },
};

export type AlertProps = Omit<ComponentProps<'div'>, 'title'> & {
  tone: AlertTone;
  /** Titre court, en gras. */
  title?: ReactNode;
};

/** Message d'information, de succès, d'avertissement ou d'erreur : toujours avec une icône. */
export function Alert({ tone, title, className, children, ...rest }: AlertProps) {
  const { classes, icon, role } = tones[tone];

  return (
    <div
      role={role}
      className={cn('flex gap-3 rounded-lg border p-4 text-base', classes, className)}
      {...rest}
    >
      <Icon name={icon} size="lg" className="mt-0.5" />
      <div className="flex flex-col gap-1">
        {title ? <p className="font-bold">{title}</p> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}
