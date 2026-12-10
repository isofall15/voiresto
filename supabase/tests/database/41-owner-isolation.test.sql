-- Isolation entre restaurateurs (prompt 28, point 3). Pour CHAQUE ressource qui appartient à quelqu'un, un autre
-- restaurateur et un visiteur ne peuvent ni la lire, ni la modifier, ni la supprimer, ni en créer au nom de son
-- propriétaire. Un contrôle d'exhaustivité fait échouer ce test dès qu'une table, une vue, un espace de fichiers ou une
-- fonction appelable apparaît sans avoir été classé ici.
begin;

-- Départ « sans géographie », comme les autres matrices d'accès (le retrait est annulé en fin de transaction).
set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');

-- Identités : A (propriétaire des données), B (autre restaurateur), C (compte détenteur d'une permission), D
-- (restaurateur sans restaurant ni brouillon), E (compte de connexion sans profil).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a001', 'iso-a@exemple.test'),
  ('00000000-0000-0000-0000-00000000b001', 'iso-b@exemple.test'),
  ('00000000-0000-0000-0000-00000000c001', 'iso-c@exemple.test'),
  ('00000000-0000-0000-0000-00000000d001', 'iso-d@exemple.test'),
  ('00000000-0000-0000-0000-00000000e001', 'iso-e@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai isolation', email from auth.users where email like 'iso-%' and email <> 'iso-e@exemple.test';
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-00000000a001', 'restaurateur'),
  ('00000000-0000-0000-0000-00000000b001', 'restaurateur'),
  ('00000000-0000-0000-0000-00000000c001', 'admin'),
  ('00000000-0000-0000-0000-00000000d001', 'restaurateur');
insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-00000000c001', 'users:read');

-- A possède un restaurant publié (…01) et un brouillon (…02) ; B possède le sien (…03).
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, v.owner::uuid, v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries as c,
  (values
    ('41000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000a001', 'iso-publie', 'Iso publié'),
    ('41000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000a001', 'iso-brouillon', 'Iso brouillon'),
    ('41000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000b001', 'iso-voisin', 'Iso voisin')
  ) as v (id, owner, slug, name)
where c.iso2 = 'SN';
update public.restaurants set status = 'active' where id = '41000000-0000-0000-0000-000000000001';
update public.subscriptions
  set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '5 days',
      expires_at = now() + interval '30 days'
  where restaurant_id = '41000000-0000-0000-0000-000000000001';

insert into public.restaurant_drafts (owner_id, data, step) values ('00000000-0000-0000-0000-00000000a001', '{}', 2);
insert into public.restaurant_translations (restaurant_id, locale, description)
  values ('41000000-0000-0000-0000-000000000002', 'en', 'Private draft text');
insert into public.restaurant_photos (id, restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size)
  values ('42000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000002', '41000000-0000-0000-0000-000000000002/60000000-0000-0000-0000-000000000001.webp', 0, true, 'Salle', 'image/webp', 800, 600, 100000);
insert into public.restaurant_menus (id, restaurant_id, category_id, name, is_active)
  select '43000000-0000-0000-0000-000000000001', c.restaurant_id, c.id, 'Plat privé', false
  from public.menu_categories as c where c.restaurant_id = '41000000-0000-0000-0000-000000000002' and c.kind = 'lunch';
insert into public.menu_translations (menu_id, locale, name) values ('43000000-0000-0000-0000-000000000001', 'en', 'Private dish');
insert into public.payments (id, restaurant_id, subscription_id, purpose, amount_minor, currency_code, provider_code, method, status, confirmed_at, covers_from, covers_to, provider_reference)
  select '44000000-0000-0000-0000-000000000001', s.restaurant_id, s.id, 'subscription', 3000, 'XOF', 'wave', 'wave', 'succeeded', now(), now() - interval '1 day', now() + interval '29 days', 'iso-ref-1'
  from public.subscriptions as s where s.restaurant_id = '41000000-0000-0000-0000-000000000001';
insert into public.payment_transactions (id, payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref)
  values ('45000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001', 'charge', 'succeeded', 3000, 'XOF', 'wave', 'iso-tx-1');
insert into public.refunds (id, payment_id, amount_minor, currency_code, status)
  values ('46000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001', 1000, 'XOF', 'pending');
insert into public.sponsored_restaurants (id, restaurant_id, starts_at, ends_at, status)
  values ('47000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', now(), now() + interval '30 days', 'pending');
insert into public.notifications (id, user_id, type, channel)
  values ('48000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000a001', 'payment_succeeded', 'in_app');
insert into public.audit_logs (id, actor_id, action, resource_type, outcome)
  values ('49000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000a001', 'restaurant.update', 'restaurant', 'success');
-- Préparation : ces fichiers sont posés APRÈS l'enregistrement de leur photo (une gâchette refuse un nom déjà enregistré).
set local session_replication_role = replica;
insert into storage.objects (bucket_id, name) values
  ('restaurant-photos', '41000000-0000-0000-0000-000000000002/60000000-0000-0000-0000-000000000001.webp'),
  ('menu-photos', '41000000-0000-0000-0000-000000000002/60000000-0000-0000-0000-000000000001.webp');
set local session_replication_role = origin;

-- Identifiants tirés de la base : le rôle d'essai (B) ne peut pas les lire lui-même.
create temp table fx (k text primary key, v text);
insert into fx
  select 'cat_a', id::text from public.menu_categories where restaurant_id = '41000000-0000-0000-0000-000000000002' and kind = 'lunch'
  union all select 'cat_b', id::text from public.menu_categories where restaurant_id = '41000000-0000-0000-0000-000000000003' and kind = 'lunch'
  union all select 'sub_a', id::text from public.subscriptions where restaurant_id = '41000000-0000-0000-0000-000000000001'
  union all select 'a', '00000000-0000-0000-0000-00000000a001'
  union all select 'b', '00000000-0000-0000-0000-00000000b001'
  union all select 'c', '00000000-0000-0000-0000-00000000c001'
  union all select 'd', '00000000-0000-0000-0000-00000000d001'
  union all select 'e', '00000000-0000-0000-0000-00000000e001'
  union all select 'r1', '41000000-0000-0000-0000-000000000001'
  union all select 'r2', '41000000-0000-0000-0000-000000000002'
  union all select 'rb', '41000000-0000-0000-0000-000000000003'
  union all select 'sn', id::text from public.countries where iso2 = 'SN';

-- Tentative sous une identité : « ok:n » (n lignes) ou « err:SQLSTATE » ; les effets sont toujours annulés.
create function pg_temp.attempt(p_role text, p_user text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_sql text := p_sql;
  v_uid text;
  v_fx record;
  v_rows bigint;
  v_out text;
begin
  select v into v_uid from fx where k = p_user;
  for v_fx in select k, v from fx loop
    v_sql := replace(v_sql, '{' || v_fx.k || '}', v_fx.v);
  end loop;
  -- Ce sont les politiques de suppression qu'on vérifie, pas la protection contre les suppressions SQL directes.
  perform set_config('storage.allow_delete_query', 'true', true);
  perform set_config('request.jwt.claims',
    case when v_uid is null then '' else json_build_object('sub', v_uid, 'role', p_role)::text end, true);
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

-- « Rien obtenu » : aucune ligne, ou refus des droits.
create function pg_temp.nothing(p_result text)
returns boolean
language sql
as $fn$ select p_result in ('ok:0', 'err:42501'); $fn$;

-- ---------------------------------------------------------------------------------------------------------
-- Ressources qui ont un propriétaire : « rows » désigne les lignes de A (ou de C pour les permissions).
-- owner_sees : le propriétaire les lit (le journal d'audit, lui, est réservé aux auditeurs).
-- ---------------------------------------------------------------------------------------------------------
create temp table private_resources (resource text primary key, rows text, owner text, owner_sees boolean);
insert into private_resources values
  ('profiles', $q$select 1 from public.profiles where id = '{a}'$q$, 'a', true),
  ('user_roles', $q$select 1 from public.user_roles where user_id = '{a}'$q$, 'a', true),
  ('user_permissions', $q$select 1 from public.user_permissions where user_id = '{c}'$q$, 'c', true),
  ('restaurants', $q$select 1 from public.restaurants where owner_id = '{a}'$q$, 'a', true),
  ('restaurant_drafts', $q$select 1 from public.restaurant_drafts where owner_id = '{a}'$q$, 'a', true),
  ('restaurant_translations', $q$select 1 from public.restaurant_translations where restaurant_id = '{r2}'$q$, 'a', true),
  ('restaurant_photos', $q$select 1 from public.restaurant_photos where restaurant_id = '{r2}'$q$, 'a', true),
  ('restaurant_menus', $q$select 1 from public.restaurant_menus where restaurant_id = '{r2}'$q$, 'a', true),
  ('menu_categories', $q$select 1 from public.menu_categories where restaurant_id in ('{r1}', '{r2}')$q$, 'a', true),
  ('menu_translations', $q$select 1 from public.menu_translations where menu_id = '43000000-0000-0000-0000-000000000001'$q$, 'a', true),
  ('subscriptions', $q$select 1 from public.subscriptions where restaurant_id in ('{r1}', '{r2}')$q$, 'a', true),
  ('payments', $q$select 1 from public.payments where restaurant_id = '{r1}'$q$, 'a', true),
  ('payment_transactions', $q$select 1 from public.payment_transactions where payment_id = '44000000-0000-0000-0000-000000000001'$q$, 'a', true),
  ('refunds', $q$select 1 from public.refunds where payment_id = '44000000-0000-0000-0000-000000000001'$q$, 'a', true),
  ('sponsored_restaurants', $q$select 1 from public.sponsored_restaurants where restaurant_id = '{r1}'$q$, 'a', true),
  ('notifications', $q$select 1 from public.notifications where user_id = '{a}'$q$, 'a', true),
  ('audit_logs', $q$select 1 from public.audit_logs where actor_id = '{a}'$q$, 'a', false),
  -- Fichiers d'un restaurant non publié (ceux d'un restaurant publié sont publics, par conception).
  ('storage.objects', $q$select 1 from storage.objects where name like '{r2}/%'$q$, 'a', true);

-- Écritures que B ne doit jamais réussir. Chacune est d'abord jouée par le propriétaire de la base, pour prouver que la
-- requête est valable : un refus vient alors bien des droits, et non d'une erreur dans l'essai.
create temp table forbidden_writes (label text primary key, sql text);
insert into forbidden_writes values
  ('profiles : modifier', $q$update public.profiles set full_name = 'Pris' where id = '{a}'$q$),
  ('profiles : supprimer', $q$delete from public.profiles where id = '{d}'$q$),
  ('profiles : créer pour un autre', $q$insert into public.profiles (id, full_name, email) values ('{e}', 'Pris', 'iso-e@exemple.test')$q$),
  ('user_roles : promouvoir un autre', $q$insert into public.user_roles (user_id, role) values ('{a}', 'admin')$q$),
  ('user_roles : se promouvoir', $q$insert into public.user_roles (user_id, role) values ('{b}', 'admin')$q$),
  ('user_roles : retirer', $q$delete from public.user_roles where user_id = '{a}'$q$),
  ('user_permissions : se les accorder', $q$insert into public.user_permissions (user_id, permission_code) values ('{c}', 'audit:read')$q$),
  ('user_permissions : retirer', $q$delete from public.user_permissions where user_id = '{c}'$q$),
  ('restaurants : modifier', $q$update public.restaurants set name = 'Pris' where id = '{r1}'$q$),
  ('restaurants : changer l’état', $q$update public.restaurants set status = 'inactive' where id = '{r1}'$q$),
  ('restaurants : créer au nom d’un autre', $q$insert into public.restaurants (owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude) values ('{a}', 'iso-pris', 'Pris', '{sn}', 'Plateau', '221', '771234567', 14.69, -17.44)$q$),
  ('restaurant_drafts : modifier', $q$update public.restaurant_drafts set step = 3 where owner_id = '{a}'$q$),
  ('restaurant_drafts : supprimer', $q$delete from public.restaurant_drafts where owner_id = '{a}'$q$),
  ('restaurant_drafts : créer au nom d’un autre', $q$insert into public.restaurant_drafts (owner_id, data, step) values ('{d}', '{}', 1)$q$),
  ('restaurant_translations : créer', $q$insert into public.restaurant_translations (restaurant_id, locale, description) values ('{r2}', 'es', 'Pris')$q$),
  ('restaurant_translations : modifier', $q$update public.restaurant_translations set description = 'Pris' where restaurant_id = '{r2}'$q$),
  ('restaurant_translations : supprimer', $q$delete from public.restaurant_translations where restaurant_id = '{r2}'$q$),
  ('restaurant_photos : créer', $q$insert into public.restaurant_photos (restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size) values ('{r2}', '{r2}/60000000-0000-0000-0000-000000000009.webp', 1, false, 'Pris', 'image/webp', 800, 600, 100000)$q$),
  ('restaurant_photos : modifier', $q$update public.restaurant_photos set alt_text = 'Pris' where restaurant_id = '{r2}'$q$),
  ('restaurant_photos : supprimer', $q$delete from public.restaurant_photos where restaurant_id = '{r2}'$q$),
  ('restaurant_menus : créer', $q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('{r2}', '{cat_a}', 'Pris')$q$),
  ('restaurant_menus : modifier', $q$update public.restaurant_menus set name = 'Pris' where restaurant_id = '{r2}'$q$),
  ('restaurant_menus : supprimer', $q$delete from public.restaurant_menus where restaurant_id = '{r2}'$q$),
  ('menu_categories : modifier', $q$update public.menu_categories set start_time = '08:00', end_time = '09:00' where restaurant_id = '{r2}'$q$),
  ('menu_categories : supprimer', $q$delete from public.menu_categories where restaurant_id = '{r1}'$q$),
  ('menu_translations : créer', $q$insert into public.menu_translations (menu_id, locale, name) values ('43000000-0000-0000-0000-000000000001', 'es', 'Pris')$q$),
  ('menu_translations : modifier', $q$update public.menu_translations set name = 'Pris' where menu_id = '43000000-0000-0000-0000-000000000001'$q$),
  ('menu_translations : supprimer', $q$delete from public.menu_translations where menu_id = '43000000-0000-0000-0000-000000000001'$q$),
  ('subscriptions : prolonger', $q$update public.subscriptions set expires_at = now() + interval '400 days' where restaurant_id = '{r1}'$q$),
  ('subscriptions : modifier le prix', $q$update public.subscriptions set amount_minor = 1 where restaurant_id = '{r1}'$q$),
  ('payments : créer', $q$insert into public.payments (restaurant_id, subscription_id, purpose, amount_minor, currency_code, provider_code, method, status, provider_reference) values ('{r1}', '{sub_a}', 'subscription', 1, 'XOF', 'wave', 'wave', 'failed', 'iso-ref-2')$q$),
  ('payments : modifier', $q$update public.payments set status = 'failed' where restaurant_id = '{r1}'$q$),
  ('refunds : supprimer', $q$delete from public.refunds where payment_id = '44000000-0000-0000-0000-000000000001'$q$),
  ('payment_transactions : créer', $q$insert into public.payment_transactions (payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref) values ('44000000-0000-0000-0000-000000000001', 'charge', 'succeeded', 1, 'XOF', 'wave', 'iso-tx-2')$q$),
  ('refunds : créer', $q$insert into public.refunds (payment_id, amount_minor, currency_code, status) values ('44000000-0000-0000-0000-000000000001', 1, 'XOF', 'pending')$q$),
  ('sponsored_restaurants : créer', $q$insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at, status) values ('{r1}', now() + interval '40 days', now() + interval '70 days', 'pending')$q$),
  ('sponsored_restaurants : modifier', $q$update public.sponsored_restaurants set priority = 100 where restaurant_id = '{r1}'$q$),
  ('notifications : marquer lue', $q$update public.notifications set read_at = now() where user_id = '{a}'$q$),
  ('notifications : créer pour un autre', $q$insert into public.notifications (user_id, type, channel) values ('{a}', 'payment_succeeded', 'in_app')$q$),
  ('notifications : supprimer', $q$delete from public.notifications where user_id = '{a}'$q$),
  ('audit_logs : créer', $q$insert into public.audit_logs (actor_id, action, resource_type, outcome) values ('{a}', 'restaurant.update', 'restaurant', 'success')$q$),
  ('storage : déposer chez un autre', $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '{r2}/60000000-0000-0000-0000-000000000009.webp')$q$),
  ('storage : déposer chez un autre (publié)', $q$insert into storage.objects (bucket_id, name) values ('menu-photos', '{r1}/60000000-0000-0000-0000-000000000009.webp')$q$),
  ('storage : renommer', $q$update storage.objects set name = '{rb}/60000000-0000-0000-0000-000000000009.webp' where name like '{r2}/%' and bucket_id = 'menu-photos'$q$),
  ('storage : supprimer', $q$delete from storage.objects where name like '{r2}/%'$q$);

-- Suppressions que les liens entre tables empêchent même au propriétaire de la base : B, lui, est arrêté avant, par les
-- droits.
create temp table denied_by_rights (label text primary key, sql text);
insert into denied_by_rights values
  ('restaurants : supprimer', $q$delete from public.restaurants where id = '{r2}'$q$),
  ('payments : supprimer', $q$delete from public.payments where restaurant_id = '{r1}'$q$);

-- Références croisées : B écrit chez LUI mais en désignant quelque chose de A.
create temp table forbidden_references (label text primary key, sql text);
insert into forbidden_references values
  ('plat de B rangé dans une catégorie de A', $q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('{rb}', '{cat_a}', 'Pris')$q$),
  ('plat de B montrant une photo de A', $q$insert into public.restaurant_menus (restaurant_id, category_id, name, photo_path) values ('{rb}', '{cat_b}', 'Pris', '{r2}/60000000-0000-0000-0000-000000000001.webp')$q$),
  ('photo de B pointant le fichier de A', $q$insert into public.restaurant_photos (restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size) values ('{rb}', '{r2}/60000000-0000-0000-0000-000000000009.webp', 0, true, 'Pris', 'image/webp', 800, 600, 100000)$q$);

-- Fonctions d'administration, appelées par B sur les données de A.
create temp table admin_calls (name text primary key, sql text);
insert into admin_calls values
  ('admin_attach_locality', $q$select public.admin_attach_locality('{r1}', gen_random_uuid(), 'essai')$q$),
  ('admin_begin_refund', $q$select public.admin_begin_refund('44000000-0000-0000-0000-000000000001', 'essai')$q$),
  ('admin_create_price_version', $q$select public.admin_create_price_version('restaurant_base', 'XOF', 1, now() + interval '1 day')$q$),
  ('admin_end_sponsorship', $q$select public.admin_end_sponsorship('47000000-0000-0000-0000-000000000001', 'essai')$q$),
  ('admin_find_sponsorship_candidates', $q$select * from public.admin_find_sponsorship_candidates('Iso', 10)$q$),
  ('admin_grant_sponsorship', $q$select public.admin_grant_sponsorship('{r1}', 'essai')$q$),
  ('admin_list_sponsorships', $q$select * from public.admin_list_sponsorships(10, 0)$q$),
  ('admin_log_export', $q$select public.admin_log_export('restaurants', 1, '{}')$q$),
  ('admin_manage_subscription', $q$select public.admin_manage_subscription('{sub_a}', 'extend', 'essai', 30)$q$),
  ('admin_owner_restaurant_slugs', $q$select * from public.admin_owner_restaurant_slugs('{a}')$q$),
  ('admin_record_refund_reference', $q$select public.admin_record_refund_reference('46000000-0000-0000-0000-000000000001', 'essai')$q$),
  ('admin_review_item', $q$select public.admin_review_item('restaurant', '{r1}', 'approve', 'essai')$q$),
  ('admin_set_content_block', $q$select public.admin_set_content_block('menu', '43000000-0000-0000-0000-000000000001', true, 'essai')$q$),
  ('admin_set_restaurant_status', $q$select public.admin_set_restaurant_status('{r1}', 'suspend', 'essai')$q$),
  ('admin_statistics', $q$select public.admin_statistics(current_date - 1, current_date)$q$);

select plan(
  3
  + (select count(*) from private_resources)::int * 4
  + (select count(*) from forbidden_writes)::int * 3
  + (select count(*) from forbidden_references)::int
  + (select count(*) from admin_calls)::int
  + (select count(*) from denied_by_rights)::int
  + 4
);

-- 1. Exhaustivité : tout ce qui est exposé est classé.
select set_eq(
  $q$select table_name::text from information_schema.tables where table_schema = 'public'$q$,
  $q$select resource from private_resources where resource not like 'storage.%'
     union all select unnest(array[
       -- Administration seule, sans propriétaire (tests 12, 20, 21).
       'permissions', 'role_permissions', 'platform_settings', 'webhook_events', 'scheduled_job_runs',
       -- Référentiels lisibles par tous, écrits par l'administration seule (tests 05, 20, 22).
       'countries', 'country_admin_levels', 'administrative_regions', 'country_payment_methods', 'currencies', 'pricing_plans', 'advertisements',
       -- Vues publiques : restaurants publiés uniquement (tests 31, et ci-dessous).
       'public_restaurants', 'public_restaurant_photos', 'public_menu_categories', 'public_restaurant_menus'])$q$,
  'chaque table et vue exposée est classée (avec propriétaire, administration, référentiel ou publique)'
);
select set_eq(
  'select id::text from storage.buckets',
  array['restaurant-photos', 'menu-photos', 'ad-images'],
  'chaque espace de fichiers est classé'
);
select set_eq(
  $q$select p.proname::text from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
     where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))$q$,
  $q$select name from admin_calls
     union all select unnest(array['platform_public_settings', 'public_sitemap_restaurants', 'search_nearby_restaurants', 'search_nearby_with_sponsored', 'search_restaurants'])$q$,
  'chaque fonction appelable est classée (administration ou recherche publique)'
);

