-- Subdivisions administratives : table hiérarchique auto-référencée.
--
-- But : représenter, dans une seule table, les subdivisions de tous les pays (région, département,
-- arrondissement, commune, ville ou village, selon ce que chaque pays possède : country_admin_levels), sans
-- imposer de niveau inexistant (docs/geography-strategy.md). Les données sont importées au prompt 13.
--
-- Garanties de la base :
--   - le parent appartient au même pays (clé étrangère composite) ;
--   - le niveau appartient au même pays (clé étrangère composite) ;
--   - le niveau du parent est strictement plus haut que celui de l'enfant : une hiérarchie sans cycle ;
--   - une unité sans parent est du premier niveau du pays.
-- Sécurité : RLS activée et forcée, sans politique (les politiques viendront au prompt 08).

create table public.administrative_regions (
  id uuid primary key default gen_random_uuid(),
  country_id uuid not null references public.countries (id) on delete restrict,
  parent_id uuid,
  level_id uuid not null,
  -- Code officiel de la source (par exemple le code de lieu OCHA) ; nul si la source n'en fournit pas.
  code text,
  -- Nom officiel, tel que publié par la source.
  name text not null,
  -- Noms par langue de l'interface ({"fr": "...", "ar": "..."}) ; à défaut, le nom officiel est affiché.
  translations jsonb not null default '{}'::jsonb,
  -- Provenance : source des données et version de cette source (obligatoires : aucune donnée sans origine).
  source text not null,
  data_version text not null,
  -- Centroïde facultatif (aucun polygone n'est stocké : légèreté).
  centroid extensions.geography(Point, 4326),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Nécessaire à la clé étrangère composite du parent (même pays).
  constraint administrative_regions_country_id_id_key unique (country_id, id),
  constraint administrative_regions_parent_fkey
    foreign key (country_id, parent_id) references public.administrative_regions (country_id, id)
    on delete restrict,
  constraint administrative_regions_level_fkey
    foreign key (country_id, level_id) references public.country_admin_levels (country_id, id)
    on delete restrict,
  constraint administrative_regions_code_check check (
    code is null or (code = btrim(code) and char_length(code) between 1 and 50)
  ),
  constraint administrative_regions_name_check check (
    name = btrim(name) and char_length(name) between 1 and 200 and name !~ '[[:cntrl:]]'
  ),
  constraint administrative_regions_translations_check check (
    jsonb_typeof(translations) = 'object'
    and (translations - array['fr', 'en', 'es', 'pt', 'ar']) = '{}'::jsonb
    and not jsonb_path_exists(translations, '$.* ? (@.type() != "string" || @ == "")')
  ),
  constraint administrative_regions_source_check check (char_length(btrim(source)) between 1 and 200),
  constraint administrative_regions_data_version_check check (char_length(btrim(data_version)) between 1 and 100),
  constraint administrative_regions_not_own_parent_check check (parent_id is distinct from id)
);

comment on table public.administrative_regions is
  'Subdivisions administratives de tous les pays (hiérarchie auto-référencée, niveaux propres à chaque pays).';
comment on column public.administrative_regions.level_id is 'Niveau du pays (country_admin_levels), du même pays.';
comment on column public.administrative_regions.parent_id is 'Unité parente, du même pays et d''un niveau strictement plus haut.';
comment on column public.administrative_regions.code is 'Code officiel de la source, unique par pays et par niveau lorsqu''il existe.';
comment on column public.administrative_regions.source is 'Source des données (organisme, jeu de données).';
comment on column public.administrative_regions.data_version is 'Version ou date de la source utilisée.';
comment on column public.administrative_regions.centroid is 'Centroïde (geography Point, WGS 84), facultatif.';

-- Listes déroulantes dépendantes : enfants d'une unité, par pays et par niveau.
create index administrative_regions_country_parent_level_idx
  on public.administrative_regions (country_id, parent_id, level_id);
-- Clé étrangère composite vers le niveau du pays.
create index administrative_regions_country_level_idx
  on public.administrative_regions (country_id, level_id);
-- Recherche et autocomplétion par nom (similarité de trigrammes).
create index administrative_regions_name_trgm_idx
  on public.administrative_regions using gin (name extensions.gin_trgm_ops);
-- Un code officiel n'identifie qu'une unité par pays et par niveau (idempotence des imports).
create unique index administrative_regions_country_level_code_key
  on public.administrative_regions (country_id, level_id, code)
  where code is not null;

create trigger administrative_regions_set_updated_at
  before update on public.administrative_regions
  for each row execute function private.set_updated_at();

-- Cohérence de la hiérarchie : le niveau du parent est strictement plus haut (profondeur plus petite) que celui
-- de l'unité. Cela interdit les cycles (une chaîne de parents a des profondeurs strictement décroissantes) et
-- une unité rattachée à un niveau égal ou inférieur. Sans parent, l'unité doit être du premier niveau du pays.
-- Le même pays pour le parent et pour le niveau est garanti par les clés étrangères composites.
create or replace function private.validate_administrative_region()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_depth smallint;
  v_parent_country uuid;
  v_parent_depth smallint;
begin
  select l.depth into v_depth
  from public.country_admin_levels as l
  where l.id = new.level_id and l.country_id = new.country_id;

  if v_depth is null then
    raise exception 'Le niveau administratif n''appartient pas au pays de l''unité.'
      using errcode = '23503';
  end if;

  if new.parent_id is null then
    if v_depth <> 1 then
      raise exception 'Une unité sans parent doit être du premier niveau (profondeur 1) de son pays.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  select p.country_id, pl.depth into v_parent_country, v_parent_depth
  from public.administrative_regions as p
  join public.country_admin_levels as pl on pl.id = p.level_id
  where p.id = new.parent_id;

  -- Parent inexistant : la clé étrangère le signalera.
  if v_parent_country is null then
    return new;
  end if;

  if v_parent_country <> new.country_id then
    raise exception 'Le parent appartient à un autre pays que l''unité.'
      using errcode = '23503';
  end if;

  if v_parent_depth >= v_depth then
    raise exception 'Le niveau du parent doit être strictement plus haut que celui de l''unité (hiérarchie incohérente ou cycle).'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger administrative_regions_validate
  before insert or update of country_id, parent_id, level_id on public.administrative_regions
  for each row execute function private.validate_administrative_region();

-- Un niveau déjà utilisé par des unités ne peut ni changer de pays ni changer de profondeur : cela casserait
-- la cohérence de la hiérarchie sans qu'aucune unité ne soit modifiée.
create or replace function private.protect_used_admin_level()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.depth is distinct from old.depth or new.country_id is distinct from old.country_id)
     and exists (select 1 from public.administrative_regions as r where r.level_id = old.id) then
    raise exception 'Le niveau administratif est utilisé par des unités : sa profondeur et son pays ne peuvent plus changer.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger country_admin_levels_protect_used
  before update of depth, country_id on public.country_admin_levels
  for each row execute function private.protect_used_admin_level();

revoke all on function private.validate_administrative_region() from public;
revoke all on function private.protect_used_admin_level() from public;

alter table public.administrative_regions enable row level security;
alter table public.administrative_regions force row level security;
