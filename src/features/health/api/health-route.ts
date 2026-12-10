import 'server-only';
import { z } from 'zod';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeRoute } from '@/lib/security/safe-route';
import { healthChecker } from '../services/health-check';

/**
 * GET /api/health : route de santé minimale pour la sonde externe (docs/runbooks/supervision.md). Publique, sans paramètre (schéma
 * strict vide), limitée par adresse IP. Réponse : `{ "status": "ok" }` (200) ou `{ "status": "degraded" }` (503), jamais en cache.
 * Aucun détail : ni version, ni nom de service, ni message d'erreur, ni état d'un prestataire.
 */
export const healthRoute = safeRoute({
  name: 'health',
  method: 'GET',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.health,
  schema: z.strictObject({}),
  handler: async () => {
    const status = await healthChecker.check();
    return Response.json(
      { status },
      { status: status === 'ok' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
    );
  },
});
