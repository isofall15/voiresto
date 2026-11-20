-- Politiques RLS et privilèges de colonnes : comptes, rôles, permissions, référentiels géographiques et tarifs
-- (prompt 08, docs/roles-permissions.md sections 5.1, 5.3 et 5.4).
--
-- Règles de lecture de ce fichier :
--   - « refusé par défaut » : sans politique applicable à un rôle, l'accès est refusé ; chaque politique nomme
--     ses rôles (jamais PUBLIC) et une opération (SELECT, INSERT, UPDATE ou DELETE) ;
--   - double barrière : la politique choisit les LIGNES, le privilège de colonne (GRANT) choisit les COLONNES.
--     Une colonne que le client ne doit jamais écrire n'a aucun GRANT ; lorsque seule une permission particulière
--     autorise l'écriture, un déclencheur de contrôle complète la politique (colonnes réservées au serveur, P07) ;
--   - aucune politique d'écriture « USING (true) » ; la lecture publique « USING (true) » ne concerne que des
--     référentiels sans donnée personnelle (pays, devises, subdivisions) ;
--   - l'identité et les permissions sont lues par les fonctions de private (migration précédente), appelées dans
--     une sous-requête « (select ...) » pour n'être évaluées qu'une fois par instruction.
-- Le rôle serveur (service_role, clé secrète) contourne la RLS : il n'a pas besoin de politique.

-- =========================================================================================================
-- Comptes : profiles
-- =========================================================================================================

-- Un administrateur ayant la permission « users:suspend » peut suspendre un compte ; un utilisateur modifie son
-- nom, son téléphone et sa langue. Le privilège de colonne ouvre ces quatre colonnes ; le déclencheur ci-dessous
-- décide qui peut écrire laquelle (la colonne « email » et l'identifiant ne sont jamais ouverts).
grant select on public.profiles to authenticated;
grant update (full_name, phone, preferred_locale, is_active) on public.profiles to authenticated;

-- L'appelant détient-il ce rôle... pour un AUTRE compte ? Lecture directe de user_roles, sans la RLS.
create or replace function private.user_has_role(p_user_id uuid, p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles as r where r.user_id = p_user_id and r.role = p_role
  );
$$;

revoke all on function private.user_has_role(uuid, public.app_role) from public;
grant execute on function private.user_has_role(uuid, public.app_role) to authenticated;

-- Contrôle des écritures d'un client sur un profil :
--   - nom, téléphone et langue : uniquement ceux de son propre profil ;
--   - état du compte (is_active) : jamais le sien ; avec la permission « users:suspend » ; et seul un
--     superadministrateur suspend un superadministrateur.
-- Déclencheur « invoker » : le rôle de la base (current_user) distingue un client de l'API du serveur.
create or replace function private.profiles_guard_client_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.is_active is distinct from old.is_active then
    if old.id = v_uid then
      raise exception 'Un compte ne peut pas modifier son propre état.' using errcode = '42501';
    end if;
    if not private.has_permission('users:suspend') then
      raise exception 'La suspension d''un compte exige la permission « users:suspend ».' using errcode = '42501';
    end if;
    if private.user_has_role(old.id, 'superadmin') and not private.has_role('superadmin') then
      raise exception 'Seul un superadministrateur peut suspendre un superadministrateur.' using errcode = '42501';
    end if;
  end if;

  if (new.full_name is distinct from old.full_name
      or new.phone is distinct from old.phone
      or new.preferred_locale is distinct from old.preferred_locale)
     and old.id is distinct from v_uid then
    raise exception 'Seul le titulaire d''un profil modifie son nom, son téléphone et sa langue.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.profiles_guard_client_update() from public;

-- Nom en « a_ » : la garde passe avant la mise à jour de updated_at (déclencheurs « avant » classés par nom).
create trigger profiles_a_guard_client_update
  before update on public.profiles
  for each row execute function private.profiles_guard_client_update();

create policy profiles_select_own_or_admin on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.has_any_permission(array['users:read', 'users:suspend']))
  );

