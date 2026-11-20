import 'server-only';
import { cookies } from 'next/headers';
import { serverEnv } from '@/lib/env/server';
import { getHmacKey } from '@/lib/security/services';
import {
  decodePending,
  encodePending,
  PENDING_COOKIE_NAME,
  PENDING_MAX_AGE_SECONDS,
  type PendingVerification,
} from './pending-verification';

/** Vérification en cours du navigateur courant, ou nul (aucune, falsifiée ou expirée). */
export async function readPendingVerification(): Promise<PendingVerification | null> {
  const store = await cookies();
  return decodePending(store.get(PENDING_COOKIE_NAME)?.value, getHmacKey());
}

/** Enregistre la vérification en cours : cookie signé, httpOnly, jamais lisible par le JavaScript de la page. */
export async function writePendingVerification(value: PendingVerification): Promise<void> {
  const store = await cookies();
  store.set(PENDING_COOKIE_NAME, encodePending(value, getHmacKey()), {
    httpOnly: true,
    sameSite: 'lax',
    // « Secure » dès que l'environnement n'est pas le poste local (HTTP), comme le cookie de session.
    secure: serverEnv.APP_ENV !== 'local',
    path: '/',
    maxAge: PENDING_MAX_AGE_SECONDS,
  });
}

/** Oublie la vérification en cours (adresse vérifiée). */
export async function clearPendingVerification(): Promise<void> {
  const store = await cookies();
  store.delete(PENDING_COOKIE_NAME);
}
