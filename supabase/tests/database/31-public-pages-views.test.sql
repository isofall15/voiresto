-- Vues publiques des pages de restaurants et de menus (prompt 17, migration 20261124100000) :
--   - les miniatures des photos et des menus sont exposées (colonne thumbnail_path), seulement pour un restaurant ÉLIGIBLE ;
--   - les QUATRE vues publiques ont EXACTEMENT les colonnes attendues : aucune donnée privée (propriétaire, statut, abonnement,
--     visibilité, position précise des photos...) ne peut s'y ajouter sans faire échouer ce test ;
--   - elles restent en « security_invoker », lisibles par le visiteur, alors que les tables de base lui restent fermées.
-- Ce test suppose une base de départ SANS restaurant (état d'après « supabase db reset »).
begin;

select plan(36);

-- ---------------------------------------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------------------------------------
set local session_replication_role = replica;
delete from public.administrative_regions;
delete from public.country_admin_levels;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'pages@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values ('00000000-0000-0000-0000-0000000000a1', 'Pages', 'pages@exemple.test');

-- E : restaurant ÉLIGIBLE ; S : SUSPENDU. Chacun a deux photos et deux menus avec miniature.
create function pg_temp.mk(p_n integer, p_status text) returns uuid language plpgsql as $$
declare
  v_id uuid := ('51000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
begin
  insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
  select v_id, '00000000-0000-0000-0000-0000000000a1', 'pages-' || p_n, 'Pages ' || p_n, c.id, 'Plateau', '221', '77' || lpad(p_n::text, 7, '0'), 14.69, -17.44
  from public.countries as c where c.iso2 = 'SN';
  update public.subscriptions
    set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '60 days', expires_at = now() + interval '30 days'
    where restaurant_id = v_id;
  update public.restaurants set status = p_status::public.restaurant_status where id = v_id;
  return v_id;
end;
$$;
select pg_temp.mk(1, 'active');
select pg_temp.mk(2, 'suspended');

insert into public.restaurant_photos (id, restaurant_id, storage_path, thumbnail_path, position, is_primary, alt_text, content_type, width, height, byte_size)
select ('52000000-0000-0000-0000-' || lpad((r.n * 10 + p.n)::text, 12, '0'))::uuid,
       ('51000000-0000-0000-0000-' || lpad(r.n::text, 12, '0'))::uuid,
       '51000000-0000-0000-0000-' || lpad(r.n::text, 12, '0') || '/53000000-0000-4000-8000-' || lpad((r.n * 10 + p.n)::text, 12, '0') || '.webp',
       '51000000-0000-0000-0000-' || lpad(r.n::text, 12, '0') || '/54000000-0000-4000-8000-' || lpad((r.n * 10 + p.n)::text, 12, '0') || '.webp',
       p.n, p.n = 1, 'Pages', 'image/webp', 1200, 900, 50000
from (values (1), (2)) as r (n), (values (1), (2)) as p (n);

create temp table cat as select restaurant_id, kind::text as kind, id from public.menu_categories;
grant select on cat to public;
update public.menu_categories set start_time = '11:00', end_time = '15:00', is_active = true where kind = 'lunch';
update public.menu_categories set is_active = false where kind <> 'lunch';

insert into public.restaurant_menus (id, restaurant_id, category_id, name, position, is_active, photo_path, thumbnail_path)
select ('55000000-0000-0000-0000-' || lpad((r.n * 10 + m.n)::text, 12, '0'))::uuid,
       ('51000000-0000-0000-0000-' || lpad(r.n::text, 12, '0'))::uuid,
       (select id from cat where restaurant_id = ('51000000-0000-0000-0000-' || lpad(r.n::text, 12, '0'))::uuid and kind = 'lunch'),
       'Menu ' || m.n, m.n, m.active,
       case when m.n = 1 then '51000000-0000-0000-0000-' || lpad(r.n::text, 12, '0') || '/56000000-0000-4000-8000-' || lpad((r.n * 10 + m.n)::text, 12, '0') || '.webp' end,
       case when m.n = 1 then '51000000-0000-0000-0000-' || lpad(r.n::text, 12, '0') || '/57000000-0000-4000-8000-' || lpad((r.n * 10 + m.n)::text, 12, '0') || '.webp' end
from (values (1), (2)) as r (n), (values (1, true), (2, false)) as m (n, active);

create function pg_temp.run_as(p_role text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_rows bigint;
  v_out text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_out := 'ok:' || v_rows;
    raise exception 'annulation' using errcode = 'P0001';
  exception when others then
    if sqlerrm <> 'annulation' then
      v_out := 'err:' || sqlstate;
    end if;
  end;
  reset role;
  return v_out;
end;
$fn$;
grant execute on function pg_temp.run_as(text, text) to public;

-- ---------------------------------------------------------------------------------------------------------
-- Colonnes EXACTES des quatre vues publiques (toute colonne en plus, donc toute fuite possible, fait échouer ce test)
-- ---------------------------------------------------------------------------------------------------------
select columns_are('public', 'public_restaurants',
  array['id', 'slug', 'name', 'description', 'country_id', 'region_id', 'department_id', 'arrondissement_id', 'commune_id', 'locality_id',
        'neighborhood', 'manual_locality', 'phone_country_code', 'phone_number', 'latitude', 'longitude', 'timezone',
        'primary_locale'],
  'public_restaurants : colonnes exactes (ni propriétaire, ni statut, ni visibilité, ni abonnement)');
select columns_are('public', 'public_restaurant_photos',
  array['id', 'restaurant_id', 'storage_path', 'alt_text', 'position', 'is_primary', 'width', 'height', 'thumbnail_path'],
  'public_restaurant_photos : colonnes exactes (la miniature en plus, ni type de contenu, ni poids)');
select columns_are('public', 'public_menu_categories',
  array['id', 'restaurant_id', 'kind', 'start_time', 'end_time'],
  'public_menu_categories : colonnes exactes (ni état d''activation, ni date)');
select columns_are('public', 'public_restaurant_menus',
  array['id', 'restaurant_id', 'category_id', 'name', 'description', 'photo_path', 'position', 'thumbnail_path'],
  'public_restaurant_menus : colonnes exactes (la miniature en plus, ni état d''activation)');

select has_column('public', 'public_restaurant_photos', 'thumbnail_path', 'la vue des photos expose la miniature');
select has_column('public', 'public_restaurant_menus', 'thumbnail_path', 'la vue des menus expose la miniature');
select col_type_is('public', 'public_restaurant_photos', 'thumbnail_path', 'text', 'miniature d''une photo : texte');
select col_type_is('public', 'public_restaurant_menus', 'thumbnail_path', 'text', 'miniature d''un menu : texte');

-- Les vues du schéma private (première couche) portent la miniature en DERNIÈRE colonne (ajout compatible).
select is((select (array_agg(attname::text order by attnum))[count(*)]
           from pg_attribute where attrelid = 'private.visible_restaurant_photos'::regclass and attnum > 0 and not attisdropped),
          'thumbnail_path', 'private.visible_restaurant_photos : la miniature est la dernière colonne');
select is((select (array_agg(attname::text order by attnum))[count(*)]
           from pg_attribute where attrelid = 'private.visible_restaurant_menus'::regclass and attnum > 0 and not attisdropped),
          'thumbnail_path', 'private.visible_restaurant_menus : la miniature est la dernière colonne');

-- ---------------------------------------------------------------------------------------------------------
-- Les vues restent « security_invoker », lisibles par le visiteur ; les tables de base lui restent fermées
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname in ('public_restaurants', 'public_restaurant_photos', 'public_menu_categories', 'public_restaurant_menus')
     and 'security_invoker=true' = any (c.reloptions)),
  4, 'les quatre vues publiques sont en security_invoker');
select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and grantee = 'anon' and privilege_type = 'SELECT'
     and table_name in ('public_restaurants', 'public_restaurant_photos', 'public_menu_categories', 'public_restaurant_menus')),
  4, 'le visiteur lit les quatre vues');