create policy profiles_update_own_or_suspend on public.profiles
  for update to authenticated
  using (
    (id = (select auth.uid()) and (select private.is_active_account()))
    or (select private.has_permission('users:suspend'))
  )
  with check (
    (id = (select auth.uid()) and (select private.is_active_account()))
    or (select private.has_permission('users:suspend'))
  );

-- Aucune politique INSERT ni DELETE : le profil est créé par le déclencheur d'inscription et supprimé avec le
-- compte (opérations du serveur).

-- =========================================================================================================
-- Rôles : user_roles. Seul un superadministrateur (permission réservée « roles:manage ») les gère.
-- =========================================================================================================

grant select, delete on public.user_roles to authenticated;
grant insert (user_id, role) on public.user_roles to authenticated;
-- Pas de GRANT UPDATE : changer un rôle = retirer l'ancien et en attribuer un nouveau (deux opérations tracées).

create policy user_roles_select_own_or_admin on public.user_roles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.has_any_permission(array['users:read', 'roles:manage']))
  );

-- Le rôle « visitor » désigne l'absence d'identité : il n'est attribué à personne.
create policy user_roles_insert_roles_manage on public.user_roles
  for insert to authenticated
  with check (role <> 'visitor' and (select private.has_permission('roles:manage')));

create policy user_roles_delete_roles_manage on public.user_roles
  for delete to authenticated
  using ((select private.has_permission('roles:manage')));

-- L'auteur de l'attribution est l'identité authentifiée, jamais une valeur envoyée.
create trigger user_roles_a_stamp_actor
  before insert on public.user_roles
  for each row execute function private.stamp_actor('granted_by');

-- =========================================================================================================
-- Permissions : catalogue, permissions des rôles, permissions individuelles
-- =========================================================================================================

grant select on public.permissions to authenticated;
grant select on public.role_permissions to authenticated;
grant select, delete on public.user_permissions to authenticated;
grant insert (user_id, permission_code) on public.user_permissions to authenticated;

-- Le catalogue n'est écrit que par migration. Un administrateur n'en lit que les permissions qu'il détient ;
-- le superadministrateur les détient toutes.
create policy permissions_select_held on public.permissions
  for select to authenticated
  using (private.has_permission(code));

create policy role_permissions_select_superadmin on public.role_permissions
  for select to authenticated
  using ((select private.has_role('superadmin')));

create policy user_permissions_select_own_or_grantor on public.user_permissions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_permission('permissions:grant')));

-- Les permissions réservées ne sont jamais accordées individuellement (contrainte de la base, phase 6).
create policy user_permissions_insert_grantor on public.user_permissions
  for insert to authenticated
  with check ((select private.has_permission('permissions:grant')));

create policy user_permissions_delete_grantor on public.user_permissions
  for delete to authenticated
  using ((select private.has_permission('permissions:grant')));

create trigger user_permissions_a_stamp_actor
  before insert on public.user_permissions
  for each row execute function private.stamp_actor('granted_by');

-- =========================================================================================================
-- Référentiels géographiques : lisibles par tous, modifiables avec la permission « geography:manage »
-- (aucune donnée personnelle ; ils alimentent les listes déroulantes et la recherche).
-- =========================================================================================================

grant select on public.countries, public.currencies, public.country_admin_levels,
  public.country_payment_methods, public.administrative_regions to anon, authenticated;

-- Pays et devises : création et modification, jamais de suppression (références partout, données conservées).
grant insert (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale, phone_policy, is_active, economic_zone)
  on public.countries to authenticated;
grant update (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale, phone_policy, is_active, economic_zone)
  on public.countries to authenticated;
grant insert (code, name, decimals) on public.currencies to authenticated;
grant update (name, decimals) on public.currencies to authenticated;

