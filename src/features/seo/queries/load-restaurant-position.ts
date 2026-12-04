import 'server-only';
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { PUBLIC_REVALIDATE_SECONDS } from '@/features/public-pages/types/public-pages';
import { isPublicSlug, restaurantPageTag } from '@/lib/cache/restaurant-pages';
import { createPublicClient } from '@/lib/supabase/public';
import type { RestaurantPosition } from '../services/json-ld';

/**
 * Position du COMMERCE d'un restaurant éligible, pour ses données structurées (prompt 24). Lue à part : le cliché de la page
 * (load-public-restaurant.ts) ne la contient pas, et la page ne l'affiche pas. Même cache et même étiquette que la page. Une
 * position illisible ne casse jamais la page : les données structurées sont alors produites sans elle.
 */

const READ_TIMEOUT_MS = 5000;

const row = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export async function readRestaurantPosition(slug: string): Promise<RestaurantPosition | null> {
  const { data, error } = await createPublicClient()
    .from('public_restaurants')
    .select('latitude, longitude')
    .eq('slug', slug)
    .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
    .maybeSingle();
  if (error) throw new Error(`Lecture de la position impossible (code ${error.code})`);
  return data ? row.parse(data) : null;
}

export async function loadRestaurantPosition(slug: string): Promise<RestaurantPosition | null> {
  if (!isPublicSlug(slug)) return null;
  try {
    return await unstable_cache(() => readRestaurantPosition(slug), ['restaurant-position', slug], {
      revalidate: PUBLIC_REVALIDATE_SECONDS,
      tags: [restaurantPageTag(slug)],
    })();
  } catch {
    return null;
  }
}