select is(pg_temp.run_as('anon', $q$select thumbnail_path from public.restaurant_photos$q$), 'err:42501', 'le visiteur ne lit pas la table des photos (miniature comprise)');
select is(pg_temp.run_as('anon', $q$select thumbnail_path from public.restaurant_menus$q$), 'err:42501', 'ni celle des menus');
select is(pg_temp.run_as('anon', $q$select owner_id from public.public_restaurants$q$), 'err:42703', 'le propriétaire n''est pas une colonne publique');
select is(pg_temp.run_as('anon', $q$select status from public.public_restaurants$q$), 'err:42703', 'le statut non plus');
select is(pg_temp.run_as('anon', $q$select is_publicly_visible from public.public_restaurants$q$), 'err:42703', 'ni la visibilité');

-- ---------------------------------------------------------------------------------------------------------
-- Le visiteur voit les miniatures du restaurant ÉLIGIBLE seulement
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurants where slug = 'pages-1'$q$), 'ok:1', 'le restaurant éligible est public');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurants where slug = 'pages-2'$q$), 'ok:0', 'le restaurant suspendu ne l''est pas');

select is(pg_temp.run_as('anon', $q$select thumbnail_path from public.public_restaurant_photos where restaurant_id = '51000000-0000-0000-0000-000000000001'$q$), 'ok:2', 'deux photos publiques avec leur miniature');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurant_photos where restaurant_id = '51000000-0000-0000-0000-000000000001' and thumbnail_path is not null$q$), 'ok:2', 'chacune a une miniature');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurant_photos where restaurant_id = '51000000-0000-0000-0000-000000000002'$q$), 'ok:0', 'aucune photo (ni miniature) d''un restaurant suspendu');

