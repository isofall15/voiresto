-- Fonctions d'aide à l'autorisation : has_role, has_permission, is_admin, is_restaurant_owner et compléments
-- (prompt 08). Les rôles et permissions viennent des tables, jamais du jeton ; un compte suspendu n'a plus de droit.
begin;

select plan(49);

-- Départ « sans géographie » (état d'avant le prompt 13) : les graines chargent désormais les subdivisions et les niveaux
-- du pays pilote (Sénégal), dont trois niveaux obligatoires. Ce test crée ses propres restaurants (et, selon le cas, ses propres
-- niveaux) dans ce pays : il repart d'une base sans géographie, comme avant. Le retrait reste local à la transaction (annulée à la
-- fin) ; les gâchettes ordinaires sont suspendues le temps du retrait (clés étrangères entre subdivisions).
set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');
set local session_replication_role = origin;

-- ---------------------------------------------------------------------------------------------------------
-- Identités : propriétaire A, autre restaurateur B, administrateur sans permission, administrateur avec une
-- permission individuelle (users:read) et superadministrateur. Des administrateurs « à permission unique » et
-- « toutes sauf une » sont créés pour CHAQUE permission non réservée du catalogue.
-- ---------------------------------------------------------------------------------------------------------
-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@exemple.test'), ('00000000-0000-0000-0000-0000000000b1', 'b@exemple.test'), ('00000000-0000-0000-0000-0000000000c1', 'sans-permission@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'users-read@exemple.test'), ('00000000-0000-0000-0000-0000000000d1', 'super@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai ' || left(email, 3), email from auth.users where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000b1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000c1', 'admin'), ('00000000-0000-0000-0000-0000000000c2', 'admin'), ('00000000-0000-0000-0000-0000000000d1', 'superadmin');
insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-0000000000c2', 'users:read');

create temp table adm (perm text primary key, only_id uuid, others_id uuid);
do $$
declare
  p record;
  v_only uuid;
  v_others uuid;
begin
  -- « ALL » : toutes les permissions non réservées (aucune permission réservée n'est attribuable à un administrateur).
  v_only := gen_random_uuid();
  set local session_replication_role = replica;
  insert into auth.users (id, email) values (v_only, 'all-' || v_only || '@exemple.test');
  set local session_replication_role = origin;
  insert into public.profiles (id, full_name, email) values (v_only, 'Essai ALL', 'all-' || v_only || '@exemple.test');
  insert into public.user_roles (user_id, role) values (v_only, 'admin');
  insert into public.user_permissions (user_id, permission_code) select v_only, code from public.permissions where not is_reserved;
  insert into adm values ('ALL', v_only, v_only);
  for p in select code from public.permissions where not is_reserved loop
    v_only := gen_random_uuid();
    v_others := gen_random_uuid();
    set local session_replication_role = replica;
    insert into auth.users (id, email) values (v_only, 'only-' || v_only || '@exemple.test'), (v_others, 'oth-' || v_others || '@exemple.test');
    set local session_replication_role = origin;
    insert into public.profiles (id, full_name, email) values
      (v_only, 'Essai only', 'only-' || v_only || '@exemple.test'), (v_others, 'Essai oth', 'oth-' || v_others || '@exemple.test');
    insert into public.user_roles (user_id, role) values (v_only, 'admin'), (v_others, 'admin');
    insert into public.user_permissions (user_id, permission_code) values (v_only, p.code);
    insert into public.user_permissions (user_id, permission_code)
      select v_others, q.code from public.permissions as q where not q.is_reserved and q.code <> p.code;
    insert into adm values (p.code, v_only, v_others);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Données : cinq restaurants (R1 actif et visible, R2 brouillon de B, R3 suspendu, R4 actif mais abonnement échu
-- dans le temps, R5 inactif), leurs contenus, paiements, notifications, journal, paramètres, publicités,
-- référentiels.
-- ---------------------------------------------------------------------------------------------------------
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, v.owner::uuid, v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries as c,
  (values
    ('40000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'mat-un', 'Mat Un'), ('40000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000b1', 'mat-deux', 'Mat Deux'),
    ('40000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a1', 'mat-trois', 'Mat Trois'), ('40000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000b1', 'mat-quatre', 'Mat Quatre'),
    ('40000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000a1', 'mat-cinq', 'Mat Cinq')
  ) as v (id, owner, slug, name)
where c.iso2 = 'SN';

update public.restaurants set status = 'active' where id in ('40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e3', '40000000-0000-0000-0000-0000000000e4', '40000000-0000-0000-0000-0000000000e5');
update public.subscriptions
  set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '5 days',
      expires_at = now() + interval '30 days'
  where restaurant_id in ('40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e3', '40000000-0000-0000-0000-0000000000e5');
update public.subscriptions
  set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '60 days',
      expires_at = now() - interval '1 day'
  where restaurant_id = '40000000-0000-0000-0000-0000000000e4';
update public.restaurants set status = 'suspended' where id = '40000000-0000-0000-0000-0000000000e3';
update public.restaurants set status = 'inactive' where id = '40000000-0000-0000-0000-0000000000e5';

insert into public.restaurant_photos (id, restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size) values
  ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e1/60000000-0000-0000-0000-000000000001.webp', 0, true, 'Salle', 'image/webp', 800, 600, 100000),
  ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-0000000000e3', '40000000-0000-0000-0000-0000000000e3/60000000-0000-0000-0000-000000000001.webp', 0, true, 'Salle', 'image/webp', 800, 600, 100000);

update public.menu_categories set start_time = '11:00', end_time = '15:00', is_active = true
  where kind = 'lunch' and restaurant_id in ('40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e3');
insert into public.restaurant_menus (id, restaurant_id, category_id, name, is_active)
  select v.id::uuid, c.restaurant_id, c.id, v.name, v.active
  from (values ('70000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e1', 'Thieb', true), ('70000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-0000000000e1', 'Menu caché', false), ('70000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-0000000000e3', 'Menu suspendu', true))
    as v (id, rid, name, active)
  join public.menu_categories as c on c.restaurant_id = v.rid::uuid and c.kind = 'lunch';

insert into public.payments (id, restaurant_id, subscription_id, purpose, amount_minor, currency_code, provider_code, method, status, confirmed_at, covers_from, covers_to, provider_reference)
  select '80000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e1', s.id, 'subscription', 3000, 'XOF', 'wave', 'wave', 'succeeded', now(), now() - interval '1 day', now() + interval '29 days', 'ref-1'
  from public.subscriptions as s where s.restaurant_id = '40000000-0000-0000-0000-0000000000e1';
insert into public.payments (id, restaurant_id, subscription_id, purpose, amount_minor, currency_code, provider_code, method, status, provider_reference)
  select '80000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-0000000000e2', s.id, 'subscription', 3000, 'XOF', 'wave', 'wave', 'failed', 'ref-2'
  from public.subscriptions as s where s.restaurant_id = '40000000-0000-0000-0000-0000000000e2';
insert into public.webhook_events (id, provider_code, provider_event_id, signature_verified, processing_status, processed_at)
  values ('82000000-0000-0000-0000-000000000001', 'wave', 'evt-1', true, 'processed', now());
insert into public.payment_transactions (id, payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref, webhook_event_id)
  values ('81000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', 'charge', 'succeeded', 3000, 'XOF', 'wave', 'tx-1', '82000000-0000-0000-0000-000000000001');
insert into public.refunds (id, payment_id, amount_minor, currency_code, status) values ('83000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', 1000, 'XOF', 'pending');
insert into public.sponsored_restaurants (id, restaurant_id, starts_at, ends_at, status)
  values ('84000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e1', now(), now() + interval '30 days', 'pending');

insert into public.notifications (id, user_id, type, channel) values
  ('85000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'payment_succeeded', 'in_app'), ('85000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', 'payment_succeeded', 'in_app');
insert into public.audit_logs (id, action, resource_type, outcome) values ('86000000-0000-0000-0000-000000000001', 'restaurant.suspend', 'restaurant', 'success');
insert into public.platform_settings (key, value, description, is_sensitive) values
  ('site.name', '"Nearesto"', 'Nom du site', false), ('payments.keys', '{}', 'Réglage de paiement', true);
insert into public.advertisements (id, advertiser_name, title, target_url, placement_code, starts_at, ends_at, status) values
  ('87000000-0000-0000-0000-000000000001', 'Annonceur', 'Pub active', 'https://exemple.test/pub', 'home_top', now() - interval '1 day', now() + interval '10 days', 'active'),
  ('87000000-0000-0000-0000-000000000002', 'Annonceur', 'Pub brouillon', 'https://exemple.test/brouillon', 'home_top', now() - interval '1 day', now() + interval '10 days', 'draft');
insert into public.pricing_plans (id, plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
  values ('88000000-0000-0000-0000-000000000001', 'restaurant_base', 'XOF', 3500, 6, '2027-01-01 00:00:00+00', false);

insert into public.country_admin_levels (id, country_id, depth, code, labels, hierarchy_level, is_required)
  select v.id::uuid, c.id, v.depth, v.code, '{"fr": "Niveau"}'::jsonb, v.lvl::public.hierarchy_level, false
  from public.countries as c,
    (values ('30000000-0000-0000-0000-0000000000f1', 1, 'region', 'region'), ('30000000-0000-0000-0000-0000000000f2', 2, 'department', 'department')) as v (id, depth, code, lvl)
  where c.iso2 = 'SN';
insert into public.administrative_regions (id, country_id, level_id, code, name, source, data_version)
  select v.id::uuid, c.id, '30000000-0000-0000-0000-0000000000f1', v.code, v.name, 'essai', 'v0'
  from public.countries as c, (values ('31000000-0000-0000-0000-000000000001', 'R1', 'Région Un'), ('31000000-0000-0000-0000-000000000002', 'R2', 'Région Deux')) as v (id, code, name)
  where c.iso2 = 'SN';
insert into public.country_payment_methods (country_id, method, is_active)
  select id, 'wave', true from public.countries where iso2 = 'SN';

-- Fichiers de stockage de départ (insérés par le propriétaire de la base : hors RLS).
-- Préparation : ces fichiers sont posés APRÈS l'enregistrement de leur photo (une gâchette refuse un nom déjà enregistré).
set local session_replication_role = replica;
insert into storage.objects (bucket_id, name) values
  ('restaurant-photos', '40000000-0000-0000-0000-0000000000e1/60000000-0000-0000-0000-000000000001.webp'), ('restaurant-photos', '40000000-0000-0000-0000-0000000000e2/60000000-0000-0000-0000-000000000001.webp'),
  ('restaurant-photos', '40000000-0000-0000-0000-0000000000e3/60000000-0000-0000-0000-000000000001.webp'), ('restaurant-photos', '40000000-0000-0000-0000-0000000000e4/60000000-0000-0000-0000-000000000001.webp'),
  ('menu-photos', '40000000-0000-0000-0000-0000000000e1/60000000-0000-0000-0000-000000000001.webp'), ('menu-photos', '40000000-0000-0000-0000-0000000000e2/60000000-0000-0000-0000-000000000001.webp');
set local session_replication_role = origin;

-- Identifiants tirés de la base, substitués dans les requêtes d'essai ({cat_lunch_r1}...) : le rôle d'essai ne
-- lit pas cette table.
create temp table fx (k text primary key, v text);
insert into fx
  select 'cat_' || c.kind || '_r' || right(c.restaurant_id::text, 1), c.id::text from public.menu_categories as c;
insert into fx
  select 'sub_r' || right(s.restaurant_id::text, 1), s.id::text from public.subscriptions as s;

-- Tentative d'une opération sous une identité : retourne « ok:n » (n lignes lues ou modifiées) ou « err:SQLSTATE ».
-- Les effets sont annulés (sous-transaction) : les données de départ ne bougent jamais.
create function pg_temp.attempt(p_role text, p_uid uuid, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_sql text := replace(p_sql, '{uid}', coalesce(p_uid::text, '00000000-0000-0000-0000-000000000000'));
  v_fx record;
  v_rows bigint;
  v_out text;
begin
  for v_fx in select k, v from fx loop
    v_sql := replace(v_sql, '{' || v_fx.k || '}', v_fx.v);
  end loop;
  -- L'API Storage supprime avec le rôle de l'appelant (les politiques s'appliquent) ; la protection de Supabase contre
  -- les suppressions SQL directes est levée pour l'essai : ce sont les POLITIQUES de suppression qu'on vérifie.
  perform set_config('storage.allow_delete_query', 'true', true);
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  execute format('set local role %I', p_role);
  begin
    execute v_sql;
    get diagnostics v_rows = row_count;
    v_out := 'ok:' || v_rows;
    raise exception 'annulation' using errcode = 'P0001';
  exception when others then
    if sqlerrm <> 'annulation' then
      v_out := 'err:' || sqlstate;
    end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

create function pg_temp.expected(p_token text)
returns text
language sql
as $fn$
  select case p_token when 'E' then 'err:42501' when 'N' then 'ok:0' when '1' then 'ok:1' else p_token end;
$fn$;

create function pg_temp.eval(p_role text, p_uid uuid, p_expr text) returns text language plpgsql as $fn$
declare
  v_val text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
  begin
    execute 'select (' || p_expr || ')::text' into v_val;
  exception when others then
    v_val := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_val;
end;
$fn$;
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.has_role('restaurateur')$q$), 'true', 'has_role : le restaurateur détient son rôle');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.has_role('admin')$q$), 'false', 'has_role : le restaurateur n''est pas administrateur');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000d1', $q$private.has_role('superadmin')$q$), 'true', 'has_role : le superadministrateur détient son rôle');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000c1', $q$private.has_role('restaurateur')$q$), 'false', 'has_role : l''administrateur n''est pas restaurateur');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.has_permission('users:read')$q$), 'false', 'has_permission : aucune permission par défaut pour un restaurateur');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000c1', $q$private.has_permission('users:read')$q$), 'false', 'has_permission : un administrateur nouvellement créé n''a aucune permission');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000c2', $q$private.has_permission('users:read')$q$), 'true', 'has_permission : permission accordée individuellement à un administrateur');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000c2', $q$private.has_permission('audit:read')$q$), 'false', 'has_permission : une seule permission accordée, pas les autres');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000d1', $q$(select bool_and(private.has_permission(p.code)) from public.permissions as p)$q$), 'true', 'has_permission : le superadministrateur détient TOUTES les permissions du catalogue');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000d1', $q$private.has_permission('permission:inconnue')$q$), 'false', 'has_permission : une permission inconnue n''est détenue par personne');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000c2', $q$private.has_any_permission(array['audit:read', 'users:read'])$q$), 'true', 'has_any_permission : au moins une détenue');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000c2', $q$private.has_any_permission(array['audit:read', 'stats:read'])$q$), 'false', 'has_any_permission : aucune détenue');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000c1', $q$private.is_admin()$q$), 'true', 'is_admin : un administrateur sans permission est administrateur');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000d1', $q$private.is_admin()$q$), 'true', 'is_admin : le superadministrateur aussi');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.is_admin()$q$), 'false', 'is_admin : un restaurateur ne l''est pas');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.is_restaurant_owner('40000000-0000-0000-0000-0000000000e1')$q$), 'true', 'is_restaurant_owner : le propriétaire');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000b1', $q$private.is_restaurant_owner('40000000-0000-0000-0000-0000000000e1')$q$), 'false', 'is_restaurant_owner : un autre restaurateur');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000d1', $q$private.is_restaurant_owner('40000000-0000-0000-0000-0000000000e1')$q$), 'false', 'is_restaurant_owner : un superadministrateur n''est pas propriétaire');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.can_edit_restaurant('40000000-0000-0000-0000-0000000000e1')$q$), 'true', 'can_edit_restaurant : restaurant actif');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.can_edit_restaurant('40000000-0000-0000-0000-0000000000e3')$q$), 'false', 'can_edit_restaurant : restaurant suspendu (lecture seule pour le propriétaire)');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000b1', $q$private.can_edit_restaurant('40000000-0000-0000-0000-0000000000e2')$q$), 'true', 'can_edit_restaurant : brouillon');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.can_edit_restaurant('40000000-0000-0000-0000-0000000000e2')$q$), 'false', 'can_edit_restaurant : restaurant d''un autre');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.is_payment_owner('80000000-0000-0000-0000-000000000001')$q$), 'true', 'is_payment_owner : le paiement de son restaurant');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000b1', $q$private.is_payment_owner('80000000-0000-0000-0000-000000000001')$q$), 'false', 'is_payment_owner : le paiement d''un autre');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.is_active_account()$q$), 'true', 'is_active_account : compte actif');
-- Éligibilité publique (date d'expiration contrôlée à chaque appel).
select is(private.is_restaurant_eligible('40000000-0000-0000-0000-0000000000e1'), true, 'is_restaurant_eligible : restaurant actif, abonnement actif et non échu');
select is(private.is_restaurant_eligible('40000000-0000-0000-0000-0000000000e2'), false, 'is_restaurant_eligible : brouillon');
select is(private.is_restaurant_eligible('40000000-0000-0000-0000-0000000000e3'), false, 'is_restaurant_eligible : suspendu');
select is(private.is_restaurant_eligible('40000000-0000-0000-0000-0000000000e4'), false, 'is_restaurant_eligible : abonnement échu dans le temps alors que son statut est encore actif');
select is(private.is_restaurant_eligible('40000000-0000-0000-0000-0000000000e5'), false, 'is_restaurant_eligible : inactif');

-- Analyse du chemin de stockage : sûre (jamais d'erreur de conversion).
select is(private.storage_restaurant_id('40000000-0000-0000-0000-0000000000e1/60000000-0000-0000-0000-000000000001.webp'), '40000000-0000-0000-0000-0000000000e1'::uuid, 'storage_restaurant_id : le premier dossier est le restaurant');
select is(private.storage_restaurant_id('pas-un-uuid/x.webp'), null, 'storage_restaurant_id : nul si le dossier n''est pas un uuid');
select is(private.storage_restaurant_id(''), null, 'storage_restaurant_id : nul pour un chemin vide');
select is(private.storage_restaurant_id('40000000-0000-0000-0000-0000000000e1'), null, 'storage_restaurant_id : nul sans dossier');

-- La suspension d'un compte prend effet immédiatement : plus aucun rôle, plus aucune permission, plus de droit.
update public.profiles set is_active = false where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', 'private.has_role(''restaurateur'')'), 'false', 'compte suspendu : plus de rôle');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', 'private.is_active_account()'), 'false', 'compte suspendu : compte inactif');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$private.can_edit_restaurant('40000000-0000-0000-0000-0000000000e1')$q$), 'false', 'compte suspendu : ne modifie plus ses restaurants');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000c2', 'private.has_permission(''users:read'')'), 'false', 'administrateur suspendu : plus de permission');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000d1', 'private.has_permission(''users:read'')'), 'false', 'superadministrateur suspendu : plus de permission');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000d1', 'private.is_admin()'), 'false', 'superadministrateur suspendu : n''est plus administrateur');
update public.profiles set is_active = true where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1');

