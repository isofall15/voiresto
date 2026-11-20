import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { ForbiddenError, NotFoundError, UnauthenticatedError } from './errors';
import {
  holdsPermission,
  loadIdentity,
  ownsRestaurant,
  type DbClient,
  type Identity,
} from './identity';
import type { AppRole, PermissionCode } from './permissions';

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

/** Authentifie l'appelant. Refuse un compte inconnu de l'application ou suspendu. */
export async function requireUser(): Promise<AuthContext> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new UnauthenticatedError('Aucun utilisateur authentifié');

  const identity: Identity = await loadIdentity(supabase, data.user.id);
  if (!identity.active) throw new ForbiddenError('Compte suspendu ou sans profil');

  return { userId: data.user.id, roles: identity.roles, supabase };
}

/** Exige un rôle précis (rôle exact : « superadmin » n'implique pas « admin »). */
export async function requireRole(role: AppRole): Promise<AuthContext> {
  const context = await requireUser();
  if (!context.roles.includes(role)) throw new ForbiddenError(`Rôle « ${role} » requis`);
  return context;
}

/** Exige une permission du catalogue (superadministrateur d'office, administrateur si elle lui est accordée). */
export async function requirePermission(permission: PermissionCode): Promise<AuthContext> {
  const context = await requireUser();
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