-- 2. Lectures.
select ok(pg_temp.attempt('postgres', null, rows) ~ '^ok:[1-9]', resource || ' : la donnée d’essai existe')
  from private_resources order by resource;
select ok(
  case when owner_sees then pg_temp.attempt('authenticated', owner, rows) ~ '^ok:[1-9]'
       else pg_temp.nothing(pg_temp.attempt('authenticated', owner, rows)) end,
  resource || case when owner_sees then ' : le propriétaire lit les siennes' else ' : réservé, même à son auteur' end)
  from private_resources order by resource;
select ok(pg_temp.nothing(pg_temp.attempt('authenticated', 'b', rows)), resource || ' : B ne lit rien de A')
  from private_resources order by resource;
select ok(pg_temp.nothing(pg_temp.attempt('anon', null, rows)), resource || ' : un visiteur ne lit rien')
  from private_resources order by resource;

-- 3. Écritures.
select ok(pg_temp.attempt('postgres', null, sql) ~ '^ok:[1-9]',
  label || ' : requête d’essai valable (' || pg_temp.attempt('postgres', null, sql) || ')')
  from forbidden_writes order by label;
select ok(pg_temp.nothing(pg_temp.attempt('authenticated', 'b', sql)),
  label || ' : refusé à B (' || pg_temp.attempt('authenticated', 'b', sql) || ')')
  from forbidden_writes order by label;
