-- Contenu d'un restaurant : photos, catégories de menu (par service) et menus.
--
-- But : les photos (une seule photo principale), les quatre services de repas avec leurs horaires, et les menus
-- (propositions de plats ou de formules) rattachés à un service du même restaurant, dans la limite de 15 par
-- catégorie (donc 60 par restaurant).
--
-- Dépendances sans valeur propre : leur suppression suit celle du restaurant (ON DELETE CASCADE). Un restaurant
-- n'est jamais supprimé physiquement en production (archivage) : le CASCADE ne sert qu'à la cohérence.
-- Sécurité : RLS activée et forcée, sans politique (les politiques viendront au prompt 08). Textes en texte brut :
-- jamais de HTML (« < » et « > » refusés).

-- Photos du restaurant.
create table public.restaurant_photos (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  -- Chemin dans le seau de stockage : « {restaurant_id}/{uuid}.{extension} », nom généré par le serveur.
  storage_path text not null,
  position smallint not null default 0,
  is_primary boolean not null default false,
  -- Texte alternatif de l'image (accessibilité), obligatoire.
  alt_text text not null,
  content_type text not null,
  width integer not null,
  height integer not null,
  byte_size integer not null,
  created_at timestamptz not null default now(),

  constraint restaurant_photos_storage_path_key unique (storage_path),
  constraint restaurant_photos_storage_path_check check (
    storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
    and starts_with(storage_path, restaurant_id::text || '/')
  ),
  constraint restaurant_photos_position_check check (position between 0 and 1000),
  constraint restaurant_photos_alt_text_check check (
    alt_text = btrim(alt_text) and char_length(alt_text) between 1 and 200 and alt_text !~ '[<>\x01-\x1f\x7f]'
  ),
  constraint restaurant_photos_content_type_check check (content_type in ('image/webp', 'image/jpeg', 'image/png')),
  constraint restaurant_photos_dimensions_check check (width between 1 and 10000 and height between 1 and 10000),
  -- 20 Mio au plus ; la limite réelle est celle du seau de stockage (revérifiée côté serveur).
  constraint restaurant_photos_byte_size_check check (byte_size between 1 and 20971520)
);

comment on table public.restaurant_photos is 'Photos d''un restaurant ; une seule photo principale.';
comment on column public.restaurant_photos.storage_path is 'Chemin dans le seau de stockage : {restaurant_id}/{uuid}.{extension}.';
comment on column public.restaurant_photos.alt_text is 'Texte alternatif de l''image, obligatoire.';
comment on column public.restaurant_photos.byte_size is 'Poids du fichier en octets (20 Mio au plus).';

-- Une seule photo principale par restaurant : garanti par un index unique partiel.
create unique index restaurant_photos_one_primary_key
  on public.restaurant_photos (restaurant_id) where is_primary;
create index restaurant_photos_restaurant_position_idx
  on public.restaurant_photos (restaurant_id, position);

-- Catégories de menu : une ligne par restaurant et par service de repas.
create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  kind public.meal_service not null,
  -- Heures locales du restaurant (fuseau « restaurants.timezone »), sans date.
  start_time time,
  end_time time,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint menu_categories_restaurant_kind_key unique (restaurant_id, kind),
  -- Nécessaire à la clé étrangère composite des menus (même restaurant).
  constraint menu_categories_id_restaurant_key unique (id, restaurant_id),
  constraint menu_categories_times_pair_check check ((start_time is null) = (end_time is null)),
  constraint menu_categories_times_distinct_check check (start_time is null or start_time <> end_time),
  constraint menu_categories_active_needs_times_check check (not is_active or start_time is not null)
);

comment on table public.menu_categories is 'Service de repas d''un restaurant (petit déjeuner, déjeuner, goûter, dîner) et ses horaires.';
comment on column public.menu_categories.end_time is
  'Heure de fin. Si elle précède l''heure de début, le service se termine le lendemain (par exemple 22:00 à 02:00). Début et fin ne sont jamais égaux.';
comment on column public.menu_categories.start_time is 'Heure de début (heure locale du restaurant).';

create trigger menu_categories_set_updated_at
  before update on public.menu_categories
  for each row execute function private.set_updated_at();

-- Menus : propositions de plats ou de formules.
create table public.restaurant_menus (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  category_id uuid not null,
  name text not null,
  -- Texte simple avec mise en forme limitée (sauts de ligne) : jamais de HTML.
  description text,
  photo_path text,
  is_active boolean not null default true,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- La catégorie appartient au même restaurant que le menu.
  constraint restaurant_menus_category_fkey
    foreign key (category_id, restaurant_id) references public.menu_categories (id, restaurant_id)
    on delete cascade,
  constraint restaurant_menus_name_check check (
    name = btrim(name) and char_length(name) between 1 and 120 and name !~ '[<>\x01-\x1f\x7f]'
  ),
  constraint restaurant_menus_description_check check (
    description is null
    or (char_length(description) <= 1000 and description !~ '[<>\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')
  ),
  constraint restaurant_menus_photo_path_check check (
    photo_path is null
    or (
      photo_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
      and starts_with(photo_path, restaurant_id::text || '/')
    )
  ),
  constraint restaurant_menus_position_check check (position between 0 and 1000)
);

comment on table public.restaurant_menus is 'Menu au sens du cahier : une proposition de plat ou de formule, dans une catégorie de service.';
comment on column public.restaurant_menus.description is 'Texte simple (sauts de ligne autorisés), jamais de HTML.';
comment on column public.restaurant_menus.photo_path is 'Chemin de la photo du menu dans le seau de stockage, facultatif.';

create index restaurant_menus_category_position_idx on public.restaurant_menus (category_id, position);
create index restaurant_menus_restaurant_id_idx on public.restaurant_menus (restaurant_id);

create trigger restaurant_menus_set_updated_at
  before update on public.restaurant_menus
  for each row execute function private.set_updated_at();

-- Limite de 15 menus par catégorie (donc 60 par restaurant : quatre services). Tous les menus comptent, actifs ou
-- non. PROTECTION CONTRE LES ACCÈS CONCURRENTS : la ligne de la catégorie est verrouillée (FOR UPDATE) avant le
-- comptage. Deux insertions simultanées dans la même catégorie s'exécutent donc l'une après l'autre : la seconde
-- voit le menu de la première et ne peut pas dépasser la limite. SECURITY DEFINER : le verrou et le comptage ne
-- dépendent pas des droits (verrouiller une ligne exige le droit UPDATE) de l'appelant.
create or replace function private.enforce_menu_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if tg_op = 'UPDATE' and new.category_id is not distinct from old.category_id then
    return new;
  end if;

  perform 1
  from public.menu_categories as c
  where c.id = new.category_id
  for update;

  select pg_catalog.count(*) into v_count
  from public.restaurant_menus as m
  where m.category_id = new.category_id;

  if v_count >= 15 then
    raise exception 'Limite atteinte : 15 menus au plus par catégorie.'
      using errcode = '23514', hint = 'Supprimer ou déplacer un menu avant d''en ajouter un autre.';
  end if;
  return new;
end;
$$;

create trigger restaurant_menus_enforce_limit
  before insert or update of category_id on public.restaurant_menus
  for each row execute function private.enforce_menu_limit();

revoke all on function private.enforce_menu_limit() from public;

alter table public.restaurant_photos enable row level security;
alter table public.restaurant_photos force row level security;
alter table public.menu_categories enable row level security;
alter table public.menu_categories force row level security;
alter table public.restaurant_menus enable row level security;
alter table public.restaurant_menus force row level security;
