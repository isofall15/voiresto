import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { FieldError } from './FieldError';
import { useFieldIds, type FieldProps } from './field-utils';
import { Text } from './Text';

export type CheckboxProps = Omit<ComponentProps<'input'>, 'type'> & FieldProps;

/** Case à cocher : le libellé entoure la case, toute la ligne (48 px) est cliquable. */
export function Checkbox({ label, hint, error, id, className, ...rest }: CheckboxProps) {
  const ids = useFieldIds(id, { hint, error });

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={ids.control}
        className="flex min-h-12 cursor-pointer items-center gap-3 text-base text-ink"
      >
        <input
          id={ids.control}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={ids.describedBy}
          className={cn('size-6 shrink-0 accent-green-700', className)}
          {...rest}
        />
        <span>{label}</span>
      </label>
      {hint ? (
        <Text tone="muted" id={ids.hintId}>
          {hint}
        </Text>
      ) : null}
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
