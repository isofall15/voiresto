import 'server-only';
import { ForbiddenError } from '@/lib/security/errors';
import type { DbClient } from '@/lib/security/identity';
import { generateSlug } from './slug';
import type { toRestaurantColumns } from './restaurant-columns';

/** Nombre d'essais si la base signale un identifiant d'URL déjà pris (suffixe aléatoire : un doublon est très improbable). */
const SLUG_ATTEMPTS = 5;

/**
 * Crée la fiche d'un restaurant avec le client DE L'UTILISATEUR : la RLS s'applique (`restaurants_insert_own` : propriétaire =
 * identité authentifiée, compte actif, rôle restaurateur) et la base ne laisse créer qu'un BROUILLON non visible (aucun droit
 * sur le statut, la visibilité ni les dates). L'identifiant du propriétaire est celui de la session, jamais une valeur reçue.
 * L'abonnement « en attente » et les quatre services de repas sont créés par la base.
 *
 * Retourne l'identifiant du restaurant créé.
 */
export async function insertRestaurant(
  supabase: DbClient,
  ownerId: string,
  columns: ReturnType<typeof toRestaurantColumns>,
  timezone: string,
): Promise<string> {
  for (let attempt = 1; attempt <= SLUG_ATTEMPTS; attempt++) {
    const { data, error } = await supabase
      .from('restaurants')
      .insert({
        ...columns,
        owner_id: ownerId,
        slug: generateSlug(columns.name),
        timezone,
      })
      .select('id')
      .single();
    if (!error) return data.id;

    // 23505 : identifiant d'URL déjà pris (autre unicité : erreur réelle).
    if (error.code === '23505' && error.message.includes('restaurants_slug_key')) continue;
    // 42501 : la RLS ou un déclencheur refuse (compte suspendu, rôle insuffisant).
    if (error.code === '42501') throw new ForbiddenError('Création de restaurant refusée');
    throw new Error(`Création du restaurant impossible (code ${error.code})`);
  }
  throw new Error('Création du restaurant impossible : identifiant d’URL toujours pris');
}
