'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { purgeLocalData } from '@/features/offline/services/purge';
import type { Locale } from '@/i18n/config';
import { hardNavigate } from '@/lib/utils/hard-navigate';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { signOutAction } from '../actions/sign-out';
import { feedbackFor, type FormFeedback } from '../services/action-feedback';
import { FormFeedbackAlert } from './FormFeedbackAlert';

type SignOutButtonProps = {
  /** Langue de la page : la page de connexion s'ouvre dans la même langue. */
  locale: Locale;
};

/**
 * Bouton de déconnexion : appelle l'action serveur (révocation de la session et cookies vidés), puis ouvre la page de
 * connexion par une navigation COMPLÈTE. Pourquoi pas une navigation interne : le cache de navigation du navigateur garde
 * les pages déjà visitées, et le bouton « retour » pourrait en réafficher une après la déconnexion ; une navigation complète
 * le vide. Les pages privées sont de plus servies avec `Cache-Control: no-store` (src/proxy.ts).
 *
 * Verrou posé de façon synchrone contre le double clic ; perte de connexion : message clair, nouvel essai possible.
 */
export function SignOutButton({ locale }: SignOutButtonProps) {
  const t = useTranslations('auth.signOut');
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const lock = useRef(false);
  const hydrated = useIsHydrated();

  async function handleClick() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setFeedback(null);

    try {
      const result = await signOutAction({});
      if (result.ok) {
        // Ce que le navigateur a gardé des consultations est effacé (n'échoue jamais).
        await purgeLocalData();
        // Le verrou reste posé jusqu'au changement de page.
        hardNavigate(`/${locale}/login`);
        return;
      }
      setFeedback(feedbackFor(result.error));
    } catch {
      setFeedback({ kind: 'offline' });
    }
    lock.current = false;
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-3">
      {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}
      <Button
        variant="outline"
        icon="logout"
        disabled={!hydrated}
        loading={pending}
        loadingLabel={t('pending')}
        onClick={handleClick}
      >
        {pending ? t('pending') : t('label')}
      </Button>
    </div>
  );
}
