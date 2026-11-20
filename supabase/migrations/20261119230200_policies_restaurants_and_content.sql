-- Politiques RLS et privilèges de colonnes : restaurants, photos, catégories de menu et menus
-- (prompt 08, docs/roles-permissions.md section 5.2).
--
-- Un restaurateur lit et modifie uniquement ses propres restaurants et leurs contenus. Il ne modifie jamais le
-- statut, la visibilité publique, le propriétaire ni les champs de modération (réservés au serveur ou aux
-- administrateurs autorisés). Les visiteurs ne lisent JAMAIS ces tables : leur lecture passe par les vues
-- publiques (migration « public_views »).
--
-- Un restaurant suspendu ou archivé reste lisible par son propriétaire mais n'est plus modifiable par lui
-- (private.can_edit_restaurant) : la modération ne peut pas être contournée en remaniant la fiche.

-- =========================================================================================================
-- restaurants
-- =========================================================================================================

grant select on public.restaurants to authenticated;

-- Création : le propriétaire est fixé par la politique (jamais une valeur libre) ; le statut, la visibilité et
-- les champs de modération n'ont aucun GRANT à l'insertion (valeurs par défaut : brouillon, non visible).
grant insert (
  owner_id, slug, name, description, country_id, region_id, department_id, arrondissement_id, commune_id,
  locality_id, neighborhood, manual_locality, phone_country_code, phone_number, latitude, longitude, timezone
) on public.restaurants to authenticated;

-- Modification : « owner_id », « is_publicly_visible », « published_at », « archived_at » et les dates de
-- modération n'ont aucun GRANT. « status » est ouvert au privilège parce que les administrateurs autorisés le
-- modifient ; le déclencheur ci-dessous le refuse à toute autre identité.
grant update (
  slug, name, description, country_id, region_id, department_id, arrondissement_id, commune_id, locality_id,
  neighborhood, manual_locality, phone_country_code, phone_number, latitude, longitude, timezone, status
) on public.restaurants to authenticated;

-- Aucun GRANT DELETE : un restaurant n'est jamais supprimé par un client (suppression logique : statut archivé).

-- Le déclencheur « guard_server_columns » (phase 7) refusait tout changement de statut à un client. Il garde
-- les autres colonnes réservées ; le statut est désormais contrôlé par permission (fonction suivante).
drop trigger restaurants_a_guard_update on public.restaurants;
create trigger restaurants_a_guard_update
  before update on public.restaurants
  for each row execute function private.guard_server_columns(
    'owner_id', 'is_publicly_visible', 'published_at', 'archived_at',
    'manual_locality_flagged_at', 'manual_locality_reviewed_at'
  );

-- Contrôle des écritures d'un client (propriétaire ou administrateur) sur un restaurant :
--   - STATUT : jamais par le propriétaire. Un administrateur doit détenir la permission de la transition :
--     actif → restaurants:activate, suspendu → restaurants:suspend, inactif → restaurants:deactivate, archivé
--     (suppression logique) → restaurants:delete. Brouillon et attente de paiement : serveur uniquement.
--   - CONTENU (nom, localisation, contact...) : par le propriétaire d'un restaurant modifiable, ou par un
--     administrateur détenant « restaurants:moderate ». Un administrateur qui n'a que « restaurants:suspend »
--     ne peut donc pas réécrire la fiche.
-- Les colonnes dérivées par la base (visibilité, dates, point géographique) sont ignorées dans la comparaison.
create or replace function private.restaurants_guard_client_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_permission text;
  v_derived text[] := array[
    'status', 'updated_at', 'is_publicly_visible', 'published_at', 'archived_at',
    'manual_locality_flagged_at', 'manual_locality_reviewed_at', 'location'
  ];
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.status is distinct from old.status then
    v_permission := case new.status
      when 'active' then 'restaurants:activate'
      when 'suspended' then 'restaurants:suspend'
      when 'inactive' then 'restaurants:deactivate'
      when 'archived' then 'restaurants:delete'
    end;
    if v_permission is null or not private.has_permission(v_permission) then
      raise exception 'Le statut d''un restaurant est réservé au serveur et aux administrateurs autorisés.'
        using errcode = '42501';
    end if;
  end if;

  if (pg_catalog.to_jsonb(new) - v_derived) is distinct from (pg_catalog.to_jsonb(old) - v_derived) then
    if not (private.can_edit_restaurant(old.id) or private.has_permission('restaurants:moderate')) then
      raise exception 'La modification de cette fiche n''est pas autorisée.' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.restaurants_guard_client_update() from public;

-- « a_ » : après la garde des colonnes réservées, avant les valeurs déduites (restaurants_b_prepare).
create trigger restaurants_a_guard_status_and_content
  before update on public.restaurants
  for each row execute function private.restaurants_guard_client_update();

