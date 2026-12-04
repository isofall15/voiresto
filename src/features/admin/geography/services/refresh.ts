import 'server-only';
import { revalidateTag } from 'next/cache';
import { GEOGRAPHY_CACHE_TAG } from '@/features/geography/queries/geography-reads';

/** Les listes publiques (pays, niveaux, zones) et les pages des restaurants relisent la géographie à la prochaine visite. */
export function refreshGeography(): void {
  revalidateTag(GEOGRAPHY_CACHE_TAG, { expire: 0 });
}