select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurant_menus where restaurant_id = '51000000-0000-0000-0000-000000000001'$q$), 'ok:1', 'un seul menu public : le menu désactivé n''apparaît pas');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurant_menus where restaurant_id = '51000000-0000-0000-0000-000000000001' and thumbnail_path like '%/57000000-%'$q$), 'ok:1', 'la miniature du menu public est exposée');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurant_menus where restaurant_id = '51000000-0000-0000-0000-000000000002'$q$), 'ok:0', 'aucun menu d''un restaurant suspendu');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurant_menus where thumbnail_path is not null and restaurant_id = '51000000-0000-0000-0000-000000000002'$q$), 'ok:0', 'ni miniature de menu d''un restaurant suspendu');

select is((select count(*)::int from public.public_menu_categories where restaurant_id = '51000000-0000-0000-0000-000000000001'), 1, 'seules les catégories ACTIVES sont publiques (le déjeuner)');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_menu_categories where restaurant_id = '51000000-0000-0000-0000-000000000001' and kind = 'lunch' and start_time = '11:00' and end_time = '15:00'$q$), 'ok:1', 'ses horaires sont publics');

-- Un abonnement échu dans le temps (statut encore « actif ») retire aussitôt les miniatures publiques.
update public.subscriptions set expires_at = now() - interval '1 minute' where restaurant_id = '51000000-0000-0000-0000-000000000001';
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurant_photos where restaurant_id = '51000000-0000-0000-0000-000000000001'$q$), 'ok:0', 'abonnement échu : plus aucune photo publique');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurant_menus where restaurant_id = '51000000-0000-0000-0000-000000000001'$q$), 'ok:0', 'plus aucun menu public');
select is(pg_temp.run_as('anon', $q$select 1 from public.public_restaurants where slug = 'pages-1'$q$), 'ok:0', 'plus de restaurant public');

-- Un compte connecté qui n'est pas propriétaire voit la même chose qu'un visiteur.
select is(pg_temp.run_as('authenticated', $q$select 1 from public.public_restaurant_photos where restaurant_id = '51000000-0000-0000-0000-000000000002'$q$), 'ok:0', 'un compte connecté ne voit pas non plus les photos d''un restaurant suspendu');
select is(pg_temp.run_as('authenticated', $q$select thumbnail_path from public.public_restaurant_menus$q$), 'ok:0', 'ni les miniatures de menus d''un restaurant non éligible');

-- Droits d'écriture : les vues sont en lecture seule pour le visiteur.
-- (Refus quel qu'en soit le code : 42501 faute de droit, ou 55000 car la vue n'est pas modifiable.)
select alike(pg_temp.run_as('anon', $q$update public.public_restaurant_photos set thumbnail_path = null$q$), 'err:%', 'le visiteur ne modifie pas une vue publique');
select alike(pg_temp.run_as('anon', $q$delete from public.public_restaurant_menus$q$), 'err:%', 'ni ne supprime');
select is((select count(*)::int from public.restaurant_photos where thumbnail_path is null), 0, 'aucune miniature n''a été effacée par ces tentatives');

select * from finish();
rollback;
