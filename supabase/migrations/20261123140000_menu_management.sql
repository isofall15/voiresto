-- Gestion des menus par leur propriétaire (prompt 15) : miniature de la photo d'un menu.
--
-- But : la photo d'un menu (une seule image, carrée) s'affiche en petit dans la liste des menus du restaurateur (jusqu'à quinze
-- par service, soixante par restaurant) et sur les pages publiques. Sur un réseau faible, on ne charge pas soixante images de
-- 200 Kio : chaque menu garde donc, comme les photos d'un restaurant (migration « restaurant_management »), une MINIATURE de
-- 400 px, au même format de chemin dans le seau « menu-photos » (« {restaurant_id}/{uuid}.{extension} »).
--
-- Rien d'autre ne change : la limite de quinze menus par catégorie (déclencheur de la phase 7, verrou sur la ligne de la
-- catégorie), la cohérence entre la catégorie et le restaurant (clé étrangère composite) et les politiques d'accès de la phase 8
-- couvrent déjà la gestion des menus.

alter table public.restaurant_menus add column thumbnail_path text;

alter table public.restaurant_menus
  add constraint restaurant_menus_thumbnail_path_check check (
    thumbnail_path is null
    or (
      thumbnail_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
      and starts_with(thumbnail_path, restaurant_id::text || '/')
      -- Une miniature n'existe qu'avec sa photo, et c'est un autre fichier.
      and photo_path is not null
      and thumbnail_path <> photo_path
    )
  );

alter table public.restaurant_menus
  add constraint restaurant_menus_thumbnail_path_key unique (thumbnail_path);

comment on column public.restaurant_menus.thumbnail_path is
  'Chemin de la miniature (400 px de large) de la photo du menu dans le seau « menu-photos », facultatif ; n''existe qu''avec photo_path.';

-- La photo et sa miniature se posent ensemble, par le serveur, après contrôle des fichiers : mêmes droits que « photo_path ».
grant insert (thumbnail_path) on public.restaurant_menus to authenticated;
grant update (thumbnail_path) on public.restaurant_menus to authenticated;
