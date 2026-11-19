-- Restaurants : la fiche d'un établissement, sa localisation et ses garde-fous.
--
-- But : stocker un restaurant avec son propriétaire, sa localisation administrative (région à ville ou village,
-- selon les niveaux de son pays) et ses coordonnées GPS, son téléphone ou WhatsApp, son statut et sa visibilité.
-- Les règles de visibilité et de création de l'abonnement sont dans la migration « visibility_and_lifecycle ».
--
-- Sécurité :
--   - RLS activée et forcée, sans politique (les politiques viendront au prompt 08) ;
--   - un client ne peut ni choisir un statut autre que « draft » à la création, ni modifier ensuite le
--     propriétaire, le statut, la visibilité, les dates de publication et d'archivage ni les champs de
--     modération (déclencheurs de ce fichier) ; la RLS et les privilèges de colonnes compléteront au prompt 08 ;
--   - textes en texte brut : jamais de « < » ni de « > » (aucun HTML), ni de caractère de contrôle.

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  -- Propriétaire principal unique. Un restaurant n'est jamais supprimé physiquement (archivage) : RESTRICT.
  owner_id uuid not null references public.profiles (id) on delete restrict,
  -- Identifiant d'URL, en minuscules, unique ; immuable après la première publication.
  slug text not null,
  name text not null,
  description text,

  country_id uuid not null references public.countries (id) on delete restrict,
  -- Localisation administrative : une colonne par niveau du cahier. Un niveau absent du pays reste nul.
  region_id uuid references public.administrative_regions (id) on delete restrict,
  department_id uuid references public.administrative_regions (id) on delete restrict,
  arrondissement_id uuid references public.administrative_regions (id) on delete restrict,
  commune_id uuid references public.administrative_regions (id) on delete restrict,
  locality_id uuid references public.administrative_regions (id) on delete restrict,
  neighborhood text not null,
  -- Saisie contrôlée complémentaire : localité absente de la base. Le texte est validé ; la date de signalement
  -- (flagged_at) est posée par la base : l'administration modère ensuite (reviewed_at).
  manual_locality text,
  manual_locality_flagged_at timestamptz,
  manual_locality_reviewed_at timestamptz,

  -- Téléphone et WhatsApp : indicatif (chiffres, sans « + ») et numéro national (chiffres).
  phone_country_code text not null,
  phone_number text not null,

  -- Coordonnées en degrés décimaux (6 décimales : environ 11 cm), puis le point géographique déduit.
  latitude numeric(9, 6) not null,
  longitude numeric(9, 6) not null,
  location extensions.geography(Point, 4326) generated always as (
    extensions.st_setsrid(extensions.st_makepoint(longitude::double precision, latitude::double precision), 4326)::extensions.geography
  ) stored,

  status public.restaurant_status not null default 'draft',
  -- Visibilité publique : DÉRIVÉE (restaurant actif ET abonnement actif), recalculée par la base. Aucun rôle ne
  -- peut la fixer directement : toute valeur écrite est remplacée par la valeur calculée.
  is_publicly_visible boolean not null default false,
  -- Fuseau IANA du restaurant, par défaut celui du pays.
  timezone text not null,

  published_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint restaurants_slug_key unique (slug),
  constraint restaurants_slug_check check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 80),
  constraint restaurants_name_check check (
    name = btrim(name) and char_length(name) between 1 and 120 and name !~ '[<>\x01-\x1f\x7f]'
  ),
  constraint restaurants_description_check check (
    description is null
    or (char_length(description) <= 2000 and description !~ '[<>\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')
  ),
  constraint restaurants_neighborhood_check check (
    neighborhood = btrim(neighborhood) and char_length(neighborhood) between 1 and 120
    and neighborhood !~ '[<>\x01-\x1f\x7f]'
  ),
  constraint restaurants_manual_locality_check check (
    manual_locality is null
    or (
      manual_locality = btrim(manual_locality) and char_length(manual_locality) between 2 and 120
      and manual_locality !~ '[<>\x01-\x1f\x7f]'
      and locality_id is null
    )
  ),
  constraint restaurants_phone_country_code_check check (phone_country_code ~ '^[1-9][0-9]{0,3}$'),
  constraint restaurants_phone_number_check check (phone_number ~ '^[0-9]{4,14}$'),
  -- E.164 : au plus 15 chiffres au total.
  constraint restaurants_phone_length_check check (
    char_length(phone_country_code) + char_length(phone_number) between 7 and 15
  ),
  constraint restaurants_latitude_check check (latitude between -90 and 90),
  constraint restaurants_longitude_check check (longitude between -180 and 180),
  constraint restaurants_timezone_check check (timezone ~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+)+$'),
  constraint restaurants_archived_check check ((status = 'archived') = (archived_at is not null)),
  constraint restaurants_published_check check (status <> 'active' or published_at is not null),
  constraint restaurants_visible_check check (not is_publicly_visible or status = 'active')
);

