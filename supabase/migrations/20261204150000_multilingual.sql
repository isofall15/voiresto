-- Multilinguisme (prompt 23) :
--   1. langue principale des textes rédigés par le restaurateur (« restaurants.primary_locale ») ;
--   2. structure des traductions FACULTATIVES de ces textes, pour plus tard : aucune écriture n'est ouverte ;
--   3. langue des écrans enregistrée à l'inscription (« profiles.preferred_locale »), pour les e-mails.
-- La migration n'efface aucune donnée : les restaurants et les comptes existants restent en français.

-- =========================================================================================================
-- 1. Langue principale du restaurant
-- =========================================================================================================

alter table public.restaurants
  add column primary_locale text not null default 'fr',
  add constraint restaurants_primary_locale_check check (primary_locale in ('fr', 'en', 'es', 'pt', 'ar'));

comment on column public.restaurants.primary_locale is
  'Langue principale des textes saisis par le restaurateur (description, plats) : elle fixe leur sens de lecture à l''écran.';

-- Le propriétaire la choisit comme les autres champs de sa fiche (politiques et déclencheurs inchangés).
grant insert (primary_locale), update (primary_locale) on public.restaurants to authenticated;

-- =========================================================================================================
-- 2. Traductions facultatives (aucune n'est demandée aujourd'hui)
-- =========================================================================================================

create table public.restaurant_translations (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  locale text not null,
  description text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint restaurant_translations_pkey primary key (restaurant_id, locale),
  constraint restaurant_translations_locale_check check (locale in ('fr', 'en', 'es', 'pt', 'ar')),
  constraint restaurant_translations_description_check check (
    char_length(description) between 1 and 2000 and description !~ '[<>\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'
  )
);

comment on table public.restaurant_translations is
  'Traductions facultatives de la description d''un restaurant (la langue principale reste dans « restaurants »).';

create table public.menu_translations (
  menu_id uuid not null references public.restaurant_menus (id) on delete cascade,
  locale text not null,
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint menu_translations_pkey primary key (menu_id, locale),
  constraint menu_translations_locale_check check (locale in ('fr', 'en', 'es', 'pt', 'ar')),
  constraint menu_translations_name_check check (
    name = btrim(name) and char_length(name) between 1 and 120 and name !~ '[<>\x01-\x1f\x7f]'
  ),
  constraint menu_translations_description_check check (
    description is null
    or (char_length(description) <= 1000 and description !~ '[<>\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')
  )
);

comment on table public.menu_translations is
  'Traductions facultatives d''un plat (la langue principale reste dans « restaurant_menus »).';

create trigger restaurant_translations_set_updated_at
  before update on public.restaurant_translations
  for each row execute function private.set_updated_at();
create trigger menu_translations_set_updated_at
  before update on public.menu_translations
  for each row execute function private.set_updated_at();

