import 'server-only';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import type { RateLimitDecision, RateLimiter, RateLimitRule } from './rate-limit';

/**
 * Limiteur Upstash Redis (préproduction et production) : fenêtre glissante partagée entre toutes les instances du
 * serveur. Une instance de `Ratelimit` est créée par règle (la limite et la fenêtre sont des paramètres de
 * l'instance) puis réutilisée.
 *
 * Le délai (`timeout`) propre à la bibliothèque n'est PAS utilisé : il accepterait silencieusement la requête
 * en cas de lenteur, ce qui contredit le mode « fermé ». Le délai et le repli sont gérés par `checkRateLimit`.
 */
export class UpstashRateLimiter implements RateLimiter {
  private readonly limiters = new Map<string, Ratelimit>();

  constructor(private readonly redis: Redis) {}

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision> {
    let limiter = this.limiters.get(rule.name);
    if (!limiter) {
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(rule.limit, `${rule.windowSeconds} s`),
        prefix: 'nearesto:rl',
        // Aucune statistique envoyée à un service tiers.
        analytics: false,
      });
      this.limiters.set(rule.name, limiter);
    }

    const result = await limiter.limit(key);
    return {
      allowed: result.success,
      remaining: Math.max(0, result.remaining),
      retryAfterSeconds: result.success
        ? 0
        : Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)),
    };
  }
}

export function createUpstashRateLimiter(url: string, token: string): UpstashRateLimiter {
  return new UpstashRateLimiter(new Redis({ url, token }));
}
