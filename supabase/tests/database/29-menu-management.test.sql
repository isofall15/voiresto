-- Gestion des menus par leur propriétaire (prompt 15) : politiques d'accès, limite de quinze, horaires, miniature.
--   - seizième menu refusé (déclencheur, verrou sur la ligne de la catégorie) ; les envois simultanés sont éprouvés par
--     tests/supabase/menu-limit-concurrency.test.ts et tests/supabase/menu-management.test.ts ;
--   - un menu est toujours rattaché à une catégorie du MÊME restaurant (clé étrangère composite) ;
--   - un restaurateur A ne lit, ne modifie, ne supprime rien dans les menus et les catégories d'un restaurateur B ;
--   - horaires : début et fin ensemble, jamais égaux, catégorie active avec horaires, fin le lendemain acceptée ;
--   - miniature de la photo d'un menu : format imposé, dossier du restaurant, liée à la photo, immuable côté chemin.
begin;

select plan(54);

set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');
set local session_replication_role = origin;

-- Identités : restaurateurs A et B.
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@exemple.test'), ('00000000-0000-0000-0000-0000000000b1', 'b@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai ' || left(email, 1), email from auth.users where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000b1', 'restaurateur');

-- Restaurants : RA1 (A), RA2 (A, suspendu), RB (B). Chacun reçoit ses quatre catégories de la base.
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, v.owner::uuid, v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries as c,
  (values
    ('91000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'menus-a-un', 'Menus A1'),
    ('91000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'menus-a-deux', 'Menus A2'),
    ('91000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'menus-b-un', 'Menus B1')
  ) as v (id, owner, slug, name)
where c.iso2 = 'SN';
update public.restaurants set status = 'suspended' where id = '91000000-0000-0000-0000-0000000000a2';

-- Identifiants des catégories (un par restaurant et par service), pour les écrire en clair dans les requêtes.
create temp table cat as
  select restaurant_id, kind::text as kind, id from public.menu_categories;
grant select on cat to public;

create function pg_temp.cat_id(p_restaurant text, p_kind text) returns text language sql as
  $$ select id::text from cat where restaurant_id = p_restaurant::uuid and kind = p_kind $$;
grant execute on function pg_temp.cat_id(text, text) to public;

-- Fixture : QUATORZE menus au déjeuner de RA1 ; un menu au dîner de RB ; un menu avec photo dans RA1 (goûter).
insert into public.restaurant_menus (restaurant_id, category_id, name, position)
select '91000000-0000-0000-0000-0000000000a1', pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'lunch')::uuid, 'Menu ' || n, n
from generate_series(1, 14) as n;
insert into public.restaurant_menus (id, restaurant_id, category_id, name) values
  ('92000000-0000-0000-0000-0000000000b1', '91000000-0000-0000-0000-0000000000b1', pg_temp.cat_id('91000000-0000-0000-0000-0000000000b1', 'dinner')::uuid, 'Menu de B');
insert into public.restaurant_menus (id, restaurant_id, category_id, name, photo_path, thumbnail_path) values
  ('92000000-0000-0000-0000-0000000000a1', '91000000-0000-0000-0000-0000000000a1', pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'snack')::uuid, 'Menu photo',
   '91000000-0000-0000-0000-0000000000a1/93000000-0000-4000-8000-000000000001.webp', '91000000-0000-0000-0000-0000000000a1/93000000-0000-4000-8000-000000000002.webp');
insert into public.restaurant_menus (id, restaurant_id, category_id, name) values
  ('92000000-0000-0000-0000-0000000000a2', '91000000-0000-0000-0000-0000000000a2', pg_temp.cat_id('91000000-0000-0000-0000-0000000000a2', 'lunch')::uuid, 'Menu suspendu');

create function pg_temp.run_as(p_uid uuid, p_role text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_rows bigint;
  v_out text;
begin
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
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
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;
grant execute on function pg_temp.run_as(uuid, text, text) to public;

-- ---------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------
select has_column('public', 'restaurant_menus', 'thumbnail_path', 'restaurant_menus : colonne de la miniature');
select has_trigger('public', 'restaurant_menus', 'restaurant_menus_enforce_limit', 'restaurant_menus : limite de quinze par déclencheur');
select col_is_fk('public', 'restaurant_menus', array['category_id', 'restaurant_id'], 'restaurant_menus : la catégorie est celle du même restaurant (clé composite)');

-- ---------------------------------------------------------------------------------------------------------
-- Quinze menus au plus par catégorie
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('91000000-0000-0000-0000-0000000000a1', %L, 'Quinzième')$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'lunch'))),
  'ok:1', 'le quinzième menu est accepté (quatorze déjà présents)');

insert into public.restaurant_menus (restaurant_id, category_id, name, position)
  values ('91000000-0000-0000-0000-0000000000a1', pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'lunch')::uuid, 'Quinzième', 15);

select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('91000000-0000-0000-0000-0000000000a1', %L, 'Seizième')$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'lunch'))),
  'err:23514', 'le SEIZIÈME menu est refusé par la base, par le propriétaire lui-même');
