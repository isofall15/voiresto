/** Services de repas (énumération `meal_service` de la base), dans l'ordre de la journée : le cahier en prévoit quatre (partie 4.4). */
export const MEAL_SERVICES = ['breakfast', 'lunch', 'snack', 'dinner'] as const;
export type MealService = (typeof MEAL_SERVICES)[number];

/** Quinze menus au plus par catégorie, donc soixante par restaurant (cahier, partie 4.4) : appliqué par la base et par le serveur. */
export const MAX_MENUS_PER_CATEGORY = 15;

/** Photo d'un menu telle qu'on l'affiche : adresse signée (seau privé) et texte alternatif (le nom du menu). */
export type MenuPhotoView = { url: string; alt: string };

export type MenuView = {
  id: string;
  name: string;
  /** Texte simple (retours à la ligne, tirets, astérisques) : affiché par `RichDescription`. */
  description: string | null;
  isActive: boolean;
  position: number;
  categoryId: string;
  /** Miniature carrée (ou, à défaut, la photo) ; nulle s'il n'y en a pas. */
  photo: MenuPhotoView | null;
  /** Présent si l'administration a désactivé le menu. */
  blocked?: boolean;
};

export type CategoryView = {
  id: string;
  kind: MealService;
  /** « HH:MM » (heure locale du restaurant) ; nul tant que les horaires ne sont pas réglés. */
  startTime: string | null;
  endTime: string | null;
  isActive: boolean;
  menus: MenuView[];
  /** Présent si l'administration a désactivé le service. */
  blocked?: boolean;
};

/** Valeurs de départ du formulaire d'un menu (texte saisi). */
export type MenuFormValues = {
  name: string;
  description: string;
  categoryId: string;
  isActive: boolean;
};