select ok(pg_temp.nothing(pg_temp.attempt('anon', null, sql)),
  label || ' : refusé au visiteur (' || pg_temp.attempt('anon', null, sql) || ')')
  from forbidden_writes order by label;
select ok(pg_temp.attempt('authenticated', 'b', sql) like 'err:%',
  label || ' : refusé (' || pg_temp.attempt('authenticated', 'b', sql) || ')')
  from forbidden_references order by label;

select is(pg_temp.attempt('authenticated', 'b', sql), 'err:42501', label || ' : refusé à B par les droits')
  from denied_by_rights order by label;

-- 4. Fonctions d'administration : un restaurateur n'obtient ni effet ni donnée.
select ok(pg_temp.nothing(pg_temp.attempt('authenticated', 'b', sql)),
  name || ' : refusée à B (' || pg_temp.attempt('authenticated', 'b', sql) || ')')
  from admin_calls order by name;

-- 5. Vues publiques : le restaurant publié se voit, le brouillon jamais.
select is(pg_temp.attempt('authenticated', 'b', $q$select 1 from public.public_restaurants where id = '{r1}'$q$), 'ok:1',
  'vues publiques : le restaurant publié de A est visible');
select is(
  pg_temp.attempt('authenticated', 'b', $q$select 1 from public.public_restaurants where id = '{r2}'
    union all select 1 from public.public_restaurant_photos where restaurant_id = '{r2}'
    union all select 1 from public.public_menu_categories where restaurant_id = '{r2}'
    union all select 1 from public.public_restaurant_menus where restaurant_id = '{r2}'$q$),
  'ok:0', 'vues publiques : rien du brouillon de A pour B');
select is(
  pg_temp.attempt('anon', null, $q$select 1 from public.public_restaurants where id = '{r2}'
    union all select 1 from public.public_restaurant_photos where restaurant_id = '{r2}'
    union all select 1 from public.public_restaurant_menus where restaurant_id = '{r2}'$q$),
  'ok:0', 'vues publiques : rien du brouillon de A pour un visiteur');
select is(
  (select count(*)::int from information_schema.columns where table_schema = 'public' and table_name like 'public\_%' and column_name = 'owner_id'),
  0, 'vues publiques : le propriétaire n’est jamais exposé');

select * from finish();

rollback;
