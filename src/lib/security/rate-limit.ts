import { RateLimitedError } from './errors';
import { hmacHex, normalizeIdentifier } from './hash';
import { logger } from './logger';

/**
 * Limitation de débit (docs/architecture.md, ADR-007, couche « application »).
 *
 *  - `RateLimiter` : interface minimale, deux implémentations interchangeables : Upstash Redis en préproduction et en
 *    production (rate-limit-upstash.ts), mémoire en développement et en test (`MemoryRateLimiter`, ci-dessous) ;
 *  - une RÈGLE (`RateLimitRule`) dit combien de requêtes par fenêtre, et ce qu'il faut faire si le magasin est
 *    indisponible : « fermé » (refuser : routes d'authentification, où l'abus coûte cher) ou « ouvert » (accepter en
 *    journalisant : lecture publique, déjà protégée par le cache et le pare-feu) ;
 *  - la CLÉ compose la route, l'identifiant de saisie et l'adresse IP, tous condensés par HMAC : aucune donnée
 *    personnelle n'est stockée dans le magasin de limitation ni dans les journaux.
 */

export type FailureMode = 'closed' | 'open';

export type RateLimitRule = {
  /** Nom stable de la règle (préfixe de clé et nom dans les journaux), par exemple « auth.login ». */
  name: string;
  /** Nombre de requêtes acceptées par fenêtre. */
  limit: number;
  /** Durée de la fenêtre glissante, en secondes. */
  windowSeconds: number;
  /** Comportement si le magasin est indisponible. */
  failureMode: FailureMode;
};

export type RateLimitDecision = {
  allowed: boolean;
  /** Requêtes encore possibles dans la fenêtre courante. */
  remaining: number;
  /** Secondes avant la prochaine requête possible (0 si acceptée). */
  retryAfterSeconds: number;
  /** Vrai si la décision résulte d'une indisponibilité du magasin (repli appliqué). */
  degraded?: boolean;
};

export interface RateLimiter {
  /** Décompte une requête pour `key` selon `rule`. Peut lever une erreur si le magasin est indisponible. */
  consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision>;
}

/**
 * Règles initiales (valeurs proposées par l'ADR-007, à calibrer pendant les tests de la phase 12). Les routes
 * d'authentification et d'écriture sont « fermées » ; la lecture publique est « ouverte ».
 */
