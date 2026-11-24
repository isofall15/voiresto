import type { PublicDish, PublicRestaurantSnapshot, PublicService } from '../types/public-pages';

/** Jeu de données des tests des pages publiques : un restaurant complet (photos, quatre services dont deux sans plat). */

export const dish = (index: number, patch: Partial<PublicDish> = {}): PublicDish => ({
  id: `66000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  name: `Plat ${index}`,
  description: null,
  photoUrl: null,
  ...patch,
});

const SERVICE_NUMBERS = { breakfast: 1, lunch: 2, snack: 3, dinner: 4 } as const;

export const service = (kind: PublicService['kind'], patch: Partial<PublicService> = {}): PublicService => ({
  id: `44000000-0000-4000-8000-${String(SERVICE_NUMBERS[kind]).padStart(12, '0')}`,
  kind,
  startTime: null,
  endTime: null,
  menus: [],
  ...patch,
});

export function restaurantSnapshot(patch: Partial<PublicRestaurantSnapshot> = {}): PublicRestaurantSnapshot {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'chez-awa-k3j9x2',
    name: 'Chez Awa',
    description: 'Cuisine *sénégalaise* maison\n- thiéboudienne\n- yassa',
    timezone: 'Africa/Dakar',
    phoneCountryCode: '221',
    phoneNumber: '77 123 45 67',
    neighborhood: 'Plateau',
    manualLocality: null,
    place: {
      country: { name: 'SN', translations: { fr: 'Sénégal', en: 'Senegal' } },
      region: { name: 'Dakar', translations: {} },
      department: { name: 'Dakar', translations: {} },
      arrondissement: null,
      commune: null,
      locality: null,
    },
    photos: [
      { id: '55000000-0000-4000-8000-000000000001', alt: 'Chez Awa', isPrimary: true, position: 0, width: 1200, height: 900, thumbnailUrl: 'https://exemple.test/t1.webp', fullUrl: 'https://exemple.test/p1.webp' },
      { id: '55000000-0000-4000-8000-000000000002', alt: 'Chez Awa', isPrimary: false, position: 1, width: 1200, height: 900, thumbnailUrl: 'https://exemple.test/t2.webp', fullUrl: 'https://exemple.test/p2.webp' },
      { id: '55000000-0000-4000-8000-000000000003', alt: 'Chez Awa', isPrimary: false, position: 2, width: 1200, height: 900, thumbnailUrl: 'https://exemple.test/t3.webp', fullUrl: 'https://exemple.test/p3.webp' },
    ],
    services: [
      service('lunch', { startTime: '11:00', endTime: '15:00', menus: Array.from({ length: 6 }, (_, index) => dish(index + 1)) }),
      service('dinner', { startTime: '22:00', endTime: '02:00', menus: [dish(7, { name: 'Dîner du soir' })] }),
    ],
    ...patch,
  };
}
