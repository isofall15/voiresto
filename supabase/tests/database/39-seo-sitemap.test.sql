-- Plan de site (prompt 24, migration 20261204170000) :
--   - seuls les restaurants ÉLIGIBLES y figurent : ni suspendu, ni expiré, ni brouillon ;
--   - la date est celle de la dernière modification de la fiche, d'un service, d'un plat ou d'une photo ;
--   - la fonction exposée est bornée, en SECURITY INVOKER, et ne rend que trois colonnes ; les tables restent fermées au visiteur.
-- Ce test suppose une base de départ SANS restaurant (état d'après « supabase db reset »).
begin;

select plan(14);

set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'plan@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values ('00000000-0000-0000-0000-0000000000a1', 'Plan', 'plan@exemple.test');

create function pg_temp.mk(p_n integer, p_status text, p_expires interval) returns uuid language plpgsql as $$
declare
  v_id uuid := ('61000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
begin
  insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
  select v_id, '00000000-0000-0000-0000-0000000000a1', 'plan-' || p_n, 'Plan ' || p_n, c.id, 'Plateau', '221', '77' || lpad(p_n::text, 7, '0'), 14.69, -17.44
  from public.countries as c where c.iso2 = 'SN';
  update public.subscriptions
    set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '60 days', expires_at = now() + p_expires
    where restaurant_id = v_id;
  update public.restaurants set status = p_status::public.restaurant_status where id = v_id;
  return v_id;
end;
$$;

-- 1 et 2 : éligibles ; 3 : suspendu ; 4 : abonnement échu ; 5 : brouillon.
select pg_temp.mk(1, 'active', interval '30 days');
select pg_temp.mk(2, 'active', interval '30 days');
select pg_temp.mk(3, 'suspended', interval '30 days');
select pg_temp.mk(4, 'active', interval '-1 day');
select pg_temp.mk(5, 'draft', interval '30 days');

insert into public.restaurant_menus (id, restaurant_id, category_id, name, position)
select '65000000-0000-0000-0000-000000000001', c.restaurant_id, c.id, 'Plat', 0
from public.menu_categories as c
where c.restaurant_id = '61000000-0000-0000-0000-000000000001' and c.kind = 'lunch';
insert into public.restaurant_photos (restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size)
values ('61000000-0000-0000-0000-000000000002',
        '61000000-0000-0000-0000-000000000002/66000000-0000-4000-8000-000000000002.webp',
        0, true, 'Salle', 'image/webp', 1200, 900, 50000);

-- Dates fixées sans les déclencheurs : le plat du restaurant 1 et la photo du restaurant 2 sont les plus récents.
set local session_replication_role = replica;
update public.restaurants set updated_at = '2026-01-10T00:00:00Z';
update public.menu_categories set updated_at = '2026-01-11T00:00:00Z';
update public.restaurant_menus set updated_at = '2026-03-05T12:00:00Z';
update public.restaurant_photos set created_at = '2026-02-07T08:30:00Z';
set local session_replication_role = origin;

create function pg_temp.run_as(p_role text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_out text;
begin
  execute format('set local role %I', p_role);
  begin
    execute format('select coalesce(string_agg(q::text, ''|''), '''') from (%s) as q', p_sql) into v_out;
  exception when others then
    v_out := 'erreur:' || sqlstate;
  end;
  reset role;
  return v_out;
end;
$fn$;
grant execute on function pg_temp.run_as(text, text) to public;

select is(
  pg_temp.run_as('anon', 'select slug from public.public_sitemap_restaurants(0, 100)'),
  '(plan-1)|(plan-2)',
  'le visiteur ne reçoit que les restaurants éligibles : ni suspendu, ni échu, ni brouillon');
select is(
  pg_temp.run_as('authenticated', 'select slug from public.public_sitemap_restaurants(0, 100)'),
  '(plan-1)|(plan-2)',
  'un compte connecté reçoit la même liste');
select is(
  (select last_modified from public.public_sitemap_restaurants(0, 100) where slug = 'plan-1'),
  '2026-03-05T12:00:00Z'::timestamptz,
  'date du restaurant 1 : celle de son plat, plus récent que sa fiche et ses services');
select is(
  (select last_modified from public.public_sitemap_restaurants(0, 100) where slug = 'plan-2'),
  '2026-02-07T08:30:00Z'::timestamptz,
  'date du restaurant 2 : celle de sa photo');
select is(
  (select distinct total from public.public_sitemap_restaurants(0, 100)), 2::bigint,
  'le total compte les restaurants éligibles');
select is(
  pg_temp.run_as('anon', 'select slug, total from public.public_sitemap_restaurants(1, 1)'),
  '(plan-2,2)',
  'découpage : décalage et limite, le total reste celui de la liste entière');
select is(
  pg_temp.run_as('anon', 'select slug from public.public_sitemap_restaurants(-5, 0)'),
  '(plan-1)',
  'un décalage négatif et une limite nulle sont ramenés aux bornes');
select is(
  pg_temp.run_as('anon', 'select slug from public.public_sitemap_restaurants(null, null)'),
  '(plan-1)',
  'des valeurs absentes sont ramenées aux bornes');
select ok(
  pg_get_functiondef('public.public_sitemap_restaurants(integer, integer)'::regprocedure) like '%least(greatest(coalesce(p_limit, 1), 1), 1000)%',
  'mille lignes au plus par appel');
select is(
  (select prosecdef from pg_proc where oid = 'public.public_sitemap_restaurants(integer, integer)'::regprocedure),
  false,
  'la fonction exposée est en SECURITY INVOKER');
select is(
  (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
   where a.attrelid = 'private.sitemap_restaurants'::regclass and a.attnum > 0),
  'slug,last_modified',
  'la vue ne contient que l''identifiant d''URL et la date');
select is(
  pg_temp.run_as('anon', 'select id from public.restaurants'), 'erreur:42501',
  'la table des restaurants reste fermée au visiteur');
select is(
  pg_temp.run_as('anon', 'select name from public.restaurant_menus'), 'erreur:42501',
  'la table des plats reste fermée au visiteur');
select ok(
  not has_table_privilege('anon', 'private.sitemap_restaurants', 'insert, update, delete')
  and not has_table_privilege('authenticated', 'private.sitemap_restaurants', 'insert, update, delete'),
  'aucune écriture possible par la vue');

select * from finish();
rollback;