export const RATE_LIMIT_RULES = {
  /** Connexion (prompt 11) : cinq tentatives par quinze minutes et PAR COUPLE (adresse e-mail + adresse IP). */
  login: { name: 'auth.login', limit: 5, windowSeconds: 15 * 60, failureMode: 'closed' },
  /** Connexion : par adresse IP seule (tous comptes confondus), large pour les réseaux partagés ; complète `login`. */
  loginByIp: { name: 'auth.login-ip', limit: 30, windowSeconds: 15 * 60, failureMode: 'closed' },
  /**
   * Mot de passe oublié (prompt 12) : cinq TENTATIVES par heure et PAR ADRESSE E-MAIL, quelle que soit l'adresse IP. Toute
   * soumission du formulaire compte (y compris celle que le serveur renvoie vers le défi) : la sixième est refusée. À partir
   * de la troisième tentative de l'heure, le défi Turnstile est exigé (voir `PASSWORD_RESET_CHALLENGE_AFTER`).
   */
  passwordReset: {
    name: 'auth.password-reset',
    limit: 5,
    windowSeconds: 60 * 60,
    failureMode: 'closed',
  },
  /** Mot de passe oublié : par adresse IP (tous comptes confondus, réseaux partagés) ; complète `passwordReset`. */
  passwordResetByIp: {
    name: 'auth.password-reset-ip',
    limit: 20,
    windowSeconds: 60 * 60,
    failureMode: 'closed',
  },
  /**
   * Mot de passe oublié : SEUIL du défi par adresse IP. Jamais un blocage : quand les cinq premières demandes de l'heure
   * venues de cette adresse sont consommées, les suivantes doivent présenter le défi (adresses différentes comprises : c'est
   * la signature d'un robot qui fait envoyer des codes à beaucoup de boîtes).
   */
  passwordResetChallengeByIp: {
    name: 'auth.password-reset-challenge-ip',
    limit: 5,
    windowSeconds: 60 * 60,
    failureMode: 'closed',
  },
  /**
   * Mot de passe oublié : DÉLAI MINIMAL entre deux envois pour une même adresse e-mail (une demande par fenêtre). La fenêtre
   * est celle de PASSWORD_RESET_MIN_INTERVAL_SECONDS (60 secondes par défaut) : le traitement la remplace par la valeur de
   * l'environnement.
   */
  passwordResetInterval: {
    name: 'auth.password-reset-interval',
    limit: 1,
    windowSeconds: 60,
    failureMode: 'closed',
  },
  /** Code de réinitialisation : cinq essais par dix minutes et par adresse e-mail (comme `verifyCode`, compteur distinct). */
  resetCode: { name: 'auth.reset-code', limit: 5, windowSeconds: 10 * 60, failureMode: 'closed' },
  /** Code et nouveau mot de passe de la réinitialisation : par adresse IP, large (réseaux partagés). */
  resetCodeByIp: {
    name: 'auth.reset-code-ip',
    limit: 30,
    windowSeconds: 10 * 60,
    failureMode: 'closed',
  },
  /**
   * Changement du mot de passe depuis « Mon profil » : cinq essais par quinze minutes et PAR COMPTE. Chaque essai vérifie le
   * mot de passe actuel : sans cette limite, une session volée servirait à le deviner.
   */
  passwordChange: {
    name: 'auth.password-change',
    limit: 5,
    windowSeconds: 15 * 60,
    failureMode: 'closed',
  },
  verifyCode: { name: 'auth.verify-code', limit: 5, windowSeconds: 10 * 60, failureMode: 'closed' },
  resendCode: { name: 'auth.resend-code', limit: 1, windowSeconds: 60, failureMode: 'closed' },
  signup: { name: 'auth.signup', limit: 10, windowSeconds: 60 * 60, failureMode: 'closed' },
  // Limites PAR ADRESSE E-MAIL (prompt 10), indépendantes de l'adresse IP : elles complètent les règles ci-dessus,
  // appliquées par adresse IP. Une même adresse e-mail ne peut recevoir qu'un nombre limité de codes, quel que soit le
  // nombre d'adresses IP d'où l'on essaie (réseau mobile partagé, attaque distribuée).
  signupByEmail: {
    name: 'auth.signup-email',
    limit: 5,
    windowSeconds: 60 * 60,
    failureMode: 'closed',
  },
  /** Vérification du code : par adresse IP, large (réseaux partagés) ; la limite stricte est `verifyCode` par e-mail. */
  verifyCodeByIp: {
    name: 'auth.verify-code-ip',
    limit: 30,
    windowSeconds: 10 * 60,
    failureMode: 'closed',
  },
  /** Renvoi du code : par adresse IP ; la limite stricte est `resendCode` (une par minute) par e-mail. */
  resendCodeByIp: {
    name: 'auth.resend-code-ip',
    limit: 10,
    windowSeconds: 60 * 60,
    failureMode: 'closed',
  },
  upload: { name: 'files.upload', limit: 20, windowSeconds: 60 * 60, failureMode: 'closed' },
  /**
   * Démarrage d'un paiement d'abonnement (prompt 18) : dix tentatives par dix minutes et par utilisateur. Un restaurateur qui
   * réessaie après un échec n'est pas gêné ; une boucle qui créerait des centaines de paiements chez le prestataire l'est.
   * Mode fermé : sans limiteur, aucun paiement ne démarre.
   */
  paymentStart: { name: 'payments.start', limit: 10, windowSeconds: 10 * 60, failureMode: 'closed' },
  /**
   * Webhooks de paiement (prompt 18), par adresse IP : 600 par minute. Un prestataire envoie ses notifications depuis quelques
   * adresses seulement, parfois en rafale (rejeux) ; la limite arrête l'inondation d'un faux émetteur AVANT le calcul de la
   * signature. Mode ouvert : une panne du limiteur ne doit jamais faire perdre un événement (la signature protège de toute façon).
   */
  paymentWebhook: { name: 'payments.webhook', limit: 600, windowSeconds: 60, failureMode: 'open' },
  /**
   * Double authentification des administrateurs (prompt 20) : cinq essais par dix minutes et PAR COMPTE (configuration et
   * saisie du code). Un code à six chiffres ne se devine pas à cette cadence.
   */
  secondFactor: { name: 'auth.second-factor', limit: 5, windowSeconds: 10 * 60, failureMode: 'closed' },
  /** Action d'écriture ordinaire d'un utilisateur connecté. */
  write: { name: 'action.write', limit: 60, windowSeconds: 60, failureMode: 'closed' },
  /** Action d'administration. */
  admin: { name: 'action.admin', limit: 120, windowSeconds: 60, failureMode: 'closed' },
  publicSearch: { name: 'public.search', limit: 60, windowSeconds: 60, failureMode: 'open' },
  /**
   * Recherche publique (prompt 16) : PAGES SUIVANTES (avec curseur) seulement, par adresse IP. Une personne qui fait défiler ses
   * résultats en demande quatre au plus par recherche (cinquante résultats au maximum) : trente par dix minutes laissent plusieurs
   * recherches complètes, et rendent l'énumération de la plateforme page après page inutilement lente. Complète `publicSearch`,
   * qui compte toutes les recherches. Mode ouvert comme la lecture publique (une panne du limiteur ne bloque pas la recherche).
   */
  searchPages: { name: 'public.search-pages', limit: 30, windowSeconds: 10 * 60, failureMode: 'open' },
  publicRead: { name: 'public.read', limit: 120, windowSeconds: 60, failureMode: 'open' },
  /**
   * Lectures publiques de la géographie (listes déroulantes dépendantes, prompt 13) : 120 par minute et par adresse IP, en mode
   * ouvert (une panne du limiteur ne bloque pas la saisie d'un restaurateur). Les réponses sont mises en cache par le réseau de
   * diffusion : seules les lectures qui l'atteignent comptent.
   */
  geographyRead: { name: 'public.geography', limit: 120, windowSeconds: 60, failureMode: 'open' },
  /**
   * Compteur de notifications non lues (prompt 19), par utilisateur : le navigateur interroge une fois par minute et à chaque retour
   * sur l'onglet ; trente par minute laissent largement plusieurs onglets ouverts et bloquent une boucle. Mode ouvert : une panne
   * du limiteur ne doit pas casser l'en-tête de l'espace restaurateur (le compteur est une commodité, pas une protection).
   */
  notificationsPoll: { name: 'notifications.poll', limit: 30, windowSeconds: 60, failureMode: 'open' },
  /**
   * Route de santé (phase 31) : une sonde externe l'interroge toutes les cinq minutes ; trente par minute et par adresse IP laissent
   * plusieurs sondes et bloquent une boucle. Mode ouvert : une panne du limiteur ne doit jamais faire croire que le site est en panne.
   */
  health: { name: 'public.health', limit: 30, windowSeconds: 60, failureMode: 'open' },
} as const satisfies Record<string, RateLimitRule>;

