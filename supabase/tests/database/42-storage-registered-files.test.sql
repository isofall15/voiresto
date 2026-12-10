-- Campagne d'attaque, constat F3 : un fichier déposé directement dans l'espace de fichiers, sans passer par
-- l'application, ne doit pas être lisible par les visiteurs ni par un autre compte, et un restaurant ne peut pas en
-- accumuler sans limite (60 fichiers dans « restaurant-photos », 240 dans « menu-photos »).
begin;
select plan(14);

-- Départ « sans géographie », comme les matrices d'accès (le retrait est annulé en fin de transaction).
set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');

-- Identités : A (propriétaire), B (autre restaurateur), C (administration qui lit photos et menus).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a042', 'fichiers-a@exemple.test'),
  ('00000000-0000-0000-0000-00000000b042', 'fichiers-b@exemple.test'),
  ('00000000-0000-0000-0000-00000000c042', 'fichiers-c@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai fichiers', email from auth.users where email like 'fichiers-%';
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-00000000a042', 'restaurateur'),
  ('00000000-0000-0000-0000-00000000b042', 'restaurateur'),
  ('00000000-0000-0000-0000-00000000c042', 'admin');
insert into public.user_permissions (user_id, permission_code) values
  ('00000000-0000-0000-0000-00000000c042', 'restaurants:read_all'),
  ('00000000-0000-0000-0000-00000000c042', 'menus:read_all');

-- A possède un restaurant publié (…01) et un brouillon (…02).
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, '00000000-0000-0000-0000-00000000a042', v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries as c,
  (values
    ('42000000-0000-4000-8000-000000000001', 'fichiers-publie', 'Fichiers publié'),
    ('42000000-0000-4000-8000-000000000002', 'fichiers-brouillon', 'Fichiers brouillon')
  ) as v (id, slug, name)
where c.iso2 = 'SN';
update public.restaurants set status = 'active' where id = '42000000-0000-4000-8000-000000000001';
update public.subscriptions
  set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '5 days',
      expires_at = now() + interval '30 days'
  where restaurant_id = '42000000-0000-4000-8000-000000000001';

-- Fichiers : 001 et 002 enregistrés (photo et miniature), 003 jamais enregistré. Le 005 est enregistré comme photo du
-- restaurant mais déposé dans l'espace des menus.
create temp table fx (k text primary key, v text);
insert into fx values
  ('r1', '42000000-0000-4000-8000-000000000001'),
  ('r2', '42000000-0000-4000-8000-000000000002'),
  ('f', '60000000-0000-4000-8000-000000000');
insert into public.restaurant_photos (restaurant_id, storage_path, thumbnail_path, position, is_primary, alt_text, content_type, width, height, byte_size)
values
  ('42000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000001.webp',
   '42000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000002.webp', 0, true, 'Salle', 'image/webp', 800, 600, 100000),
  ('42000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000005.webp',
   null, 1, false, 'Salle', 'image/webp', 800, 600, 100000);
insert into public.restaurant_menus (restaurant_id, category_id, name, is_active, photo_path, thumbnail_path)
  select c.restaurant_id, c.id, 'Plat', true,
         c.restaurant_id || '/60000000-0000-4000-8000-000000000001.webp',
         c.restaurant_id || '/60000000-0000-4000-8000-000000000002.webp'
  from public.menu_categories as c
  where c.restaurant_id = '42000000-0000-4000-8000-000000000001' and c.kind = 'lunch';
-- Préparation : ces fichiers sont posés APRÈS l'enregistrement de leur photo (une gâchette refuse un nom déjà enregistré).
set local session_replication_role = replica;
insert into storage.objects (bucket_id, name)
  select b.bucket, '42000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000' || n.n || '.webp'
  from (values ('restaurant-photos'), ('menu-photos')) as b (bucket), (values ('001'), ('002'), ('003')) as n (n);
set local session_replication_role = origin;
set local session_replication_role = replica;
insert into storage.objects (bucket_id, name)
  values ('menu-photos', '42000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000005.webp');
set local session_replication_role = origin;

-- Ce que lit une identité dans un espace, pour le restaurant publié : la fin des noms, dans l'ordre.
create function pg_temp.seen(p_role text, p_uid text, p_bucket text)
returns text
language plpgsql
as $fn$
declare
  v_out text;
begin
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  execute format('set local role %I', p_role);
  execute format(
    'select coalesce(string_agg(right(name, 8), '','' order by name), '''') from storage.objects where bucket_id = %L and name like %L',
    p_bucket, '42000000-0000-4000-8000-000000000001/%') into v_out;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

-- Tentative d'écriture sous une identité : « ok:n » ou « err:SQLSTATE » ; les effets sont toujours annulés.
create function pg_temp.attempt(p_role text, p_uid text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_sql text := p_sql;
  v_fx record;
  v_rows bigint;
  v_out text;
begin
  for v_fx in select k, v from fx loop
    v_sql := replace(v_sql, '{' || v_fx.k || '}', v_fx.v);
  end loop;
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

-- 1. Lecture : seuls les fichiers enregistrés sont publics.
select is(pg_temp.seen('anon', null, 'restaurant-photos'), '001.webp,002.webp',
  'visiteur : photos enregistrées seulement');
select is(pg_temp.seen('anon', null, 'menu-photos'), '001.webp,002.webp',
  'visiteur : photos de menu enregistrées seulement, dans leur propre espace');
select is(pg_temp.seen('authenticated', '00000000-0000-0000-0000-00000000b042', 'restaurant-photos'), '001.webp,002.webp',
  'autre compte : photos enregistrées seulement');
select is(pg_temp.seen('authenticated', '00000000-0000-0000-0000-00000000a042', 'restaurant-photos'), '001.webp,002.webp,003.webp',
  'propriétaire : tous ses fichiers, pour pouvoir les enregistrer');
select is(pg_temp.seen('authenticated', '00000000-0000-0000-0000-00000000c042', 'restaurant-photos'), '001.webp,002.webp,003.webp',
  'administration des restaurants : tous les fichiers');
select is(pg_temp.seen('authenticated', '00000000-0000-0000-0000-00000000c042', 'menu-photos'), '001.webp,002.webp,003.webp,005.webp',
  'administration des menus : tous les fichiers');

-- 2. Plafond du brouillon : 60 fichiers dans « restaurant-photos ».
insert into storage.objects (bucket_id, name)
  select 'restaurant-photos', '42000000-0000-4000-8000-000000000002/60000000-0000-4000-8000-' || lpad(i::text, 12, '0') || '.webp'
  from generate_series(1, 60) as i;
select is(
  (select count(*)::int from storage.objects where bucket_id = 'restaurant-photos' and name like '42000000-0000-4000-8000-000000000002/%'),
  60, 'soixante fichiers sont acceptés');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-00000000a042',
  $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '{r2}/{f}061.webp')$q$),
  'err:23514', 'le propriétaire ne peut pas en déposer un soixante et unième');
select is(pg_temp.attempt('postgres', null,
  $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '{r2}/{f}061.webp')$q$),
  'err:23514', 'même par une adresse d’envoi obtenue avant : le plafond ne dépend pas des droits');
select is(pg_temp.attempt('postgres', null,
  $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '{r2}/{f}001.webp') on conflict do nothing$q$),
  'ok:0', 'réécrire un fichier présent n’en ajoute pas : pas de refus');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-00000000a042',
  $q$insert into storage.objects (bucket_id, name) values ('menu-photos', '{r2}/{f}061.webp')$q$),
  'ok:1', 'le plafond se compte espace par espace');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-00000000a042',
  $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '{r1}/{f}061.webp')$q$),
  'ok:1', 'et restaurant par restaurant');

-- 3. Plafond des menus : 240 fichiers.
insert into storage.objects (bucket_id, name)
  select 'menu-photos', '42000000-0000-4000-8000-000000000002/60000000-0000-4000-8000-' || lpad(i::text, 12, '0') || '.webp'
  from generate_series(1, 240) as i;
select is(
  (select count(*)::int from storage.objects where bucket_id = 'menu-photos' and name like '42000000-0000-4000-8000-000000000002/%'),
  240, 'deux cent quarante fichiers de menu sont acceptés');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-00000000a042',
  $q$insert into storage.objects (bucket_id, name) values ('menu-photos', '{r2}/{f}241.webp')$q$),
  'err:23514', 'pas un deux cent quarante et unième');

select * from finish();
rollback;
