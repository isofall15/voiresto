-- Politiques RLS et privilèges de colonnes : publicités, notifications, journal d'audit et paramètres de la
-- plateforme (prompt 08, docs/roles-permissions.md section 5.5).

-- =========================================================================================================
-- advertisements : les publicités actives sont publiques ; la gestion exige « ads:manage ».
-- =========================================================================================================

-- Un visiteur ne lit que les colonnes utiles à l'affichage : ni l'auteur interne ni le statut ni les dates
-- de gestion. Les colonnes se listent une à une.
grant select (id, advertiser_name, title, image_path, target_url, placement_code, country_id, locale, starts_at, ends_at)
  on public.advertisements to anon;
grant select on public.advertisements to authenticated;
-- « created_by » est posé par le déclencheur (identité authentifiée), jamais fourni par le client.
grant insert (advertiser_name, title, image_path, target_url, placement_code, country_id, locale, starts_at, ends_at, status)
  on public.advertisements to authenticated;
grant update (advertiser_name, title, image_path, target_url, placement_code, country_id, locale, starts_at, ends_at, status)
  on public.advertisements to authenticated;
grant delete on public.advertisements to authenticated;

create trigger advertisements_a_stamp_actor
  before insert on public.advertisements
  for each row execute function private.stamp_actor('created_by');

create policy advertisements_select_active_anon on public.advertisements
  for select to anon
  using (status = 'active' and starts_at <= now() and ends_at > now());

create policy advertisements_select_active_or_manager on public.advertisements
  for select to authenticated
  using (
    (status = 'active' and starts_at <= now() and ends_at > now())
    or (select private.has_permission('ads:manage'))
  );

create policy advertisements_insert_manager on public.advertisements
  for insert to authenticated with check ((select private.has_permission('ads:manage')));

create policy advertisements_update_manager on public.advertisements
  for update to authenticated
  using ((select private.has_permission('ads:manage')))
  with check ((select private.has_permission('ads:manage')));

create policy advertisements_delete_manager on public.advertisements
  for delete to authenticated using ((select private.has_permission('ads:manage')));

-- =========================================================================================================
-- notifications : chacun lit les siennes et les marque comme lues ; elles sont créées par le serveur.
-- =========================================================================================================

grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create policy notifications_select_own on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Marquer comme lue : sa propre notification, la seule colonne « read_at » (GRANT de colonne + déclencheur de
-- la phase 7).
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- =========================================================================================================
-- audit_logs : lecture réservée aux administrateurs détenant « audit:read » ; insertion par le serveur
-- uniquement ; ni modification ni suppression pour personne (déclencheurs de la phase 7).
-- =========================================================================================================

grant select on public.audit_logs to authenticated;

create policy audit_logs_select_auditor on public.audit_logs
  for select to authenticated
  using ((select private.has_permission('audit:read')));

-- =========================================================================================================
-- platform_settings : un paramètre ordinaire se gère avec « settings:manage » ; un paramètre sensible
-- (sécurité, paiement) exige la permission réservée « settings:manage_sensitive » (superadministrateur).
-- La même condition protège la lecture, la création, la modification et la suppression, et elle est vérifiée
-- avant ET après l'écriture : on ne peut pas rendre sensible, ni « désensibiliser », un paramètre sans droit.
-- =========================================================================================================

grant select, delete on public.platform_settings to authenticated;
grant insert (key, value, description, is_sensitive) on public.platform_settings to authenticated;
grant update (value, description, is_sensitive) on public.platform_settings to authenticated;

create trigger platform_settings_a_stamp_actor
  before insert or update on public.platform_settings
  for each row execute function private.stamp_actor('updated_by');

create policy platform_settings_select_manager on public.platform_settings
  for select to authenticated
  using (
    (not is_sensitive and (select private.has_permission('settings:manage')))
    or (select private.has_permission('settings:manage_sensitive'))
  );

create policy platform_settings_insert_manager on public.platform_settings
  for insert to authenticated
  with check (
    (not is_sensitive and (select private.has_permission('settings:manage')))
    or (select private.has_permission('settings:manage_sensitive'))
  );

create policy platform_settings_update_manager on public.platform_settings
  for update to authenticated
  using (
    (not is_sensitive and (select private.has_permission('settings:manage')))
    or (select private.has_permission('settings:manage_sensitive'))
  )
  with check (
    (not is_sensitive and (select private.has_permission('settings:manage')))
    or (select private.has_permission('settings:manage_sensitive'))
  );

create policy platform_settings_delete_manager on public.platform_settings
  for delete to authenticated
  using (
    (not is_sensitive and (select private.has_permission('settings:manage')))
    or (select private.has_permission('settings:manage_sensitive'))
  );