// ---------------------------------------------------------------------------------------------------------
// Implémentation en mémoire (développement et tests)
// ---------------------------------------------------------------------------------------------------------

/**
 * Limiteur à fenêtre glissante, en mémoire du processus. NE CONVIENT PAS à la production : chaque instance
 * serveur aurait son propre compteur. Horloge injectable pour tester les fenêtres sans attendre.
 */
export class MemoryRateLimiter implements RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly now: () => number = Date.now) {}

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision> {
    const now = this.now();
    const windowMs = rule.windowSeconds * 1000;
    const recent = (this.hits.get(key) ?? []).filter((time) => now - time < windowMs);

    if (recent.length >= rule.limit) {
      // Déblocage : quand la plus ancienne requête de la fenêtre en sort.
      const oldest = recent[0] ?? now;
      this.hits.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      };
    }

    recent.push(now);
    this.hits.set(key, recent);
    this.purge(now, windowMs);
    return { allowed: true, remaining: rule.limit - recent.length, retryAfterSeconds: 0 };
  }

  /** Oublie tous les compteurs (ou ceux d'une clé) : utile entre deux tests. */
  reset(key?: string): void {
    if (key === undefined) this.hits.clear();
    else this.hits.delete(key);
  }

  /** Évite la croissance sans limite de la table en développement. */
  private purge(now: number, windowMs: number): void {
    if (this.hits.size < 5000) return;
    for (const [key, times] of this.hits) {
      if (times.every((time) => now - time >= windowMs)) this.hits.delete(key);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// Application d'une règle : clé composée, repli ouvert ou fermé
// ---------------------------------------------------------------------------------------------------------

export type RateLimitInput = {
  limiter: RateLimiter;
  rule: RateLimitRule;
  /** Route ou action protégée, par exemple « auth.login » ou « POST /api/upload ». */
  route: string;
  /** Adresse IP du client (voir client-ip.ts). */
  ip: string;
  /** Identifiant de saisie (e-mail...) ou de l'utilisateur ; condensé avant usage. Absent : « anonyme ». */
  identifier?: string | undefined;
  /** Clé HMAC : SECURITY_HMAC_KEY en production. */
  hmacKey: string;
  /** Délai maximal d'attente du magasin avant de le déclarer indisponible. */
  timeoutMs?: number;
};

/** Clé composée `règle | route | identifiant condensé | IP condensée`. Aucune donnée personnelle en clair. */
export function buildRateLimitKey(
  input: Pick<RateLimitInput, 'rule' | 'route' | 'ip' | 'identifier' | 'hmacKey'>,
): string {
  const identifier = input.identifier
    ? hmacHex(input.hmacKey, `id:${normalizeIdentifier(input.identifier)}`)
    : 'anonymous';
  const ip = hmacHex(input.hmacKey, `ip:${input.ip}`);
  return [input.rule.name, input.route, identifier, ip].join('|');
}

const DEFAULT_STORE_TIMEOUT_MS = 1500;
/** Attente suggérée au client quand le magasin est indisponible en mode fermé. */
const UNAVAILABLE_RETRY_SECONDS = 30;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Délai du magasin de limitation dépassé')),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('Erreur du magasin de limitation'));
      },
    );
  });
}

