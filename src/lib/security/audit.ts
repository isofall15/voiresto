import 'server-only';
import { z } from 'zod';
import type { Json } from '@/lib/supabase/database.types';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from './logger';
import { redact } from './redact';

/**
 * Journal d'audit (docs/security.md, section 10) : écrit dans `audit_logs` avec la clé de service, car aucun client
 * n'a le droit d'y écrire (RLS, phase 8) et la table est en ajout seul. Seul le code serveur appelle `auditLog`,
 * jamais avec une donnée du navigateur non validée.
 *
 * Contenu minimal : action, ressource, résultat, acteur, rôle, identifiant de requête, adresse IP CONDENSÉE et deux
 * états optionnels (avant, après). Les états sont expurgés (`redact`) : jamais d'e-mail, de téléphone, de position
 * précise, de mot de passe ni de jeton, même si l'appelant en passe un par erreur ; seuls les NOMS des champs
 * sensibles qui ont changé doivent être consignés, pas leurs valeurs.
 */

/** Action au format « ressource.verbe » (contrainte de la base) : `restaurant.suspend`, `role.grant`. */
const actionSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/, { error: 'action invalide' });

const ROLES = ['visitor', 'restaurateur', 'admin', 'superadmin'] as const;
const OUTCOMES = ['success', 'denied', 'error'] as const;

const entrySchema = z.object({
  action: actionSchema,
  resourceType: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/)
    .max(60),
  resourceId: z.uuid().optional(),
  outcome: z.enum(OUTCOMES).default('success'),
  actorId: z.uuid().optional(),
  actorRole: z.enum(ROLES).optional(),
  requestId: z.string().max(80).optional(),
  /** Empreinte HMAC-SHA256 hexadécimale de l'adresse IP (64 caractères) ; jamais l'adresse. */
  ipHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  before: z.record(z.string(), z.unknown()).optional(),
  after: z.record(z.string(), z.unknown()).optional(),
});

export type AuditEntry = z.input<typeof entrySchema>;

/** Taille maximale d'un état d'audit sérialisé (la base refuse au-delà de 32 Ko). */
const MAX_STATE_BYTES = 32 * 1024;

function sanitizeState(state: Record<string, unknown> | undefined): Json | null {
  if (!state) return null;
  const clean = redact(state);
  const serialized = JSON.stringify(clean);
  if (serialized.length > MAX_STATE_BYTES) return { tronque: true } as Json;
  return clean as Json;
}

/**
 * Écrit une entrée d'audit. Retourne `true` si elle est enregistrée. Un échec est JOURNALISÉ au niveau « error »
 * (événement `audit_write_failed`, à superviser) et jamais avalé en silence ; une seconde tentative est faite avant
 * d'abandonner. Une entrée invalide (action mal formée...) est une erreur de programmation : elle lève.
 */
export async function auditLog(entry: AuditEntry): Promise<boolean> {
  const parsed = entrySchema.parse(entry);
  const row = {
    action: parsed.action,
    resource_type: parsed.resourceType,
    resource_id: parsed.resourceId ?? null,
    outcome: parsed.outcome,
    actor_id: parsed.actorId ?? null,
    actor_role: parsed.actorRole ?? null,
    request_id: parsed.requestId ?? null,
    ip_hash: parsed.ipHash ?? null,
    before_state: sanitizeState(parsed.before),
    after_state: sanitizeState(parsed.after),
  };

  const admin = createAdminClient();
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { error } = await admin.from('audit_logs').insert(row);
    if (!error) return true;
    logger.error('audit_write_failed', {
      action: parsed.action,
      attempt,
      requestId: parsed.requestId,
      // Le code SQLSTATE suffit à diagnostiquer ; le message de la base peut citer des valeurs.
      sqlState: error.code,
    });
  }
  return false;
}