select is(
  (select count(*)::int from public.restaurant_menus where category_id = pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'lunch')::uuid), 15,
  'la catégorie compte exactement quinze menus');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$insert into public.restaurant_menus (restaurant_id, category_id, name, is_active) values ('91000000-0000-0000-0000-0000000000a1', %L, 'Désactivé', false)$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'lunch'))),
  'err:23514', 'un menu désactivé compte aussi dans la limite');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('91000000-0000-0000-0000-0000000000a1', %L, 'Dans une autre catégorie')$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'dinner'))),
  'ok:1', 'une autre catégorie du même restaurant n''est pas touchée par la limite');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.restaurant_menus set category_id = %L where id = '92000000-0000-0000-0000-0000000000a1'$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'lunch'))),
  'err:23514', 'déplacer un menu vers une catégorie pleine est refusé');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.restaurant_menus set category_id = %L where id = '92000000-0000-0000-0000-0000000000a1'$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'dinner'))),
  'ok:1', 'déplacer un menu vers une catégorie qui a de la place est accepté');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$delete from public.restaurant_menus where name = 'Quinzième' and restaurant_id = '91000000-0000-0000-0000-0000000000a1'$q$),
  'ok:1', 'supprimer un menu libère une place');

-- ---------------------------------------------------------------------------------------------------------
-- Cohérence entre la catégorie et le restaurant
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('91000000-0000-0000-0000-0000000000a1', %L, 'Catégorie d''un autre')$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000b1', 'lunch'))),
  'err:23503', 'un menu de mon restaurant dans la catégorie d''un AUTRE restaurant est refusé (clé étrangère composite)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.restaurant_menus set category_id = %L where id = '92000000-0000-0000-0000-0000000000a1'$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000b1', 'lunch'))),
  'err:23503', 'déplacer un menu vers la catégorie d''un autre restaurant est refusé');
select throws_ok(
  format($q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('91000000-0000-0000-0000-0000000000a1', %L, 'Même pour le serveur')$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000b1', 'lunch')),
  '23503', null, 'même avec les droits du serveur, la catégorie d''un autre restaurant est refusée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$update public.restaurant_menus set restaurant_id = '91000000-0000-0000-0000-0000000000a2' where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:42501', 'un menu ne change jamais de restaurant (aucun droit sur la colonne)');

-- ---------------------------------------------------------------------------------------------------------
-- Un restaurateur A face aux menus et aux catégories d'un restaurateur B
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.restaurant_menus where restaurant_id = '91000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne lit pas les menus de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.menu_categories where restaurant_id = '91000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne lit pas les catégories de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_menus set name = 'Piraté' where id = '92000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne modifie pas un menu de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$delete from public.restaurant_menus where id = '92000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne supprime pas un menu de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('91000000-0000-0000-0000-0000000000b1', %L, 'Intrus')$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000b1', 'lunch'))),
  'err:42501', 'A n''ajoute pas de menu au restaurant de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.menu_categories set is_active = false where id = %L$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000b1', 'dinner'))),
  'ok:0', 'A ne modifie pas les horaires ni l''état d''une catégorie de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000b1', 'authenticated', $q$select 1 from public.restaurant_menus where restaurant_id = '91000000-0000-0000-0000-0000000000a1'$q$),
  'ok:0', 'B ne lit pas les menus de A');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000b1', 'authenticated', $q$update public.restaurant_menus set thumbnail_path = null, photo_path = null where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:42501', 'B n''efface pas la photo d''un menu de A');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.restaurant_menus where restaurant_id = '91000000-0000-0000-0000-0000000000a1'$q$),
  'ok:16', 'A lit tous ses propres menus');

-- Restaurant suspendu : lisible mais plus modifiable par son propriétaire.
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.restaurant_menus where restaurant_id = '91000000-0000-0000-0000-0000000000a2'$q$),
  'ok:1', 'les menus d''un restaurant suspendu restent lisibles par son propriétaire');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$insert into public.restaurant_menus (restaurant_id, category_id, name) values ('91000000-0000-0000-0000-0000000000a2', %L, 'Ajout')$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a2', 'lunch'))),
  'err:42501', 'mais on n''y ajoute plus de menu');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_menus set name = 'Modif' where id = '92000000-0000-0000-0000-0000000000a2'$q$),
  'ok:0', 'ni ne modifie ses menus');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$delete from public.restaurant_menus where id = '92000000-0000-0000-0000-0000000000a2'$q$),
  'ok:0', 'ni ne les supprime');

-- Les visiteurs ne lisent jamais les tables : un restaurant qui n'est pas éligible n'a aucun menu public.
select is(
  pg_temp.run_as(null, 'anon', $q$select 1 from public.restaurant_menus$q$),
  'err:42501', 'un visiteur ne lit pas la table des menus');
select is(
  pg_temp.run_as(null, 'anon', $q$select 1 from public.public_restaurant_menus where restaurant_id = '91000000-0000-0000-0000-0000000000a1'$q$),
  'ok:0', 'un visiteur ne voit aucun menu d''un restaurant non éligible (brouillon, sans abonnement actif)');