-- Refusé par défaut : lecture au seul propriétaire (ou à l'administration), aucune écriture pour un client,
-- rien pour le visiteur.
alter table public.restaurant_translations enable row level security;
alter table public.restaurant_translations force row level security;
alter table public.menu_translations enable row level security;
alter table public.menu_translations force row level security;

revoke all on public.restaurant_translations, public.menu_translations from anon, authenticated;
grant select on public.restaurant_translations, public.menu_translations to authenticated;

create policy restaurant_translations_select_own_or_admin on public.restaurant_translations
  for select to authenticated
  using (
    private.is_restaurant_owner(restaurant_id)
    or (select private.has_any_permission(array['restaurants:read_all', 'restaurants:moderate']))
  );

create policy menu_translations_select_own_or_admin on public.menu_translations
  for select to authenticated
  using (
    exists (
      select 1
      from public.restaurant_menus as m
      where m.id = menu_translations.menu_id
        and (
          private.is_restaurant_owner(m.restaurant_id)
          or (select private.has_any_permission(array['menus:read_all', 'menus:moderate']))
        )
    )
  );

-- =========================================================================================================
-- Surface publique : la langue principale accompagne la fiche (colonne ajoutée à la fin des deux vues)
-- =========================================================================================================

create or replace view private.visible_restaurants as
select
  r.id, r.slug, r.name,
  case when r.description_hidden_at is null then r.description end as description,
  r.country_id, r.region_id, r.department_id, r.arrondissement_id, r.commune_id, r.locality_id,
  r.neighborhood, r.manual_locality,
  r.phone_country_code, r.phone_number,
  r.latitude, r.longitude, r.timezone,
  r.primary_locale
from public.restaurants as r
where r.is_publicly_visible
  and r.status = 'active'
  and exists (
    select 1
    from public.subscriptions as s
    where s.restaurant_id = r.id
      and s.status = 'active'
      and s.expires_at > now()
  );

create or replace view public.public_restaurants with (security_invoker = true) as
select
  id, slug, name, description,
  country_id, region_id, department_id, arrondissement_id, commune_id, locality_id,
  neighborhood, manual_locality,
  phone_country_code, phone_number,
  latitude, longitude, timezone,
  primary_locale
from private.visible_restaurants;

-- =========================================================================================================
-- 3. Inscription : la langue des écrans est enregistrée dans le profil
-- =========================================================================================================

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_full_name text;
  v_phone text;
  v_locale text := 'fr';
begin
  -- Adresse e-mail : mêmes règles que la contrainte profiles_email_check (vérifiées ici pour que l'erreur ne
  -- reproduise pas l'adresse).
  if new.email is null
     or char_length(new.email) > 254
     or new.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Inscription refusée : adresse e-mail absente ou invalide.' using errcode = '22023';
  end if;

  -- Nom complet : obligatoire, de type texte, 1 à 120 caractères, sans caractère de contrôle.
  if jsonb_typeof(v_meta -> 'full_name') is distinct from 'string' then
    raise exception 'Inscription refusée : nom complet absent ou invalide.' using errcode = '22023';
  end if;
  v_full_name := btrim(v_meta ->> 'full_name');
  if char_length(v_full_name) not between 1 and 120 or v_full_name ~ '[[:cntrl:]]' then
    raise exception 'Inscription refusée : nom complet absent ou invalide.' using errcode = '22023';
  end if;

  -- Téléphone : facultatif (absent, nul ou vide = aucun). S'il est fourni : texte au format international E.164.
  if v_meta ? 'phone' and jsonb_typeof(v_meta -> 'phone') <> 'null' then
    if jsonb_typeof(v_meta -> 'phone') <> 'string' then
      raise exception 'Inscription refusée : téléphone invalide.' using errcode = '22023';
    end if;
    v_phone := nullif(btrim(v_meta ->> 'phone'), '');
    if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{6,14}$' then
      raise exception 'Inscription refusée : téléphone invalide.' using errcode = '22023';
    end if;
  end if;

  -- Langue des écrans au moment de l'inscription : liste fermée ; toute autre valeur est ignorée (français),
  -- sans refuser l'inscription.
  if v_meta ->> 'locale' in ('fr', 'en', 'es', 'pt', 'ar') then
    v_locale := v_meta ->> 'locale';
  end if;

  begin
    insert into public.profiles (id, full_name, email, phone, preferred_locale)
    values (new.id, v_full_name, new.email, v_phone, v_locale);

    -- Rôle par défaut, en dur : jamais lu depuis les métadonnées. « granted_by » reste nul (attribution
    -- automatique à l'inscription, pas par un administrateur).
    insert into public.user_roles (user_id, role)
    values (new.id, 'restaurateur');
  exception
    -- Le message d'origine (détail de la ligne fautive, donc e-mail et nom) n'est jamais relayé.
    when unique_violation or check_violation or not_null_violation or foreign_key_violation then
      raise exception 'Inscription refusée : le profil n''a pas pu être créé.' using errcode = sqlstate;
  end;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
