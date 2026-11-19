-- Monnaies, pays, niveaux administratifs par pays et moyens de paiement par pays.
--
-- But : une base de référence centralisée et extensible (cahier, partie 2.1) : structure des pays, indicatifs
-- téléphoniques, devises, fuseaux horaires et moyens de paiement. Ajouter un pays ne demande aucune
-- modification du schéma, seulement des données. Les valeurs elles-mêmes (supabase/seed/) proviennent de
-- sources officielles vérifiées, citées dans docs/geography-strategy.md.
--
-- Montants (docs/database.md) : entiers dans l'unité minimale de la devise ; « decimals » donne le nombre de
-- décimales de la devise selon ISO 4217 (0 pour le franc CFA : 3 000 FCFA sont stockés 3000).
-- Sécurité : RLS activée et forcée sur chaque table, sans politique (les politiques viendront au prompt 08).

-- Devises (ISO 4217).
create table public.currencies (
  code char(3) primary key,
  name text not null,
  decimals smallint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint currencies_code_check check (code ~ '^[A-Z]{3}$'),
  constraint currencies_name_check check (name = btrim(name) and char_length(name) between 1 and 100),
  constraint currencies_decimals_check check (decimals between 0 and 4)
);

comment on table public.currencies is 'Devises ISO 4217 et nombre de décimales de leur unité minimale.';
comment on column public.currencies.name is 'Nom officiel de la devise en anglais (liste ISO 4217).';
comment on column public.currencies.decimals is 'Décimales de la devise (exposant ISO 4217) : 0 pour le franc CFA.';

-- Pays.
create table public.countries (
  id uuid primary key default gen_random_uuid(),
  iso2 char(2) not null,
  iso3 char(3) not null,
  -- Noms dans les cinq langues de l'interface : {"fr": "...", "en": "...", "es": "...", "pt": "...", "ar": "..."}.
  names jsonb not null,
  -- Indicatif téléphonique international, sans le « + » (par exemple « 221 »).
  dial_code text not null,
  currency_code char(3) not null references public.currencies (code) on delete restrict,
  -- Fuseau horaire IANA par défaut (un pays peut en compter plusieurs : le restaurant porte le sien).
  default_timezone text not null,
  default_locale text not null,
  phone_policy public.phone_policy not null default 'optional',
  -- Pays ouvert au lancement : activé seulement une fois ses données géographiques contrôlées et relues.
  is_active boolean not null default false,
  economic_zone public.economic_zone not null default 'other',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint countries_iso2_key unique (iso2),
  constraint countries_iso3_key unique (iso3),
  constraint countries_iso2_check check (iso2 ~ '^[A-Z]{2}$'),
  constraint countries_iso3_check check (iso3 ~ '^[A-Z]{3}$'),
  -- Les cinq langues, et elles seules, chacune avec un nom non vide.
  constraint countries_names_check check (
    jsonb_typeof(names) = 'object'
    and names ?& array['fr', 'en', 'es', 'pt', 'ar']
    and (names - array['fr', 'en', 'es', 'pt', 'ar']) = '{}'::jsonb
    and not jsonb_path_exists(names, '$.* ? (@.type() != "string" || @ == "")')
  ),
  constraint countries_dial_code_check check (dial_code ~ '^[1-9][0-9]{0,3}$'),
  constraint countries_default_timezone_check check (
    default_timezone ~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+)+$'
  ),
  constraint countries_default_locale_check check (default_locale in ('fr', 'en', 'es', 'pt', 'ar'))
);

comment on table public.countries is 'Pays pris en charge (référentiel centralisé et extensible).';
comment on column public.countries.names is 'Noms du pays dans les cinq langues de l''interface (jsonb).';
comment on column public.countries.dial_code is 'Indicatif téléphonique international (UIT E.164), sans « + ».';
comment on column public.countries.default_timezone is 'Fuseau horaire IANA par défaut du pays.';
comment on column public.countries.default_locale is 'Langue d''interface par défaut du pays (parmi fr, en, es, pt, ar).';
comment on column public.countries.phone_policy is 'Politique du téléphone à l''inscription : required ou optional.';
comment on column public.countries.is_active is 'Pays ouvert : activé après contrôle et relecture des données géographiques.';

