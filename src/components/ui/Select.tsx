import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { FieldError } from './FieldError';
import { controlClasses, invalidClasses, useFieldIds, type FieldProps } from './field-utils';
import { Icon } from './Icon';
import { Label } from './Label';
import { Text } from './Text';

export type SelectProps = ComponentProps<'select'> & FieldProps;

/** Liste déroulante native (la plus accessible et la plus légère), étiquetée. */
export function Select({ label, hint, error, id, className, children, ...rest }: SelectProps) {
  const ids = useFieldIds(id, { hint, error });

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={ids.control}>{label}</Label>
      {hint ? (
        <Text tone="muted" id={ids.hintId}>
          {hint}
        </Text>
      ) : null}
      <div className="relative">
        <select
          id={ids.control}
          aria-invalid={error ? true : undefined}
          aria-describedby={ids.describedBy}
          className={cn(
            controlClasses,
            'appearance-none pe-12',
            error && invalidClasses,
            className,
          )}
          {...rest}
        >
          {children}
        </select>
        <Icon
          name="chevronDown"
          className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-ink-muted"
        />
      </div>
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