-- Une permission individuelle ne compte que pour un administrateur : oubliée sur un restaurateur, elle est sans effet.
insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-0000000000a1', 'audit:read');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', 'private.has_permission(''audit:read'')'), 'false', 'permission individuelle sur un non-administrateur : sans effet');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000a1', 'admin');
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', 'private.has_permission(''audit:read'')'), 'true', 'la même permission compte dès que l''utilisateur devient administrateur');
delete from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000a1' and role = 'admin';
select is(pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000a1', 'private.has_permission(''audit:read'')'), 'false', 'retirer le rôle d''administrateur révoque aussitôt la permission');

-- Le jeton ne donne aucun droit : un « rôle » placé dans ses métadonnées est sans effet.
select is(
  pg_temp.eval('authenticated', '00000000-0000-0000-0000-0000000000b1', 'private.has_role(''superadmin'') or private.has_permission(''roles:manage'')'),
  'false', 'un rôle de superadministrateur annoncé par l''utilisateur lui-même ne donne aucun droit');

-- Droits d'exécution : jamais PUBLIC ; les rôles de l'API n'ont que les fonctions nécessaires à leurs politiques.
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname in ('has_role', 'has_permission', 'has_any_permission', 'is_admin', 'is_restaurant_owner', 'can_edit_restaurant', 'is_payment_owner', 'is_active_account', 'user_has_role')
     and has_function_privilege('anon', p.oid, 'EXECUTE')),
  0, 'les fonctions d''identité ne sont pas exécutables par le visiteur');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname in ('is_restaurant_eligible', 'storage_restaurant_id') and has_function_privilege('anon', p.oid, 'EXECUTE')),
  2, 'le visiteur n''exécute que l''éligibilité et l''analyse de chemin (lecture publique des photos)');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname in ('has_role', 'has_permission', 'has_any_permission', 'is_admin', 'is_restaurant_owner', 'can_edit_restaurant', 'is_payment_owner', 'is_active_account', 'is_restaurant_eligible', 'storage_restaurant_id', 'user_has_role') and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  11, 'le compte connecté exécute les onze fonctions d''aide');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname in ('has_role', 'has_permission', 'has_any_permission', 'is_admin', 'is_restaurant_owner', 'can_edit_restaurant', 'is_payment_owner', 'is_active_account', 'is_restaurant_eligible', 'storage_restaurant_id', 'user_has_role')
     and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')),
  0, 'aucune fonction d''aide n''est exécutable par PUBLIC');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname in ('has_role', 'has_permission', 'has_any_permission', 'is_admin', 'is_restaurant_owner', 'can_edit_restaurant', 'is_payment_owner', 'is_active_account', 'is_restaurant_eligible', 'user_has_role')
     and (not p.prosecdef or not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""'])),
  0, 'chaque fonction d''aide est SECURITY DEFINER avec un search_path vide');

select * from finish();

rollback;
