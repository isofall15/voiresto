import type { LogEntry } from '@/lib/security/logger';
import { scrubString } from '@/lib/security/redact';
import { categoryOf, isSafeEventName } from './rules';

/**
 * Message d'alerte (phase 31). Règle de sûreté : une LISTE BLANCHE de champs, jamais une liste noire. Seuls des champs connus pour être
 * techniques (identifiants de corrélation, chemin, méthode, codes) sont repris ; tout autre champ de l'événement est ignoré, même
 * s'il avait échappé à l'expurgation du journal. Chaque valeur repasse par `scrubString` (e-mails, jetons, numéros, coordonnées) et
 * est tronquée. Le texte d'une erreur (message, trace) n'est JAMAIS repris : seulement son nom et son code.
 */

export type AlertMessage = { subject: string; text: string };

/** Champs repris, dans cet ordre, avec leur libellé. */
const ALLOWED_FIELDS: readonly (readonly [field: string, label: string])[] = [
  ['requestId', 'Identifiant de requête'],
  ['errorId', "Identifiant d'erreur"],
  ['path', 'Chemin'],
  ['method', 'Méthode'],
  ['routePath', 'Route'],
  ['routeType', 'Type de route'],
  ['job', 'Tâche'],
  ['step', 'Étape'],
  ['provider', 'Prestataire'],
  ['rule', 'Règle de limitation'],
  ['route', 'Route limitée'],
  ['failureMode', 'Mode de panne'],
  ['sqlState', 'Code SQL'],
  ['code', 'Code'],
  ['transition', 'Transition'],
  ['operation', 'Opération'],
  ['reason', 'Motif'],
  ['attempts', 'Tentatives'],
];

const MAX_VALUE = 200;

/**
 * Identifiants de corrélation (empreinte d'erreur de Next.js, identifiant de requête) : leur forme sûre est conservée telle quelle, car
 * une empreinte de dix chiffres ressemblerait sinon à un numéro de téléphone (même règle que src/lib/security/redact.ts).
 */
const CORRELATION_FIELDS = new Set(['requestId', 'errorId']);
const SAFE_IDENTIFIER = /^[A-Za-z0-9_:.-]{1,100}$/;

function safeValue(value: unknown): string | null {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return null;
  // Une valeur sur une seule ligne : un saut de ligne dans un champ ne peut jamais fabriquer de fausses lignes.
  const flat = scrubString(value.replace(/[\r\n\t]+/g, ' ')).trim().slice(0, MAX_VALUE);
  return flat === '' ? null : flat;
}

/** Nom et code de l'erreur à l'origine de l'événement, sans son message ni sa trace. */
function causeSummary(cause: unknown): string | null {
  if (typeof cause !== 'object' || cause === null) return null;
  const { name, code } = cause as { name?: unknown; code?: unknown };
  const parts = [safeValue(name), safeValue(code)].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' / ') : null;
}

export type AlertContext = {
  /** Nom du service (marque) : fourni par l'appelant. */
  brand: string;
  /** Pour une alerte « en pic » : nombre d'événements et fenêtre en secondes. */
  spike?: { count: number; windowSeconds: number };
};

export function buildAlertMessage(entry: LogEntry, context: AlertContext): AlertMessage {
  const event = isSafeEventName(entry.event) ? entry.event : 'evenement_inconnu';
  const category = categoryOf(event);
  // Typographie française : espace insécable avant « : » et à l'intérieur des guillemets (\u00a0).
  const subject = `[${context.brand}] Alerte (${category})\u00a0: ${event}`;

  const lines: string[] = [
    context.spike
      ? `${context.spike.count} événements «\u00a0${event}\u00a0» en ${Math.round(context.spike.windowSeconds / 60)} minutes.`
      : `Un événement grave a été enregistré\u00a0: «\u00a0${event}\u00a0».`,
    '',
    `Domaine\u00a0: ${category}`,
    `Niveau\u00a0: ${entry.level}`,
    `Heure (UTC)\u00a0: ${safeValue(entry.time) ?? 'inconnue'}`,
  ];
  for (const [field, label] of ALLOWED_FIELDS) {
    const raw = entry[field];
    const value =
      CORRELATION_FIELDS.has(field) && typeof raw === 'string' && SAFE_IDENTIFIER.test(raw)
        ? raw
        : safeValue(raw);
    if (value !== null) lines.push(`${label}\u00a0: ${value}`);
  }
  const cause = causeSummary(entry.cause);
  if (cause !== null) lines.push(`Cause\u00a0: ${cause}`);

  lines.push(
    '',
    'Pour comprendre\u00a0: ouvrir le projet dans Vercel, onglet Logs, et chercher cet événement (ou son identifiant) sur la dernière heure.',
    'Ce message est automatique et ne contient aucune donnée personnelle. Procédure\u00a0: docs/runbooks/supervision.md.',
  );
  return { subject, text: lines.join('\n') };
}
