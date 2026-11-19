import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { FieldError } from './FieldError';
import { controlClasses, invalidClasses, useFieldIds, type FieldProps } from './field-utils';
import { Label } from './Label';
import { Text } from './Text';

export type TextareaProps = ComponentProps<'textarea'> & FieldProps;

/** Zone de texte étiquetée, avec aide et erreur liées au champ. */
export function Textarea({ label, hint, error, id, className, ...rest }: TextareaProps) {
  const ids = useFieldIds(id, { hint, error });

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={ids.control}>{label}</Label>
      {hint ? (
        <Text tone="muted" id={ids.hintId}>
          {hint}
        </Text>
      ) : null}
      <textarea
        id={ids.control}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        className={cn(controlClasses, 'min-h-32', error && invalidClasses, className)}
        {...rest}
      />
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
