import { cn } from '@/lib/utils/cn';
import { Button } from './Button';
import { Heading } from './Heading';
import { Icon } from './Icon';
import { Text } from './Text';

export type OfflineStateProps = {
  /** Titre déjà traduit (par exemple « Vous êtes hors connexion »). */
  title: string;
  /** Phrase d'aide déjà traduite. */
  hint: string;
  /** Libellé du bouton de reprise déjà traduit. */
  retryLabel: string;
  onRetry: () => void;
  className?: string;
};

/**
 * État « hors connexion » d'une zone de la page (résultats d'une recherche, liste de restaurants) : pictogramme universel, phrase
 * courte et bouton de reprise. C'est le point d'accroche de l'application installable (prompt 25), qui y rattachera le bandeau
 * global, la page `/offline` et les données enregistrées ; aucun texte n'est écrit ici, tout est transmis déjà traduit.
 */
export function OfflineState({ title, hint, retryLabel, onRetry, className }: OfflineStateProps) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col items-center gap-3 rounded-xl border border-line bg-surface p-6 text-center',
        className,
      )}
    >
      <Icon name="wifiOff" size="xl" className="size-16 text-green-700" />
      <Heading level={3}>{title}</Heading>
      <Text tone="muted">{hint}</Text>
      <Button variant="outline" onClick={onRetry}>
        {retryLabel}
      </Button>
    </div>
  );
}
