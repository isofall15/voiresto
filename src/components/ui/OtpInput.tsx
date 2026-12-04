'use client';

import type { ChangeEvent, ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { FieldError } from './FieldError';
import { controlClasses, invalidClasses, useFieldIds, type FieldProps } from './field-utils';
import { Label } from './Label';
import { Text } from './Text';

export type OtpInputProps = Omit<ComponentProps<'input'>, 'type' | 'maxLength' | 'inputMode'> &
  FieldProps & {
    /** Nombre de chiffres du code (six pour la vérification de l'e-mail). */
    length?: number;
  };

/**
 * Saisie d'un code à chiffres. Un seul champ, plutôt qu'une case par chiffre : le collage, la saisie
 * semi-automatique des SMS et des e-mails et les lecteurs d'écran fonctionnent sans effort.
 * Tout caractère qui n'est pas un chiffre est retiré.
 */
export function OtpInput({
  label,
  hint,
  error,
  id,
  length = 6,
  onChange,
  className,
  ...rest
}: OtpInputProps) {
  const ids = useFieldIds(id, { hint, error });

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, length);
    onChange?.(event);
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={ids.control}>{label}</Label>
      {hint ? (
        <Text tone="muted" id={ids.hintId}>
          {hint}
        </Text>
      ) : null}
      <input
        id={ids.control}
        type="text"
        inputMode="numeric"
        dir="ltr"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={length}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        onChange={handleChange}
        className={cn(
          controlClasses,
          'text-center text-2xl font-bold tracking-widest',
          error && invalidClasses,
          className,
        )}
        {...rest}
      />
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