create policy restaurants_select_own_or_admin on public.restaurants
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (select private.has_any_permission(array[
      'restaurants:read_all', 'restaurants:moderate', 'restaurants:activate', 'restaurants:suspend',
      'restaurants:deactivate', 'restaurants:delete'
    ]))
  );

-- Le propriétaire est celui qui crée : « owner_id = identité authentifiée », compte actif, rôle restaurateur
-- (docs/roles-permissions.md : un administrateur ne crée pas de restaurant).
create policy restaurants_insert_own on public.restaurants
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (select private.is_active_account())
    and (select private.has_role('restaurateur'))
  );

create policy restaurants_update_owner_or_admin on public.restaurants
  for update to authenticated
  using (
    (owner_id = (select auth.uid()) and status not in ('suspended', 'archived') and (select private.is_active_account()))
    or (select private.has_any_permission(array[
      'restaurants:moderate', 'restaurants:activate', 'restaurants:suspend',
      'restaurants:deactivate', 'restaurants:delete'
    ]))
  )
  with check (
    (owner_id = (select auth.uid()) and status not in ('suspended', 'archived') and (select private.is_active_account()))
    or (select private.has_any_permission(array[
      'restaurants:moderate', 'restaurants:activate', 'restaurants:suspend',
      'restaurants:deactivate', 'restaurants:delete'
    ]))
  );

-- =========================================================================================================
-- restaurant_photos
-- =========================================================================================================

grant select, delete on public.restaurant_photos to authenticated;
-- Le chemin, le type et les dimensions sont fixés à la création (le fichier est immuable) ; seuls l'ordre, la
-- photo principale et le texte alternatif se modifient ensuite.
grant insert (restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size)
  on public.restaurant_photos to authenticated;
grant update (position, is_primary, alt_text) on public.restaurant_photos to authenticated;

create policy restaurant_photos_select_own_or_admin on public.restaurant_photos
  for select to authenticated
  using (
    private.is_restaurant_owner(restaurant_id)
    or (select private.has_any_permission(array['restaurants:read_all', 'restaurants:moderate']))
  );

create policy restaurant_photos_insert_owner on public.restaurant_photos
  for insert to authenticated
  with check (private.can_edit_restaurant(restaurant_id));

create policy restaurant_photos_update_owner_or_moderator on public.restaurant_photos
  for update to authenticated
  using (private.can_edit_restaurant(restaurant_id) or (select private.has_permission('restaurants:moderate')))
  with check (private.can_edit_restaurant(restaurant_id) or (select private.has_permission('restaurants:moderate')));

create policy restaurant_photos_delete_owner_or_moderator on public.restaurant_photos
  for delete to authenticated
  using (private.can_edit_restaurant(restaurant_id) or (select private.has_permission('restaurants:moderate')));

-- =========================================================================================================
-- menu_categories : créées par la base avec le restaurant (quatre services) ; le client règle les horaires.
-- =========================================================================================================

grant select on public.menu_categories to authenticated;
grant update (start_time, end_time, is_active) on public.menu_categories to authenticated;

create policy menu_categories_select_own_or_admin on public.menu_categories
  for select to authenticated
  using (
    private.is_restaurant_owner(restaurant_id)
    or (select private.has_any_permission(array['menus:read_all', 'menus:moderate']))
  );

create policy menu_categories_update_owner_or_moderator on public.menu_categories
  for update to authenticated
  using (private.can_edit_restaurant(restaurant_id) or (select private.has_permission('menus:moderate')))
  with check (private.can_edit_restaurant(restaurant_id) or (select private.has_permission('menus:moderate')));

-- =========================================================================================================
-- restaurant_menus : quinze au plus par catégorie (déclencheur de la phase 7, verrou contre la concurrence).
-- =========================================================================================================

grant select, delete on public.restaurant_menus to authenticated;
grant insert (restaurant_id, category_id, name, description, photo_path, is_active, position)
  on public.restaurant_menus to authenticated;
-- « restaurant_id » n'est jamais modifié : un menu ne change pas de restaurant.
grant update (category_id, name, description, photo_path, is_active, position)
  on public.restaurant_menus to authenticated;

create policy restaurant_menus_select_own_or_admin on public.restaurant_menus
  for select to authenticated
  using (
    private.is_restaurant_owner(restaurant_id)
    or (select private.has_any_permission(array['menus:read_all', 'menus:moderate']))
  );

create policy restaurant_menus_insert_owner on public.restaurant_menus
  for insert to authenticated
  with check (private.can_edit_restaurant(restaurant_id));

create policy restaurant_menus_update_owner_or_moderator on public.restaurant_menus
  for update to authenticated
  using (private.can_edit_restaurant(restaurant_id) or (select private.has_permission('menus:moderate')))
  with check (private.can_edit_restaurant(restaurant_id) or (select private.has_permission('menus:moderate')));

create policy restaurant_menus_delete_owner_or_moderator on public.restaurant_menus
  for delete to authenticated
  using (private.can_edit_restaurant(restaurant_id) or (select private.has_permission('menus:moderate')));
