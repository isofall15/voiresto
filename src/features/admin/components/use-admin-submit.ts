'use client';

import { useRef, useState } from 'react';
import type { ActionResult } from '@/lib/security/safe-action';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { useServerRefresh } from '@/lib/utils/use-server-refresh';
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
  const { refreshing, refresh } = useServerRefresh();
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
        refresh();
      } else {
        setRefused(result.data.outcome);
        refresh();
      }
    } catch {
      setProblem('OFFLINE');
    }
    setPending(false);
    lock.current = false;
    return succeeded;
  }

  // L'envoi reste « en cours » tant que la page à jour n'est pas affichée.
  return { state: { hydrated, pending: pending || refreshing, done, refused, problem } satisfies AdminSubmitState, submit };
}