comment on table public.restaurants is 'Fiche d''un restaurant : propriétaire, localisation, coordonnées GPS, statut et visibilité.';
comment on column public.restaurants.slug is 'Identifiant d''URL (minuscules, chiffres et tirets), unique ; immuable après la première publication.';
comment on column public.restaurants.region_id is 'Région (niveau « region » du pays), facultative si le pays n''a pas ce niveau.';
comment on column public.restaurants.locality_id is 'Ville ou village (niveau « locality » du pays).';
comment on column public.restaurants.manual_locality is 'Localité saisie à la main lorsqu''elle manque dans les données ; signalée à la modération.';
comment on column public.restaurants.manual_locality_flagged_at is 'Date du signalement à la modération (posée par la base).';
comment on column public.restaurants.phone_country_code is 'Indicatif téléphonique, chiffres seulement, sans « + ».';
comment on column public.restaurants.phone_number is 'Numéro national (chiffres seulement) ; téléphone et WhatsApp.';
comment on column public.restaurants.location is 'Point géographique WGS 84, déduit de la latitude et de la longitude.';
comment on column public.restaurants.is_publicly_visible is 'Dérivé : restaurant actif ET abonnement actif. Jamais modifiable directement.';
comment on column public.restaurants.timezone is 'Fuseau horaire IANA du restaurant (celui du pays par défaut).';

-- Index : proximité (restaurants visibles seulement), filtre par zone, recherche par nom, propriétaire, clés étrangères.
create index restaurants_location_visible_gist_idx
  on public.restaurants using gist (location) where is_publicly_visible;
create index restaurants_country_region_commune_idx
  on public.restaurants (country_id, region_id, commune_id);
create index restaurants_name_trgm_idx
  on public.restaurants using gin (name extensions.gin_trgm_ops);
create index restaurants_owner_id_idx on public.restaurants (owner_id);
create index restaurants_region_id_idx on public.restaurants (region_id) where region_id is not null;
create index restaurants_department_id_idx on public.restaurants (department_id) where department_id is not null;
create index restaurants_arrondissement_id_idx on public.restaurants (arrondissement_id) where arrondissement_id is not null;
create index restaurants_locality_id_idx on public.restaurants (locality_id) where locality_id is not null;
create index restaurants_commune_id_idx on public.restaurants (commune_id) where commune_id is not null;
create index restaurants_manual_locality_pending_idx
  on public.restaurants (manual_locality_flagged_at)
  where manual_locality is not null and manual_locality_reviewed_at is null;

-- Création par un client : brouillon uniquement, sans champ réservé au serveur.
create or replace function private.restaurants_guard_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (
       new.status <> 'draft'
       or new.is_publicly_visible
       or new.published_at is not null
       or new.archived_at is not null
       or new.manual_locality_flagged_at is not null
       or new.manual_locality_reviewed_at is not null
     ) then
    raise exception 'Un restaurant créé par un client est un brouillon : statut, visibilité et champs de modération sont réservés au serveur.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Valeurs déduites par la base : fuseau par défaut, dates de publication et d'archivage, signalement de la
-- localité saisie à la main, immutabilité du slug. SECURITY DEFINER : la lecture du pays ne doit pas dépendre des
-- droits de l'appelant.
create or replace function private.restaurants_prepare()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.timezone is null then
    select c.default_timezone into new.timezone
    from public.countries as c
    where c.id = new.country_id;
  end if;

  -- Première publication.
  if new.status = 'active' and new.published_at is null then
    new.published_at := pg_catalog.clock_timestamp();
  end if;

  -- Archivage : la date est posée au passage à « archived » et effacée si le restaurant est restauré.
  if new.status = 'archived' then
    if tg_op = 'INSERT' or old.status <> 'archived' or new.archived_at is null then
      new.archived_at := pg_catalog.clock_timestamp();
    end if;
  else
    new.archived_at := null;
  end if;

  if tg_op = 'UPDATE' then
    -- Le slug ne change plus une fois le restaurant publié (les liens partagés doivent rester valides).
    if old.published_at is not null and new.slug is distinct from old.slug then
      raise exception 'Le slug d''un restaurant déjà publié ne peut plus changer.'
        using errcode = '23514';
    end if;
  end if;

  -- Localité saisie à la main : signalée à la modération à chaque nouvelle saisie.
  if new.manual_locality is null then
    new.manual_locality_flagged_at := null;
    new.manual_locality_reviewed_at := null;
  elsif tg_op = 'INSERT' or new.manual_locality is distinct from old.manual_locality then
    new.manual_locality_flagged_at := pg_catalog.clock_timestamp();
    new.manual_locality_reviewed_at := null;
  end if;

  return new;
end;
$$;

