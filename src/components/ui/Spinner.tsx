import { cn } from '@/lib/utils/cn';
import { Icon, type IconSize } from './Icon';

export type SpinnerProps = {
  /** Libellé lu par les lecteurs d'écran, déjà traduit (par exemple « Chargement »). */
  label: string;
  size?: IconSize;
  className?: string;
};

/** Indicateur de chargement. La rotation est supprimée si l'utilisateur réduit les animations. */
export function Spinner({ label, size = 'md', className }: SpinnerProps) {
  return (
    <span role="status" className={cn('inline-flex items-center', className)}>
      <Icon name="spinner" size={size} className="animate-spin motion-reduce:animate-none" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
