import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { FieldError } from './FieldError';
import { controlClasses, invalidClasses, useFieldIds, type IconFieldProps } from './field-utils';
import { Label } from './Label';
import { Text } from './Text';

export type InputProps = ComponentProps<'input'> & IconFieldProps;

/** Champ de saisie étiqueté, avec aide et erreur liées au champ. */
export function Input({ label, hint, error, icon, id, className, ...rest }: InputProps) {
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
      <input
        id={ids.control}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        className={cn(controlClasses, error && invalidClasses, className)}
        {...rest}
      />
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
