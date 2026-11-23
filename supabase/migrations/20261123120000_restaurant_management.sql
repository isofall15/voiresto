-- Gestion des restaurants par leur propriétaire (prompt 14) : miniature des photos, limite de huit photos et brouillon
-- de l'assistant de création.
--
-- But :
--   1. chaque photo peut avoir une MINIATURE (400 px de large) : une seconde image du même seau, au même format de
--      chemin (« {restaurant_id}/{uuid}.{extension} »), enregistrée avec la photo ;
--   2. un restaurant a HUIT photos au plus. La limite est garantie par la base (et non seulement par l'interface ou par
--      le serveur), à l'abri des envois simultanés : la ligne du restaurant est verrouillée avant le comptage, comme pour
--      la limite de quinze menus par catégorie ;
--   3. le BROUILLON de l'assistant de création : les réponses déjà données, gardées entre deux visites. Un restaurant ne
--      peut pas exister sans ses champs obligatoires (nom, contact, localisation, point GPS) : un brouillon partiel vit
--      donc dans sa propre table, une ligne par restaurateur, lisible et modifiable par lui seul.
--
-- Sécurité : RLS activée et forcée sur la nouvelle table ; aucun droit sans politique correspondante ; le propriétaire
-- du brouillon est toujours l'identité authentifiée (jamais une valeur libre). Le brouillon contient des réponses brutes
-- (texte) : le serveur les valide par un schéma strict avant de les écrire et avant de les relire ; elles ne sont jamais
-- affichées comme du HTML.

-- =========================================================================================================
-- 1. Miniature des photos
-- =========================================================================================================

alter table public.restaurant_photos add column thumbnail_path text;

alter table public.restaurant_photos
  add constraint restaurant_photos_thumbnail_path_check check (
    thumbnail_path is null
    or (
      thumbnail_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
      and starts_with(thumbnail_path, restaurant_id::text || '/')
      and thumbnail_path <> storage_path
    )
  );

alter table public.restaurant_photos
  add constraint restaurant_photos_thumbnail_path_key unique (thumbnail_path);

comment on column public.restaurant_photos.thumbnail_path is
  'Chemin de la miniature (400 px de large) dans le seau de stockage : {restaurant_id}/{uuid}.{extension}, facultatif.';

-- La miniature se fixe à la création comme le chemin de la photo (le fichier est immuable) : aucun droit de modification.
grant insert (thumbnail_path) on public.restaurant_photos to authenticated;

-- =========================================================================================================
-- 2. Huit photos au plus par restaurant
-- =========================================================================================================

-- PROTECTION CONTRE LES ACCÈS CONCURRENTS : la ligne du restaurant est verrouillée (FOR UPDATE) avant le comptage. Deux
-- insertions simultanées pour le même restaurant s'exécutent donc l'une après l'autre : la seconde voit la photo de la
-- première et ne peut pas dépasser la limite. SECURITY DEFINER : le verrou et le comptage ne dépendent pas des droits de
-- l'appelant (verrouiller une ligne exige le droit UPDATE).
create or replace function private.enforce_photo_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform 1
  from public.restaurants as r
  where r.id = new.restaurant_id
  for update;

  select pg_catalog.count(*) into v_count
  from public.restaurant_photos as p
  where p.restaurant_id = new.restaurant_id;

  if v_count >= 8 then
    raise exception 'Limite atteinte : 8 photos au plus par restaurant.'
      using errcode = '23514', hint = 'Supprimer une photo avant d''en ajouter une autre.';
  end if;
  return new;
end;
$$;

create trigger restaurant_photos_enforce_limit
  before insert on public.restaurant_photos
  for each row execute function private.enforce_photo_limit();

revoke all on function private.enforce_photo_limit() from public;

-- =========================================================================================================
-- 3. Brouillon de l'assistant de création
-- =========================================================================================================

create table public.restaurant_drafts (
  -- Un seul brouillon par restaurateur : le propriétaire EST la clé. Supprimé avec le profil.
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  -- Dernière étape atteinte (1 identité, 2 contact, 3 lieu, 4 position GPS).
  step smallint not null default 1,
  -- Réponses déjà données : un objet JSON de huit kilo-octets au plus, validé par un schéma strict côté serveur.
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint restaurant_drafts_step_check check (step between 1 and 4),
  constraint restaurant_drafts_data_check check (
    pg_catalog.jsonb_typeof(data) = 'object' and pg_catalog.octet_length(data::text) <= 8192
  )
);

comment on table public.restaurant_drafts is 'Brouillon de l''assistant de création d''un restaurant : une ligne par restaurateur, lisible par lui seul.';
comment on column public.restaurant_drafts.step is 'Dernière étape atteinte de l''assistant (1 à 4).';
comment on column public.restaurant_drafts.data is 'Réponses déjà données (objet JSON, 8 Kio au plus), revalidées par le serveur à la lecture.';

create trigger restaurant_drafts_set_updated_at
  before update on public.restaurant_drafts
  for each row execute function private.set_updated_at();

alter table public.restaurant_drafts enable row level security;
alter table public.restaurant_drafts force row level security;

-- Droits explicites : le propriétaire se fixe à la création (la politique exige l'identité authentifiée) et ne change
-- plus ; seuls l'étape et les réponses se modifient.
grant select, delete on public.restaurant_drafts to authenticated;
grant insert (owner_id, step, data) on public.restaurant_drafts to authenticated;
grant update (step, data) on public.restaurant_drafts to authenticated;

create policy restaurant_drafts_select_own on public.restaurant_drafts
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_active_account()));

-- Même règle que la création d'un restaurant : compte actif, rôle restaurateur.
create policy restaurant_drafts_insert_own on public.restaurant_drafts
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (select private.is_active_account())
    and (select private.has_role('restaurateur'))
  );

create policy restaurant_drafts_update_own on public.restaurant_drafts
  for update to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_active_account()))
  with check (owner_id = (select auth.uid()) and (select private.is_active_account()));

create policy restaurant_drafts_delete_own on public.restaurant_drafts
  for delete to authenticated
  using (owner_id = (select auth.uid()));
