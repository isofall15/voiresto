import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { Icon } from './Icon';
import type { IconName } from './icon-data';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'whatsapp';

// Cible tactile de 48 px au moins (min-h-12). Texte en gras, aucun texte doré.
const base =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-5 py-3 text-base font-bold transition-colors motion-reduce:transition-none';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-green-700 text-white hover:bg-green-800 active:bg-green-900',
  // Bouton d'accent : un seul par écran au maximum.
  secondary: 'bg-gold-400 text-green-950 hover:bg-gold-300 active:bg-gold-500',
  outline:
    'border-2 border-green-700 bg-transparent text-green-700 hover:bg-green-50 active:bg-green-100',
  danger: 'bg-danger text-white hover:bg-danger-hover active:bg-danger-active',
  // Même vert que le bouton primaire : aucun autre vert que celui de la marque.
  whatsapp: 'bg-green-700 text-white hover:bg-green-800 active:bg-green-900',
};

const disabledClasses =
  'disabled:cursor-not-allowed disabled:border-line disabled:bg-line disabled:text-ink-muted aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:bg-line aria-disabled:text-ink-muted';

type StyleOptions = {
  variant?: ButtonVariant;
  fullWidth?: boolean;
  className?: string;
};

/** Classes d'un bouton : réutilisées par Button et ButtonLink pour un rendu identique. */
export function buttonClasses({
  variant = 'primary',
  fullWidth = false,
  className,
}: StyleOptions = {}) {
  return cn(base, variants[variant], disabledClasses, fullWidth && 'w-full', className);
}

const defaultIcons: Partial<Record<ButtonVariant, IconName>> = { whatsapp: 'whatsapp' };

export type ButtonProps = ComponentProps<'button'> &
  StyleOptions & {
    /** Pictogramme placé avant le texte (le bouton WhatsApp reçoit le sien automatiquement). */
    icon?: IconName;
    /** Affiche un indicateur de chargement et désactive le bouton. */
    loading?: boolean;
    /** Libellé du chargement lu par les lecteurs d'écran, déjà traduit. */
    loadingLabel?: string;
  };

export function Button({
  variant = 'primary',
  fullWidth,
  icon,
  loading = false,
  loadingLabel,
  type = 'button',
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  const iconName = icon ?? defaultIcons[variant];

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, fullWidth, className })}
      {...rest}
    >
      {loading ? (
        <Spinner label={loadingLabel ?? ''} />
      ) : iconName ? (
        <Icon name={iconName} />
      ) : null}
      {children}
    </button>
  );
}

export type ButtonLinkProps = ComponentProps<'a'> &
  StyleOptions & {
    icon?: IconName;
  };

/** Lien qui a l'apparence d'un bouton (par exemple le contact WhatsApp d'un restaurant). */
export function ButtonLink({
  variant = 'primary',
  fullWidth,
  icon,
  className,
  children,
  ...rest
}: ButtonLinkProps) {
  const iconName = icon ?? defaultIcons[variant];

  return (
    <a className={buttonClasses({ variant, fullWidth, className })} {...rest}>
      {iconName ? <Icon name={iconName} /> : null}
      {children}
    </a>
  );
}
