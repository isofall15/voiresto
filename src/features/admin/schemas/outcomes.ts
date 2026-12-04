/**
 * Valeurs partagées entre le serveur et le navigateur (module sans dépendance, pour ne rien ajouter au code envoyé au
 * navigateur) : limites d'un motif et résultats possibles d'une action d'administration.
 */
export const REASON_MIN = 5;
export const REASON_MAX = 500;

export const ADMIN_OUTCOMES = [
  'done',
  'not_found',
  'invalid_status',
  'subscription_expired',
  'invalid_unit',
  'incomplete_chain',
  'not_refundable',
  'refund_in_progress',
  'refund_unsupported',
  'refund_uncertain',
  // Phase 22 : tarifs, mises en avant, publicités.
  'unknown_currency',
  'later_version_exists',
  'invalid_amount',
  'not_eligible',
  'image_required',
  'invalid_image',
  'hierarchy_taken',
] as const;

export type AdminOutcome = (typeof ADMIN_OUTCOMES)[number];

export type AdminResult = { outcome: AdminOutcome };

/** Plafond de lignes d'un export CSV (la base le vérifie aussi). */
export const EXPORT_MAX_ROWS = 5000;

export type ExportFile = { filename: string; content: string; rows: number; capped: boolean };
