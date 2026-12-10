import { redact } from './redact';

/**
 * Journal applicatif structuré, avec expurgation automatique (docs/security.md, section 11).
 *
 * Règles :
 *  - une ligne JSON par événement, sur la sortie standard (niveaux debug, info) ou d'erreur (warn, error) ;
 *    la plateforme (Vercel) les collecte telles quelles ;
 *  - TOUS les champs passent par `redact` : e-mails, téléphones, mots de passe, jetons, cookies, adresses IP et
 *    coordonnées précises n'atteignent jamais le journal, même si un appelant les y met par erreur ;
 *  - aucun corps de requête ni de réponse n'est journalisé ; les adresses IP ne le sont que condensées
 *    (HMAC, champ `ipHash`) ;
 *  - jamais `console.log` dans le code applicatif (règle ESLint « no-console »).
 *
 * Module sans dépendance serveur : le proxy, les routes et les tests peuvent l'utiliser.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Champs d'un événement : l'identifiant de requête et l'identifiant d'erreur servent à la corrélation. */
export type LogFields = {
  requestId?: string | undefined;
  errorId?: string | undefined;
  [field: string]: unknown;
};

export type LogEntry = {
  level: LogLevel;
  time: string;
  event: string;
} & Record<string, unknown>;

/** Destination des lignes de journal. Remplacée dans les tests pour les inspecter. */
export type LogSink = (level: LogLevel, line: string) => void;

/** Écouteur d'événements (supervision, phase 31) : reçoit chaque ligne de journal expurgée, de façon synchrone. */
export type LogListener = (entry: LogEntry) => void;

const listeners = new Set<LogListener>();

/** Abonne un écouteur ; retourne la fonction qui le retire. */
export function addLogListener(listener: LogListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

// Seul endroit du code applicatif où `console` est autorisé : c'est la sortie du logger, qui n'y écrit qu'une ligne JSON
// DÉJÀ expurgée. `console.info` et `console.error` fonctionnent dans tous les environnements d'exécution de Next.js
// (serveur Node.js, proxy, instrumentation) et sont collectés tels quels par la plateforme.
const defaultSink: LogSink = (level, line) => {
  if (level === 'warn' || level === 'error') {
    // eslint-disable-next-line no-console
    console.error(line);
  } else {
    // eslint-disable-next-line no-console
    console.info(line);
  }
};

let sink: LogSink = defaultSink;

/** Niveau minimal : « debug » hors production, « info » en production ; LOG_LEVEL peut le relever ou l'abaisser. */
function minimumLevel(): LogLevel {
  const requested = process.env.LOG_LEVEL;
  if (
    requested === 'debug' ||
    requested === 'info' ||
    requested === 'warn' ||
    requested === 'error'
  ) {
    return requested;
  }
  return process.env.NODE_ENV === 'production' ? 'info' : 'debug';
}

function write(level: LogLevel, event: string, fields?: LogFields): void {
  if (ORDER[level] < ORDER[minimumLevel()]) return;

  const entry: LogEntry = {
    level,
    time: new Date().toISOString(),
    event,
    ...(redact(fields ?? {}) as Record<string, unknown>),
  };
  try {
    sink(level, JSON.stringify(entry));
  } catch {
    // Une journalisation qui échoue ne doit jamais faire échouer la requête.
  }
  // Les écouteurs (alertes, phase 31) reçoivent l'événement DÉJÀ expurgé, jamais les champs d'origine.
  for (const listener of listeners) {
    try {
      listener(entry);
    } catch {
      // Un écouteur défaillant ne doit jamais faire échouer la requête ni empêcher les autres de s'exécuter.
    }
  }
}

export const logger = {
  debug: (event: string, fields?: LogFields) => write('debug', event, fields),
  info: (event: string, fields?: LogFields) => write('info', event, fields),
  warn: (event: string, fields?: LogFields) => write('warn', event, fields),
  error: (event: string, fields?: LogFields) => write('error', event, fields),
};

/** Remplace la destination des journaux (tests) ; sans argument, rétablit la sortie standard. */
export function setLogSink(next?: LogSink): void {
  sink = next ?? defaultSink;
}
