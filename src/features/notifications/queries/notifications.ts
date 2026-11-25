import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/database.types';
import { NOTIFICATION_LIST_LIMIT, type NotificationItem } from '../types/notification';

type DbClient = SupabaseClient<Database>;

/**
 * Lectures des notifications d'un utilisateur. Elles se font avec le client DE L'UTILISATEUR : la RLS ne lui renvoie QUE ses
 * propres lignes (politique `notifications_select_own`) ; le filtre sur `user_id` ci-dessous n'est qu'un second garde-fou et une aide
 * pour l'index. Seul le canal « in_app » est affiché : les lignes du canal « email » sont la file d'envoi du serveur.
 */

function readPayload(payload: unknown): { days: number | null; expiresAt: string | null } {
  if (typeof payload !== 'object' || payload === null) return { days: null, expiresAt: null };
  const record = payload as Record<string, unknown>;
  const days =
    typeof record.days === 'number' && Number.isInteger(record.days) ? record.days : null;
  const expiresAt =
    typeof record.expires_at === 'string' && !Number.isNaN(Date.parse(record.expires_at))
      ? record.expires_at
      : null;
  return { days, expiresAt };
}

/** Les notifications les plus récentes de l'utilisateur (au plus cinquante), des plus récentes aux plus anciennes. */
export async function listNotifications(
  supabase: DbClient,
  userId: string,
): Promise<NotificationItem[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('id, type, payload, read_at, created_at, restaurant_id, restaurants(name)')
    .eq('user_id', userId)
    .eq('channel', 'in_app')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(NOTIFICATION_LIST_LIMIT);
  if (error) throw new Error(`Lecture des notifications impossible (code ${error.code})`);

  return data.map((row): NotificationItem => {
    const restaurant = Array.isArray(row.restaurants) ? row.restaurants[0] : row.restaurants;
    const { days, expiresAt } = readPayload(row.payload);
    return {
      id: row.id,
      type: row.type,
      restaurantName: restaurant?.name ?? null,
      restaurantId: row.restaurant_id,
      days,
      expiresAt,
      readAt: row.read_at,
      createdAt: row.created_at,
    };
  });
}

/** Nombre de notifications non lues de l'utilisateur (canal « in_app »). */
export async function countUnreadNotifications(
  supabase: DbClient,
  userId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('channel', 'in_app')
    .is('read_at', null);
  if (error) throw new Error(`Comptage des notifications impossible (code ${error.code})`);
  return count ?? 0;
}
