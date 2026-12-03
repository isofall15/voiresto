import type { Database } from '@/lib/supabase/database.types';

export type RestaurantStatus = Database['public']['Enums']['restaurant_status'];
export type SubscriptionStatus = Database['public']['Enums']['subscription_status'];

/** Une ligne de la liste, telle que la requête la rend. */
export type AdminRestaurantRow = {
  id: string;
  name: string;
  slug: string;
  status: RestaurantStatus;
  is_publicly_visible: boolean;
  deactivated_by_admin_at: string | null;
  neighborhood: string;
  created_at: string;
  countries: { iso2: string; names: Record<string, string> } | null;
  commune: { name: string } | null;
  subscriptions: { status: SubscriptionStatus; expires_at: string | null } | null;
};

export type AdminRestaurantPage = {
  restaurants: AdminRestaurantRow[];
  total: number;
  page: number;
  pageCount: number;
};

export type AdminRestaurantDetail = {
  id: string;
  name: string;
  slug: string;
  status: RestaurantStatus;
  visible: boolean;
  deactivatedByAdmin: boolean;
  description: string | null;
  descriptionHidden: boolean;
  countryId: string;
  countryNames: Record<string, string>;
  /** Noms des unités administratives, de la plus haute à la plus fine. */
  units: string[];
  neighborhood: string;
  manualLocality: string | null;
  phone: string;
  createdAt: string;
  publishedAt: string | null;
  reviewedAt: string | null;
  ownerId: string;
  /** Nom du propriétaire, seulement pour qui peut lire les comptes ; nul sinon. */
  ownerName: string | null;
  subscription: { id: string; status: SubscriptionStatus; expiresAt: string | null } | null;
  photos: { id: string; url: string; alt: string; hidden: boolean }[];
};

export type AdminMenu = {
  id: string;
  name: string;
  description: string | null;
  active: boolean;
  blocked: boolean;
  /** Adresse signée de la miniature, ou nul sans photo. */
  photo: string | null;
};

export type AdminMenuCategory = {
  id: string;
  kind: Database['public']['Enums']['meal_service'];
  active: boolean;
  blocked: boolean;
  menus: AdminMenu[];
};

export type AdminRestaurantMenus = {
  restaurantName: string | null;
  categories: AdminMenuCategory[];
};