create index countries_currency_code_idx on public.countries (currency_code);

create trigger countries_set_updated_at
  before update on public.countries
  for each row execute function private.set_updated_at();

create trigger countries_assert_valid_timezone
  before insert or update of default_timezone on public.countries
  for each row execute function private.assert_valid_timezone('default_timezone');

-- Niveaux administratifs propres à chaque pays : correspondance avec la hiérarchie du cahier (région,
-- département, arrondissement, commune, ville ou village) sans imposer un niveau qui n'existe pas dans le pays.
create table public.country_admin_levels (
  id uuid primary key default gen_random_uuid(),
  country_id uuid not null references public.countries (id) on delete restrict,
  -- Rang du niveau dans le pays, à partir de 1 (1 = niveau le plus haut). L'ordre varie selon les pays.
  depth smallint not null,
  -- Identifiant du niveau dans ce pays (par exemple « region », « departement », « county »).
  code text not null,
  -- Libellé local du niveau, par langue ({"fr": "Département"}) : au moins une langue.
  labels jsonb not null,
  -- Niveau du cahier auquel ce niveau correspond ; nul si aucun ne correspond exactement.
  hierarchy_level public.hierarchy_level,
  -- Le restaurateur doit-il choisir ce niveau ?
  is_required boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint country_admin_levels_country_depth_key unique (country_id, depth),
  constraint country_admin_levels_country_code_key unique (country_id, code),
  -- Nécessaire à la clé étrangère composite de administrative_regions (niveau du même pays).
  constraint country_admin_levels_country_id_id_key unique (country_id, id),
  constraint country_admin_levels_depth_check check (depth between 1 and 10),
  constraint country_admin_levels_code_check check (code ~ '^[a-z][a-z0-9_]{0,49}$'),
  constraint country_admin_levels_labels_check check (
    jsonb_typeof(labels) = 'object'
    and labels <> '{}'::jsonb
    and (labels - array['fr', 'en', 'es', 'pt', 'ar']) = '{}'::jsonb
    and not jsonb_path_exists(labels, '$.* ? (@.type() != "string" || @ == "")')
  )
);

comment on table public.country_admin_levels is
  'Niveaux administratifs de chaque pays et correspondance avec la hiérarchie du cahier.';
comment on column public.country_admin_levels.depth is 'Rang du niveau dans le pays (1 = le plus haut).';
comment on column public.country_admin_levels.hierarchy_level is
  'Niveau du cahier correspondant (région, département, arrondissement, commune, localité), s''il existe.';

-- Un niveau du cahier ne correspond qu'à un seul niveau d'un même pays.
create unique index country_admin_levels_country_hierarchy_level_key
  on public.country_admin_levels (country_id, hierarchy_level)
  where hierarchy_level is not null;

create trigger country_admin_levels_set_updated_at
  before update on public.country_admin_levels
  for each row execute function private.set_updated_at();

-- Moyens de paiement proposés dans chaque pays.
create table public.country_payment_methods (
  country_id uuid not null references public.countries (id) on delete cascade,
  method public.payment_method not null,
  -- Un moyen n'est proposé qu'une fois activé (prestataire intégré et contrôlé).
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (country_id, method)
);

comment on table public.country_payment_methods is 'Moyens de paiement proposés dans chaque pays.';

create trigger country_payment_methods_set_updated_at
  before update on public.country_payment_methods
  for each row execute function private.set_updated_at();

alter table public.currencies enable row level security;
alter table public.currencies force row level security;
alter table public.countries enable row level security;
alter table public.countries force row level security;
alter table public.country_admin_levels enable row level security;
alter table public.country_admin_levels force row level security;
alter table public.country_payment_methods enable row level security;
alter table public.country_payment_methods force row level security;