-- Niveaux, moyens de paiement et subdivisions : suppression possible (les clés étrangères protègent les
-- données utilisées).
grant insert (country_id, depth, code, labels, hierarchy_level, is_required) on public.country_admin_levels to authenticated;
grant update (depth, code, labels, hierarchy_level, is_required) on public.country_admin_levels to authenticated;
grant delete on public.country_admin_levels to authenticated;
grant insert (country_id, method, is_active) on public.country_payment_methods to authenticated;
grant update (is_active) on public.country_payment_methods to authenticated;
grant delete on public.country_payment_methods to authenticated;
grant insert (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
  on public.administrative_regions to authenticated;
grant update (parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
  on public.administrative_regions to authenticated;
grant delete on public.administrative_regions to authenticated;

create policy countries_select_public on public.countries
  for select to anon, authenticated using (true);
create policy currencies_select_public on public.currencies
  for select to anon, authenticated using (true);
create policy country_admin_levels_select_public on public.country_admin_levels
  for select to anon, authenticated using (true);
create policy country_payment_methods_select_public on public.country_payment_methods
  for select to anon, authenticated using (true);
create policy administrative_regions_select_public on public.administrative_regions
  for select to anon, authenticated using (true);

create policy countries_insert_geography on public.countries
  for insert to authenticated with check ((select private.has_permission('geography:manage')));
create policy countries_update_geography on public.countries
  for update to authenticated
  using ((select private.has_permission('geography:manage')))
  with check ((select private.has_permission('geography:manage')));

create policy currencies_insert_geography on public.currencies
  for insert to authenticated with check ((select private.has_permission('geography:manage')));
create policy currencies_update_geography on public.currencies
  for update to authenticated
  using ((select private.has_permission('geography:manage')))
  with check ((select private.has_permission('geography:manage')));

create policy country_admin_levels_insert_geography on public.country_admin_levels
  for insert to authenticated with check ((select private.has_permission('geography:manage')));
create policy country_admin_levels_update_geography on public.country_admin_levels
  for update to authenticated
  using ((select private.has_permission('geography:manage')))
  with check ((select private.has_permission('geography:manage')));
create policy country_admin_levels_delete_geography on public.country_admin_levels
  for delete to authenticated using ((select private.has_permission('geography:manage')));

create policy country_payment_methods_insert_geography on public.country_payment_methods
  for insert to authenticated with check ((select private.has_permission('geography:manage')));
create policy country_payment_methods_update_geography on public.country_payment_methods
  for update to authenticated
  using ((select private.has_permission('geography:manage')))
  with check ((select private.has_permission('geography:manage')));
create policy country_payment_methods_delete_geography on public.country_payment_methods
  for delete to authenticated using ((select private.has_permission('geography:manage')));

create policy administrative_regions_insert_geography on public.administrative_regions
  for insert to authenticated with check ((select private.has_permission('geography:manage')));
create policy administrative_regions_update_geography on public.administrative_regions
  for update to authenticated
  using ((select private.has_permission('geography:manage')))
  with check ((select private.has_permission('geography:manage')));
create policy administrative_regions_delete_geography on public.administrative_regions
  for delete to authenticated using ((select private.has_permission('geography:manage')));

-- =========================================================================================================
-- Tarifs : pricing_plans. Les versions actives sont publiques ; seule la permission réservée « pricing:manage »
-- (superadministrateur) crée une version ou en change l'état. Une version n'est jamais modifiée ni supprimée
-- (déclencheur de la phase 7) : pas de GRANT DELETE, et seules deux colonnes sont modifiables.
-- =========================================================================================================

grant select on public.pricing_plans to anon, authenticated;
grant insert (plan_code, currency_code, amount_minor, period_months, effective_from, effective_to, is_active)
  on public.pricing_plans to authenticated;
grant update (effective_to, is_active) on public.pricing_plans to authenticated;

create policy pricing_plans_select_active_anon on public.pricing_plans
  for select to anon using (is_active);

create policy pricing_plans_select_active_or_manager on public.pricing_plans
  for select to authenticated
  using (is_active or (select private.has_permission('pricing:manage')));

create policy pricing_plans_insert_manager on public.pricing_plans
  for insert to authenticated with check ((select private.has_permission('pricing:manage')));

create policy pricing_plans_update_manager on public.pricing_plans
  for update to authenticated
  using ((select private.has_permission('pricing:manage')))
  with check ((select private.has_permission('pricing:manage')));
