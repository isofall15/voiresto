'use client';

import { useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import type { ActionResult } from '@/lib/security/safe-action';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import type { AdminOutcome } from '../schemas/outcomes';
import type { Problem } from './ActionProblem';

export type AdminSubmitState = {
  /** Faux tant que la page n'est pas interactive : les boutons restent inactifs. */
  hydrated: boolean;
  pending: boolean;
  done: boolean;
  refused: Exclude<AdminOutcome, 'done'> | null;
  problem: Problem | null;
};

/**
 * Envoi d'un formulaire d'administration : un seul envoi à la fois, résultat gardé à l'écran, page relue après la réussite.
 * `submit` rend vrai quand l'action a réussi (pour vider le formulaire).
 */
export function useAdminSubmit() {
  const router = useRouter();
  const hydrated = useIsHydrated();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [refused, setRefused] = useState<AdminSubmitState['refused']>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function submit(run: () => Promise<ActionResult<{ outcome: AdminOutcome }>>): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    setPending(true);
    setDone(false);
    setRefused(null);
    setProblem(null);
    let succeeded = false;
    try {
      const result = await run();
      if (!result.ok) {
        setProblem(result.error.code);
      } else if (result.data.outcome === 'done') {
        setDone(true);
        succeeded = true;
        router.refresh();
      } else {
        setRefused(result.data.outcome);
        router.refresh();
      }
    } catch {
      setProblem('OFFLINE');
    }
    setPending(false);
    lock.current = false;
    return succeeded;
  }

  return { state: { hydrated, pending, done, refused, problem } satisfies AdminSubmitState, submit };
}
