import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { FieldError } from './FieldError';
import { controlClasses, invalidClasses, useFieldIds, type IconFieldProps } from './field-utils';
import { Icon } from './Icon';
import { Label } from './Label';
import { Text } from './Text';

/** Un pays de la liste des indicatifs : `value` l'identifie (code du pays), `label` est le texte affiché. */
export type DialOption = { value: string; label: string };

export type PhoneInputProps = Omit<ComponentProps<'input'>, 'type' | 'inputMode'> &
  IconFieldProps & {
    /** Pays proposés, déjà triés et traduits. Liste vide : seul le champ du numéro est affiché (saisie avec « + »). */
    dialOptions: readonly DialOption[];
    /** Pays choisi (valeur d'une option) ; chaîne vide : aucun. */
    dialValue: string;
    onDialChange: (value: string) => void;
    /** Nom de la liste pour les lecteurs d'écran (« Indicatif du pays »), déjà traduit. */
    dialLabel: string;
    /** Première option, sans valeur (« Indicatif »), déjà traduite. */
    dialPlaceholder: string;
  };

/**
 * Champ de téléphone : une liste déroulante de pays (indicatif) puis le numéro. Sur mobile, les deux contrôles sont l'un sous
 * l'autre, en grand ; dès « sm » ils sont côte à côte. La liste est native (la plus accessible et la plus légère). Le libellé
 * désigne le champ du numéro ; la liste porte son propre nom (`dialLabel`). L'aide et l'erreur décrivent le numéro.
 * En arabe, la liste passe à droite (elle est choisie en premier) et le numéro reste écrit de gauche à droite.
 */
export function PhoneInput({
  label,
  hint,
  error,
  icon,
  id,
  dialOptions,
  dialValue,
  onDialChange,
  dialLabel,
  dialPlaceholder,
  className,
  ...rest
}: PhoneInputProps) {
  const ids = useFieldIds(id, { hint, error });

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={ids.control} {...(icon ? { icon } : {})}>
        {label}
      </Label>
      {hint ? (
        <Text tone="muted" id={ids.hintId}>
          {hint}
        </Text>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        {dialOptions.length > 0 ? (
          <div className="relative sm:w-64 sm:shrink-0">
            <select
              aria-label={dialLabel}
              aria-invalid={error ? true : undefined}
              aria-describedby={ids.describedBy}
              value={dialValue}
              onChange={(event) => onDialChange(event.target.value)}
              className={cn(controlClasses, 'appearance-none pe-12', error && invalidClasses)}
            >
              <option value="">{dialPlaceholder}</option>
              {dialOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <Icon
              name="chevronDown"
              className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-ink-muted"
            />
          </div>
        ) : null}
        <input
          id={ids.control}
          type="tel"
          inputMode="tel"
          dir="ltr"
          aria-invalid={error ? true : undefined}
          aria-describedby={ids.describedBy}
          className={cn(controlClasses, 'min-w-0 sm:flex-1', error && invalidClasses, className)}
          {...rest}
        />
      </div>
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
