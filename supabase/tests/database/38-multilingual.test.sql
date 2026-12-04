-- Multilinguisme (prompt 23, migration 20261204150000) :
--   - la langue principale des textes d'un restaurant : liste fermée, français par défaut, modifiable par son propriétaire seul ;
--   - les traductions facultatives : refusées par défaut (aucune écriture pour un client, rien pour le visiteur) ;
--   - la vue publique donne la langue principale d'un restaurant éligible ;
--   - l'inscription enregistre la langue des écrans, sans jamais refuser un compte pour une langue inconnue.
-- Ce test suppose une base de départ SANS restaurant (état d'après « supabase db reset »).
begin;

select plan(24);

set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@exemple.test'), ('00000000-0000-0000-0000-0000000000b1', 'b@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai ' || left(email, 1), email from auth.users
  where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000b1', 'restaurateur');

insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, v.owner::uuid, v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries as c,
  (values
    ('90000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'langue-a', 'Langue A'),
    ('90000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'langue-b', 'Langue B')
  ) as v (id, owner, slug, name)
where c.iso2 = 'SN';

insert into public.restaurant_menus (id, restaurant_id, category_id, name, position)
select '95000000-0000-0000-0000-0000000000a1', c.restaurant_id, c.id, 'Plat', 0
from public.menu_categories as c
where c.restaurant_id = '90000000-0000-0000-0000-0000000000a1' and c.kind = 'lunch';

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
-- Langue principale
-- ---------------------------------------------------------------------------------------------------------
select col_not_null('public', 'restaurants', 'primary_locale', 'la langue principale est obligatoire');
select is(
  (select primary_locale from public.restaurants where id = '90000000-0000-0000-0000-0000000000a1'),
  'fr', 'elle vaut « fr » par défaut');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$update public.restaurants set primary_locale = 'ar' where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'ok:1', 'le propriétaire choisit la langue de ses textes');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$update public.restaurants set primary_locale = 'ar' where id = '90000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'il ne change pas celle du restaurant d''un autre');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$update public.restaurants set primary_locale = 'de' where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'err:23514', 'une langue hors de la liste est refusée par la base');

-- ---------------------------------------------------------------------------------------------------------
-- Traductions facultatives : refusées par défaut
-- ---------------------------------------------------------------------------------------------------------
select ok(
  (select bool_and(c.relrowsecurity and c.relforcerowsecurity) from pg_class c
   where c.oid in ('public.restaurant_translations'::regclass, 'public.menu_translations'::regclass)),
  'les deux tables de traductions ont la RLS activée et forcée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurant_translations (restaurant_id, locale, description) values ('90000000-0000-0000-0000-0000000000a1', 'en', 'Hello')$q$),
  'err:42501', 'même le propriétaire n''écrit pas encore de traduction');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.menu_translations (menu_id, locale, name) values ('95000000-0000-0000-0000-0000000000a1', 'en', 'Dish')$q$),
  'err:42501', 'ni de traduction d''un plat');

insert into public.restaurant_translations (restaurant_id, locale, description) values ('90000000-0000-0000-0000-0000000000a1', 'en', 'Hello');
insert into public.menu_translations (menu_id, locale, name) values ('95000000-0000-0000-0000-0000000000a1', 'en', 'Dish');

select is(
  pg_temp.run_as(null, 'anon', $q$select 1 from public.restaurant_translations$q$),
  'err:42501', 'le visiteur ne lit pas les traductions d''une fiche');
select is(
  pg_temp.run_as(null, 'anon', $q$select 1 from public.menu_translations$q$),
  'err:42501', 'ni celles des plats');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.restaurant_translations$q$),
  'ok:1', 'le propriétaire lit les siennes');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.menu_translations$q$),
  'ok:1', 'y compris celles de ses plats');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000b1', 'authenticated', $q$select 1 from public.restaurant_translations$q$),
  'ok:0', 'un autre restaurateur ne les voit pas');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000b1', 'authenticated', $q$select 1 from public.menu_translations$q$),
  'ok:0', 'ni celles des plats d''un autre');
select throws_ok(
  $q$insert into public.restaurant_translations (restaurant_id, locale, description) values ('90000000-0000-0000-0000-0000000000a1', 'es', '<b>x</b>')$q$,
  '23514', null, 'une traduction ne contient jamais de balise');
select throws_ok(
  $q$insert into public.menu_translations (menu_id, locale, name) values ('95000000-0000-0000-0000-0000000000a1', 'xx', 'Plat')$q$,
  '23514', null, 'la langue d''une traduction est dans la liste');

-- ---------------------------------------------------------------------------------------------------------
-- Vue publique : la langue principale d'un restaurant éligible
-- ---------------------------------------------------------------------------------------------------------
update public.subscriptions
  set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '1 day', expires_at = now() + interval '20 days'
  where restaurant_id = '90000000-0000-0000-0000-0000000000a1';
update public.restaurants set primary_locale = 'ar' where id = '90000000-0000-0000-0000-0000000000a1';
update public.restaurants set status = 'active' where id = '90000000-0000-0000-0000-0000000000a1';

select is(
  (select primary_locale from public.public_restaurants where slug = 'langue-a'),
  'ar', 'la vue publique donne la langue des textes');
select is(
  pg_temp.run_as(null, 'anon', $q$select primary_locale from public.public_restaurants where slug = 'langue-a'$q$),
  'ok:1', 'le visiteur la lit');

-- ---------------------------------------------------------------------------------------------------------
-- Inscription : langue des écrans
-- ---------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'ar@exemple.test', '{"full_name": "Compte Arabe", "locale": "ar"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'pt@exemple.test', '{"full_name": "Compte Portugais", "locale": "pt"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'sans@exemple.test', '{"full_name": "Compte Sans Langue"}'),
  ('00000000-0000-0000-0000-0000000000f4', 'xx@exemple.test', '{"full_name": "Langue Inconnue", "locale": "de"}'),
  ('00000000-0000-0000-0000-0000000000f5', 'nb@exemple.test', '{"full_name": "Langue Nombre", "locale": 3}');

select is((select preferred_locale from public.profiles where id = '00000000-0000-0000-0000-0000000000f1'), 'ar', 'inscription en arabe : langue enregistrée');
select is((select preferred_locale from public.profiles where id = '00000000-0000-0000-0000-0000000000f2'), 'pt', 'inscription en portugais : langue enregistrée');
select is((select preferred_locale from public.profiles where id = '00000000-0000-0000-0000-0000000000f3'), 'fr', 'sans langue : français');
select is((select preferred_locale from public.profiles where id = '00000000-0000-0000-0000-0000000000f4'), 'fr', 'langue inconnue : français, sans refuser le compte');
select is((select preferred_locale from public.profiles where id = '00000000-0000-0000-0000-0000000000f5'), 'fr', 'valeur d''un autre type : français');
select is(
  (select count(*)::int from public.user_roles where user_id::text like '00000000-0000-0000-0000-0000000000f_' and role = 'restaurateur'),
  5, 'chaque compte reçoit son rôle « restaurateur », quelle que soit la langue');

select * from finish();

rollback;