-- Cohérence de la localisation administrative :
--  - chaque unité référencée appartient au pays du restaurant et à un niveau qui correspond à sa colonne
--    (région, département, arrondissement, commune, ville ou village) ;
--  - les unités choisies forment une chaîne : chacune est un ancêtre de la plus fine ;
--  - un niveau que le pays déclare obligatoire (country_admin_levels.is_required) est renseigné lorsque le
--    restaurant passe en attente de paiement ou actif.
create or replace function private.restaurants_validate_geography()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slots public.hierarchy_level[] := array['region', 'department', 'arrondissement', 'commune', 'locality']::public.hierarchy_level[];
  v_ids uuid[] := array[new.region_id, new.department_id, new.arrondissement_id, new.commune_id, new.locality_id];
  v_names text[] := array['region_id', 'department_id', 'arrondissement_id', 'commune_id', 'locality_id'];
  v_country uuid;
  v_level public.hierarchy_level;
  v_deepest uuid;
  v_ancestors uuid[];
  v_changed boolean;
  i integer;
begin
  for i in 1..5 loop
    if v_ids[i] is not null then
      select r.country_id, l.hierarchy_level into v_country, v_level
      from public.administrative_regions as r
      join public.country_admin_levels as l on l.id = r.level_id
      where r.id = v_ids[i];

      if not found then
        raise exception 'L''unité administrative référencée par « % » n''existe pas.', v_names[i]
          using errcode = '23503';
      end if;
      if v_country <> new.country_id then
        raise exception 'L''unité référencée par « % » appartient à un autre pays que le restaurant.', v_names[i]
          using errcode = '23503';
      end if;
      if v_level is distinct from v_slots[i] then
        raise exception 'La colonne « % » doit référencer une unité de niveau « % ».', v_names[i], v_slots[i]
          using errcode = '23514';
      end if;
      v_deepest := v_ids[i];
    end if;
  end loop;

  -- Chaîne cohérente : toutes les unités choisies sont des ancêtres (ou l'unité) de la plus fine.
  if v_deepest is not null then
    with recursive chain as (
      select r.id, r.parent_id from public.administrative_regions as r where r.id = v_deepest
      union all
      select p.id, p.parent_id from public.administrative_regions as p join chain on p.id = chain.parent_id
    )
    select pg_catalog.array_agg(chain.id) into v_ancestors from chain;

    for i in 1..5 loop
      if v_ids[i] is not null and not (v_ids[i] = any (v_ancestors)) then
        raise exception 'La localisation est incohérente : « % » n''est pas un ancêtre de l''unité la plus fine.', v_names[i]
          using errcode = '23514';
      end if;
    end loop;
  end if;

  -- Niveaux obligatoires du pays, exigés à l'entrée en attente de paiement ou à l'activation.
  if new.status in ('pending_payment', 'active') then
    v_changed := tg_op = 'INSERT';
    if tg_op = 'UPDATE' then
      v_changed := new.status is distinct from old.status
        or new.country_id is distinct from old.country_id
        or v_ids is distinct from array[old.region_id, old.department_id, old.arrondissement_id, old.commune_id, old.locality_id];
    end if;

    if v_changed then
      for i in 1..5 loop
        if v_ids[i] is null and exists (
          select 1 from public.country_admin_levels as l
          where l.country_id = new.country_id and l.hierarchy_level = v_slots[i] and l.is_required
        ) then
          raise exception 'Le niveau « % » est obligatoire dans ce pays : « % » doit être renseigné.', v_slots[i], v_names[i]
            using errcode = '23514';
        end if;
      end loop;
    end if;
  end if;

  return new;
end;
$$;

-- Ordre d'exécution des déclencheurs « avant » : par nom. Les gardes passent d'abord (elles comparent les
-- valeurs envoyées par le client), puis les valeurs déduites, puis les contrôles de cohérence, puis updated_at.
create trigger restaurants_a_guard_insert
  before insert on public.restaurants
  for each row execute function private.restaurants_guard_insert();

create trigger restaurants_a_guard_update
  before update on public.restaurants
  for each row execute function private.guard_server_columns(
    'owner_id', 'status', 'is_publicly_visible', 'published_at', 'archived_at',
    'manual_locality_flagged_at', 'manual_locality_reviewed_at'
  );

create trigger restaurants_b_prepare
  before insert or update on public.restaurants
  for each row execute function private.restaurants_prepare();

create trigger restaurants_c_geography
  before insert or update on public.restaurants
  for each row execute function private.restaurants_validate_geography();

create trigger restaurants_c_timezone
  before insert or update of timezone on public.restaurants
  for each row execute function private.assert_valid_timezone('timezone');

create trigger restaurants_z_updated_at
  before update on public.restaurants
  for each row execute function private.set_updated_at();

revoke all on function private.restaurants_guard_insert() from public;
revoke all on function private.restaurants_prepare() from public;
revoke all on function private.restaurants_validate_geography() from public;

alter table public.restaurants enable row level security;
alter table public.restaurants force row level security;
