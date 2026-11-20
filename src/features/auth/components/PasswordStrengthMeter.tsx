'use client';

import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/Icon';
import type { IconName } from '@/components/ui/icon-data';
import { cn } from '@/lib/utils/cn';
import type { PasswordStrength } from '../services/password-strength';

// Trois barres, un pictogramme et un mot : la couleur n'est jamais seule à porter le sens (CLAUDE.md, section 7).
const LEVELS: Record<
  PasswordStrength,
  { filled: number; icon: IconName; bar: string; text: string }
> = {
  weak: { filled: 1, icon: 'error', bar: 'bg-error-text', text: 'text-error-text' },
  medium: { filled: 2, icon: 'alert', bar: 'bg-warning-text', text: 'text-warning-text' },
  strong: { filled: 3, icon: 'success', bar: 'bg-success-text', text: 'text-success-text' },
};

type PasswordStrengthMeterProps = {
  /** Niveau calculé par `passwordStrength` ; nul pour un champ vide (rien n'est affiché). */
  strength: PasswordStrength | null;
};

/** Indicateur visuel de solidité du mot de passe : confort uniquement, la règle est vérifiée par le serveur. */
export function PasswordStrengthMeter({ strength }: PasswordStrengthMeterProps) {
  const t = useTranslations('auth.signup.strength');
  if (!strength) return null;

  const level = LEVELS[strength];
  return (
    <div className="flex flex-col gap-2" role="status" data-strength={strength}>
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3].map((position) => (
          <span
            key={position}
            className={cn(
              'h-2 flex-1 rounded-full',
              position <= level.filled ? level.bar : 'bg-line',
            )}
          />
        ))}
      </div>
      <p className={cn('flex items-center gap-2 text-sm font-bold', level.text)}>
        <Icon name={level.icon} size="sm" />
        <span>{t('summary', { level: t(strength) })}</span>
      </p>
    </div>
  );
}
