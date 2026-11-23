import type { IconName } from '@/components/ui/icon-data';
import type { MealService } from '../types/menu';

/** Un pictogramme par service de repas : tasse (petit déjeuner), soleil (déjeuner), biscuit (goûter), lune (dîner). */
export const CATEGORY_ICONS: Record<MealService, IconName> = {
  breakfast: 'coffee',
  lunch: 'sun',
  snack: 'cookie',
  dinner: 'moon',
};
