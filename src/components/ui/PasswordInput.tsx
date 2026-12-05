'use client';

import { useState, type ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { FieldError } from './FieldError';
import { controlClasses, invalidClasses, useFieldIds, type IconFieldProps } from './field-utils';
import { Icon } from './Icon';
import { Label } from './Label';
import { Text } from './Text';

export type PasswordInputProps = Omit<ComponentProps<'input'>, 'type'> &
  IconFieldProps & {
    /** Libellé du bouton quand le mot de passe est masqué (« Afficher le mot de passe »). */
    showLabel: string;
    /** Libellé du bouton quand le mot de passe est visible (« Masquer le mot de passe »). */
    hideLabel: string;
  };

/** Champ de mot de passe avec un bouton pour afficher ou masquer la saisie. */
export function PasswordInput({
  label,
  hint,
  error,
  icon,
  id,
  showLabel,
  hideLabel,
  className,
  ...rest
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const hydrated = useIsHydrated();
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
      {/* Un mot de passe s'écrit de gauche à droite : le champ et son bouton gardent ce sens en arabe. */}
      <div className="relative" dir="ltr">
        <input
          id={ids.control}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={ids.describedBy}
          className={cn(controlClasses, 'pe-14', error && invalidClasses, className)}
          {...rest}
        />
        <button
          type="button"
          disabled={!hydrated}
          aria-label={visible ? hideLabel : showLabel}
          onClick={() => setVisible((value) => !value)}
          className="absolute inset-y-0 end-0 flex min-w-12 items-center justify-center rounded-lg text-ink-muted hover:text-ink"
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} />
        </button>
      </div>
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
