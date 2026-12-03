import 'server-only';
import { cache } from 'react';
import { z } from 'zod';
import { isAdminSecondFactorRequired } from '@/lib/env/safety';
import { createClient } from '@/lib/supabase/server';
import {
  ForbiddenError,
  NotFoundError,
  SecondFactorRequiredError,
  SessionExpiredError,
  UnauthenticatedError,
} from './errors';
import {
  holdsPermission,
  loadIdentity,
  ownsRestaurant,
  type DbClient,
  type Identity,
} from './identity';
import type { AppRole, PermissionCode } from './permissions';
import { currentSessionMaxAgeSeconds, readSessionActivity } from './session-cookie';
import { evaluateSession, idleLimitSecondsFor } from './session-activity';

/**
 * Gardes côté serveur (docs/security.md, section 3). Elles sont appelées au DÉBUT de chaque page privée, de chaque
 * action serveur et de chaque route API : le proxy ne fait que compléter, il ne remplace jamais une garde.
 *
 *  - elles authentifient avec `auth.getUser()` (qui interroge le service d'authentification) et JAMAIS avec
 *    `getSession()` seul, dont le contenu (un cookie) n'est pas une preuve d'identité ;
 *  - elles vérifient le rôle, la permission et la propriété DANS LA BASE, avec le client de l'utilisateur (RLS) ;
 *  - elles lèvent une erreur TYPÉE : `UnauthenticatedError` (401), `ForbiddenError` (403), `NotFoundError` (404) ;
 *  - une erreur de lecture lève aussi : l'accès n'est jamais accordé par défaut.
 *
 * Une ressource d'autrui répond « introuvable », indiscernable d'une ressource inexistante.
 */
export type AuthContext = {
  userId: string;
  /** Rôles du compte (compte actif garanti : un compte suspendu est refusé avant d'arriver ici). */
  roles: AppRole[];
  /** Client Supabase de l'utilisateur : la RLS s'applique à son identité. */
  supabase: DbClient;
};

/**
 * Authentifie l'appelant. Refuse un compte inconnu de l'application ou suspendu, et une session EXPIRÉE selon la politique
 * de l'application (session-activity.ts : inactivité de 7 jours pour un restaurateur, de 30 minutes pour un administrateur,
 * durée absolue maximale) : `SessionExpiredError`, traitée comme « non authentifié ».
 *
 * Mémorisée pour la durée d'un rendu (`cache` de React) : le gabarit de l'espace privé et sa page l'appellent tous les deux
 * sans payer deux fois l'appel au service d'authentification et les lectures de la base.
 */
export const requireUser = cache(async (): Promise<AuthContext> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new UnauthenticatedError('Aucun utilisateur authentifié');

  const identity: Identity = await loadIdentity(supabase, data.user.id);
  if (!identity.active) throw new ForbiddenError('Compte suspendu ou sans profil');

  // Le cookie d'activité se lit APRÈS l'identité : la limite d'inactivité dépend des rôles ACTUELS du compte.
  const verdict = evaluateSession(await readSessionActivity(), Date.now(), {
    userId: data.user.id,
    roleIdleSeconds: idleLimitSecondsFor(identity.roles),
    maxAgeSeconds: currentSessionMaxAgeSeconds(),
  });
  if (!verdict.valid) throw new SessionExpiredError(verdict.reason);

  return { userId: data.user.id, roles: identity.roles, supabase };
});

/** Rôles qui exercent des droits d'administration : double authentification exigée (docs/security.md, section 29). */
const ADMIN_ROLES: readonly AppRole[] = ['admin', 'superadmin'];

export function isAdministrator(roles: readonly AppRole[]): boolean {
  return roles.some((role) => ADMIN_ROLES.includes(role));
}

/**
 * Exige une session à deux facteurs (niveau « aal2 » du jeton, lu et vérifié par `auth.getClaims()`), sauf dispense locale
 * explicite (ADMIN_MFA_DISABLED). La base applique sa propre règle : ce contrôle-ci donne la redirection et le refus clair.
 */
async function assertSecondFactor(context: AuthContext): Promise<void> {
  if (!isAdminSecondFactorRequired(process.env)) return;
  const { data, error } = await context.supabase.auth.getClaims();
  if (error || data?.claims.aal !== 'aal2') throw new SecondFactorRequiredError();
}

/** Exige un rôle précis (rôle exact : « superadmin » n'implique pas « admin »). */
export async function requireRole(role: AppRole): Promise<AuthContext> {
  const context = await requireUser();
  if (!context.roles.includes(role)) throw new ForbiddenError(`Rôle « ${role} » requis`);
  if (ADMIN_ROLES.includes(role)) await assertSecondFactor(context);
  return context;
}

/**
 * Exige un compte d'administration (« admin » OU « superadmin ») à deux facteurs, sans permission particulière : le gabarit
 * de l'espace d'administration. Chaque page et chaque action exigent EN PLUS leur permission précise.
 */
export async function requireAdmin(): Promise<AuthContext> {
  const context = await requireUser();
  if (!isAdministrator(context.roles)) throw new ForbiddenError('Compte d’administration requis');
  await assertSecondFactor(context);
  return context;
}

/** Exige une permission du catalogue (superadministrateur d'office, administrateur si elle lui est accordée). */
export async function requirePermission(permission: PermissionCode): Promise<AuthContext> {
  const context = await requireUser();
  // AVANT la lecture des permissions : sans second facteur, la base n'ouvre plus rien à un administrateur.
  if (isAdministrator(context.roles)) await assertSecondFactor(context);
  const identity: Identity = { active: true, roles: context.roles };
  if (!(await holdsPermission(context.supabase, context.userId, identity, permission))) {
    throw new ForbiddenError(`Permission « ${permission} » requise`);
  }
  return context;
}

const restaurantIdSchema = z.uuid();

/** Vérifie, pour un contexte déjà authentifié, que le restaurant appartient à l'utilisateur. */
export async function assertRestaurantOwnership(
  context: AuthContext,
  restaurantId: string,
): Promise<void> {
  // Un identifiant mal formé n'atteint jamais la base ; la réponse est la même que pour un restaurant inexistant.
  if (!restaurantIdSchema.safeParse(restaurantId).success) {
    throw new NotFoundError('Identifiant de restaurant invalide');
  }
  if (!(await ownsRestaurant(context.supabase, context.userId, restaurantId))) {
    throw new NotFoundError('Restaurant inexistant ou appartenant à un autre utilisateur');
  }
}

/** Authentifie l'appelant puis exige qu'il soit propriétaire du restaurant (sinon « introuvable »). */
export async function requireRestaurantOwnership(
  restaurantId: string,
): Promise<AuthContext & { restaurantId: string }> {
  const context = await requireUser();
  await assertRestaurantOwnership(context, restaurantId);
  return { ...context, restaurantId };
}
