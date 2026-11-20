import { useId } from 'react';
import type { IconName } from './icon-data';

/** Classes communes aux champs de saisie : 48 px de haut, bordure de 2 px à contraste d'au moins 3:1. */
export const controlClasses =
  'min-h-12 w-full rounded-lg border-2 border-field bg-white px-4 py-3 text-base text-ink placeholder:text-ink-muted disabled:cursor-not-allowed disabled:bg-surface disabled:text-ink-muted';

/** Bordure d'un champ en erreur : l'erreur est aussi dite par une icône et un message. */
export const invalidClasses = 'border-error-text';

/** Propriétés communes aux champs étiquetés. */
export type FieldProps = {
  /** Libellé visible du champ, déjà traduit. */
  label: string;
  /** Aide courte sous le libellé. */
  hint?: string;
  /** Message d'erreur : il est lié au champ (aria-describedby) et signalé par une icône. */
  error?: string;
};

/** Propriétés d'un champ qui peut porter un pictogramme devant son libellé (champs de saisie de texte). */
export type IconFieldProps = FieldProps & {
  /** Pictogramme placé avant le libellé : l'interface reste compréhensible sans savoir lire. */
  icon?: IconName;
};

/**
 * Identifiants liés d'un champ : le libellé désigne le champ (htmlFor), l'aide et l'erreur le décrivent
 * (aria-describedby).
 */
export function useFieldIds(
  id: string | undefined,
  { hint, error }: Pick<FieldProps, 'hint' | 'error'>,
) {
  const generated = useId();
  const control = id ?? generated;
  const hintId = hint ? `${control}-hint` : undefined;
  const errorId = error ? `${control}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return { control, hintId, errorId, describedBy };
}
