import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

const tones = {
  // Paragraphe : 16 px minimum, interligne confortable.
  default: 'text-base leading-relaxed text-ink',
  // Texte secondaire et libellés : jamais sous 14 px.
  muted: 'text-sm text-ink-muted',
} as const;

export type TextProps = ComponentProps<'p'> & {
  tone?: keyof typeof tones;
  as?: 'p' | 'span' | 'div';
};

export function Text({ tone = 'default', as: Tag = 'p', className, ...rest }: TextProps) {
  return <Tag className={cn(tones[tone], className)} {...rest} />;
}
