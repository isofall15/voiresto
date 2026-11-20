import 'server-only';
import { headers as requestHeaders } from 'next/headers';
import { serverEnv } from '@/lib/env/server';
import { getClientIp } from './client-ip';
import { hmacHex } from './hash';
import { MemoryRateLimiter, type RateLimiter } from './rate-limit';
import { createUpstashRateLimiter } from './rate-limit-upstash';

/**
 * Services de sécurité liés à l'environnement du serveur : clé de condensation, limiteur de débit et contexte de la
 * requête courante. Les briques pures (hash, rate-limit, client-ip) ne lisent jamais l'environnement : tout ce qui
 * en dépend passe par ce fichier, que les tests remplacent par un double.
 */

/** Clé de condensation de l'environnement (SECURITY_HMAC_KEY) : jamais écrite dans un journal ni renvoyée. */
export function getHmacKey(): string {
  return serverEnv.SECURITY_HMAC_KEY;
}

/** Condense une valeur avec la clé de l'environnement. */
export function hashWithServerKey(value: string): string {
  return hmacHex(getHmacKey(), value);
}

/**
 * Limiteur de l'environnement : Upstash Redis en préproduction et en production, mémoire en local. Créé une seule
 * fois par processus (conservé sur globalThis pour survivre au rechargement à chaud en développement).
 */
const globalForLimiter = globalThis as unknown as { nearestoRateLimiter?: RateLimiter };

export function getRateLimiter(): RateLimiter {
  globalForLimiter.nearestoRateLimiter ??=
    serverEnv.APP_ENV === 'local'
      ? new MemoryRateLimiter()
      : createUpstashRateLimiter(
          serverEnv.UPSTASH_REDIS_REST_URL,
          serverEnv.UPSTASH_REDIS_REST_TOKEN,
        );
  return globalForLimiter.nearestoRateLimiter;
}

export type RequestContext = {
  /** Identifiant de corrélation de la requête (journaux, audit, réponses d'erreur). */
  requestId: string;
  /** Adresse IP du client, lue dans les seuls en-têtes de Vercel (voir client-ip.ts). */
  ip: string;
  /** Empreinte HMAC de l'adresse IP : seule forme écrite dans les journaux et l'audit. */
  ipHash: string;
  /** Valeur de « Origin » et de « Sec-Fetch-Site » (contrôle CSRF) ; absentes pour un appel hors navigateur. */
  origin: string | null;
  fetchSite: string | null;
};

function newRequestId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `req_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

/** Contexte de la requête en cours (actions serveur, pages et routes). À appeler dans une requête uniquement. */
export async function getRequestContext(): Promise<RequestContext> {
  const incoming = await requestHeaders();
  const ip = getClientIp(incoming);
  return {
    requestId: newRequestId(),
    ip,
    ipHash: hashWithServerKey(`ip:${ip}`),
    origin: incoming.get('origin'),
    fetchSite: incoming.get('sec-fetch-site'),
  };
}