/**
 * Applique une règle : décompte la requête et décide. Si le magasin échoue ou tarde, la règle choisit :
 *  - « closed » : la requête est REFUSÉE (une attaque par force brute ne doit pas profiter d'une panne) ;
 *  - « open » : la requête est ACCEPTÉE et l'incident est journalisé (la lecture publique reste disponible).
 */
export async function checkRateLimit(input: RateLimitInput): Promise<RateLimitDecision> {
  const key = buildRateLimitKey(input);
  let decision: RateLimitDecision;
  try {
    decision = await withTimeout(
      input.limiter.consume(key, input.rule),
      input.timeoutMs ?? DEFAULT_STORE_TIMEOUT_MS,
    );
  } catch (error) {
    // L'incident est journalisé dans les deux modes : une indisponibilité du limiteur se supervise.
    logger.error('rate_limit_store_unavailable', {
      rule: input.rule.name,
      route: input.route,
      failureMode: input.rule.failureMode,
      ipHash: hmacHex(input.hmacKey, `ip:${input.ip}`),
      cause: error,
    });
    if (input.rule.failureMode === 'open') {
      return { allowed: true, remaining: 0, retryAfterSeconds: 0, degraded: true };
    }
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: UNAVAILABLE_RETRY_SECONDS,
      degraded: true,
    };
  }

  // Un refus normal est journalisé (niveau « warn ») : la supervision compte ces refus et alerte en cas de pic (phase 31).
  // Ni adresse IP en clair ni identifiant : la règle, la route et l'empreinte de l'IP suffisent à comprendre une attaque.
  if (!decision.allowed) {
    logger.warn('rate_limited', {
      rule: input.rule.name,
      route: input.route,
      ipHash: hmacHex(input.hmacKey, `ip:${input.ip}`),
    });
  }
  return decision;
}

/** Comme `checkRateLimit`, mais lève `RateLimitedError` si la requête est refusée. */
export async function enforceRateLimit(input: RateLimitInput): Promise<RateLimitDecision> {
  const decision = await checkRateLimit(input);
  if (!decision.allowed) {
    throw new RateLimitedError(
      decision.retryAfterSeconds,
      decision.degraded
        ? 'Limiteur indisponible (mode fermé)'
        : `Limite « ${input.rule.name} » atteinte`,
    );
  }
  return decision;
}