select is(
  pg_temp.run_as(null, 'anon', $q$select 1 from public.public_menu_categories where restaurant_id = '91000000-0000-0000-0000-0000000000a1'$q$),
  'ok:0', 'ni aucune catégorie');

-- ---------------------------------------------------------------------------------------------------------
-- Catégories : horaires et activation
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.menu_categories set start_time = '11:00', end_time = '15:00', is_active = true where id = %L$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'lunch'))),
  'ok:1', 'le propriétaire règle les horaires et active sa catégorie');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.menu_categories set start_time = '22:00', end_time = '02:00', is_active = true where id = %L$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'dinner'))),
  'ok:1', 'une fin antérieure au début (service jusqu''au lendemain) est acceptée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.menu_categories set is_active = true where id = %L$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'breakfast'))),
  'err:23514', 'une catégorie ne s''active pas sans horaires');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.menu_categories set start_time = '11:00', end_time = '11:00' where id = %L$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'breakfast'))),
  'err:23514', 'un début égal à la fin est refusé');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.menu_categories set start_time = '07:00' where id = %L$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'breakfast'))),
  'err:23514', 'le début sans la fin est refusé (les deux horaires vont ensemble)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$update public.menu_categories set kind = 'dinner' where id = %L$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'breakfast'))),
  'err:42501', 'le type d''une catégorie ne se modifie pas');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$delete from public.menu_categories where id = %L$q$, pg_temp.cat_id('91000000-0000-0000-0000-0000000000a1', 'breakfast'))),
  'err:42501', 'une catégorie ne se supprime pas (créée par la base avec le restaurant)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    format($q$insert into public.menu_categories (restaurant_id, kind) values ('91000000-0000-0000-0000-0000000000a1', 'lunch')$q$)),
  'err:42501', 'ni ne se crée par un client');
select is(
  (select count(*)::int from public.menu_categories where restaurant_id = '91000000-0000-0000-0000-0000000000a1'), 4,
  'chaque restaurant a exactement quatre catégories');

-- ---------------------------------------------------------------------------------------------------------
-- Texte des menus et position
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_menus set description = repeat('x', 1001) where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'une description de plus de 1 000 caractères est refusée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_menus set description = E'Riz\n- poisson\n*gras*' where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'ok:1', 'une description en texte simple (retours à la ligne, tiret, astérisques) est acceptée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_menus set description = '<script>alert(1)</script>' where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'du HTML dans la description est refusé par la base (jamais stocké)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_menus set name = '<b>x</b>' where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'du HTML dans le nom est refusé');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_menus set position = 1001 where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'une position hors bornes est refusée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_menus set is_active = false, position = 3 where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'ok:1', 'désactiver un menu et changer sa position est accepté (sans le supprimer)');

-- ---------------------------------------------------------------------------------------------------------
-- Miniature de la photo d'un menu
-- (F7 : le propriétaire ne pose plus lui-même un chemin de photo ; la clé de service le fait. Les règles de la table sont
-- vérifiées ici avec elle, et le refus au propriétaire l'est dans le test 43.)
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$update public.restaurant_menus set photo_path = '91000000-0000-0000-0000-0000000000a1/93000000-0000-4000-8000-000000000003.webp', thumbnail_path = '91000000-0000-0000-0000-0000000000a1/93000000-0000-4000-8000-000000000004.webp' where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'ok:1', 'le propriétaire remplace la photo et sa miniature ensemble');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$update public.restaurant_menus set photo_path = null, thumbnail_path = null where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'ok:1', 'il retire la photo et sa miniature ensemble');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$update public.restaurant_menus set photo_path = null where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'une miniature sans sa photo est refusée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$update public.restaurant_menus set thumbnail_path = photo_path where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'la miniature ne peut pas être le même fichier que la photo');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$update public.restaurant_menus set thumbnail_path = '91000000-0000-0000-0000-0000000000b1/93000000-0000-4000-8000-000000000009.webp' where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'une miniature dans le dossier d''un autre restaurant est refusée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$update public.restaurant_menus set thumbnail_path = '91000000-0000-0000-0000-0000000000a1/../x.webp' where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'un parcours de répertoire est refusé');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$update public.restaurant_menus set thumbnail_path = '91000000-0000-0000-0000-0000000000a1/93000000-0000-4000-8000-000000000009.exe' where id = '92000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'une extension exécutable est refusée');
select throws_ok(
  $q$insert into public.restaurant_menus (restaurant_id, category_id, name, photo_path, thumbnail_path)
     select '91000000-0000-0000-0000-0000000000a1', category_id, 'Doublon', '91000000-0000-0000-0000-0000000000a1/93000000-0000-4000-8000-000000000011.webp', thumbnail_path
     from public.restaurant_menus where id = '92000000-0000-0000-0000-0000000000a1'$q$,
  '23505', null, 'deux menus ne partagent pas la même miniature');

select * from finish();
rollback;
