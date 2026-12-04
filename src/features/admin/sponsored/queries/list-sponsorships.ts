import 'server-only';
import { z } from 'zod';
import type { DbClient } from '@/lib/security/identity';
import { SPONSORSHIPS_PAGE_SIZE } from '../schemas/sponsorship';
import { sponsorshipState, type SponsorshipState } from '../services/sponsorship-state';

/**
 * Mises en avant vues par l'administration. La fonction SQL exige « ads:manage » et ne rend que le nom du restaurant, son
 * identifiant d'adresse et les dates : cette permission ne donne pas accès aux fiches.
 */
export type AdminSponsorship = {
  id: string;
  restaurantName: string;
  restaurantSlug: string;
  state: SponsorshipState;
  startsAt: string;
  endsAt: string;
  /** Offerte par l'administration (sinon payée par le restaurateur). */
  offered: boolean;
};

export type AdminSponsorshipPage = {
  sponsorships: AdminSponsorship[];
  total: number;
  page: number;
  pageCount: number;
};

const row = z.object({
  id: z.string(),
  restaurant_name: z.string(),
  restaurant_slug: z.string(),
  status: z.enum(['pending', 'active', 'ended', 'canceled']),
  starts_at: z.string(),
  ends_at: z.string(),
  offered: z.boolean(),
  total_count: z.number(),
});

export async function listSponsorships(
  supabase: DbClient,
  page: number,
  now: number = Date.now(),
): Promise<AdminSponsorshipPage> {
  const { data, error } = await supabase.rpc('admin_list_sponsorships', {
    p_limit: SPONSORSHIPS_PAGE_SIZE,
    p_offset: (page - 1) * SPONSORSHIPS_PAGE_SIZE,
  });
  if (error) throw new Error(`Liste des mises en avant impossible (code ${error.code})`);
  const rows = z.array(row).parse(data);
  // Une page au-delà de la fin ne rend aucune ligne : on revient à la première.
  if (rows.length === 0 && page > 1) return listSponsorships(supabase, 1, now);

  const total = rows[0]?.total_count ?? 0;
  return {
    sponsorships: rows.map((value) => ({
      id: value.id,
      restaurantName: value.restaurant_name,
      restaurantSlug: value.restaurant_slug,
      state: sponsorshipState(value.status, value.starts_at, value.ends_at, now),
      startsAt: value.starts_at,
      endsAt: value.ends_at,
      offered: value.offered,
    })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / SPONSORSHIPS_PAGE_SIZE)),
  };
}
