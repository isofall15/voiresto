import 'server-only';
import { cookies } from 'next/headers';
import { serverEnv } from '@/lib/env/server';
import { getHmacKey } from '@/lib/security/services';
import {
  decodePendingReset,
  decodeVerifiedReset,
  encodePendingReset,
  encodeVerifiedReset,
  PENDING_RESET_COOKIE,
  PENDING_RESET_MAX_AGE_SECONDS,
  RESET_VERIFIED_COOKIE,
  RESET_VERIFIED_MAX_AGE_SECONDS,
  type PendingReset,
  type VerifiedReset,
} from './password-reset-state';

/**
 * Cookies de la réinitialisation du mot de passe pour la requête courante (voir password-reset-state.ts pour leur rôle).
 * Signés, `httpOnly` (jamais lisibles par le JavaScript de la page), `SameSite=Lax`, `Secure` dès que l'environnement n'est
 * pas le poste local (HTTP), comme les cookies de session et de vérification.
 */

async function options(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: serverEnv.APP_ENV !== 'local',
    path: '/',
    maxAge,
  };
}

/** Demande en cours du navigateur courant, ou nulle (aucune, falsifiée ou expirée). */
export async function readPendingReset(): Promise<PendingReset | null> {
  const store = await cookies();
  return decodePendingReset(store.get(PENDING_RESET_COOKIE)?.value, getHmacKey());
}

export async function writePendingReset(value: PendingReset): Promise<void> {
  const store = await cookies();
  store.set(
    PENDING_RESET_COOKIE,
    encodePendingReset(value, getHmacKey()),
    await options(PENDING_RESET_MAX_AGE_SECONDS),
  );
}

export async function clearPendingReset(): Promise<void> {
  const store = await cookies();
  store.delete(PENDING_RESET_COOKIE);
}

/** Code déjà vérifié par le navigateur courant (nouveau mot de passe à choisir), ou nul. */
export async function readVerifiedReset(): Promise<VerifiedReset | null> {
  const store = await cookies();
  return decodeVerifiedReset(store.get(RESET_VERIFIED_COOKIE)?.value, getHmacKey());
}

export async function writeVerifiedReset(value: VerifiedReset): Promise<void> {
  const store = await cookies();
  store.set(
    RESET_VERIFIED_COOKIE,
    encodeVerifiedReset(value, getHmacKey()),
    await options(RESET_VERIFIED_MAX_AGE_SECONDS),
  );
}

export async function clearVerifiedReset(): Promise<void> {
  const store = await cookies();
  store.delete(RESET_VERIFIED_COOKIE);
}
