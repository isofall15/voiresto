-- Campagne d'attaque, deuxième vague, constat F7 : un propriétaire ne peut plus écrire lui-même la ligne d'une photo
-- de restaurant, ni le chemin de la photo d'un menu. Seul le serveur de l'application, qui relit le fichier, les
-- enregistre, par deux fonctions réservées à la clé de service. La base vérifie le propriétaire, l'état du restaurant,
-- l'existence du fichier, son identité (un fichier remplacé après la lecture est refusé) et son poids. Un nom de
-- fichier enregistré ne peut plus être redéposé : le contenu lu par le serveur est celui qui est publié.
begin;
select plan(45);

-- Départ « sans géographie », comme les matrices d'accès (le retrait est annulé en fin de transaction).
set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');

-- Identités : A (propriétaire de R1 et de R3), B (propriétaire de R4).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a043', 'photos-a@exemple.test'),
  ('00000000-0000-0000-0000-00000000b043', 'photos-b@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai photos', email from auth.users where email like 'photos-%';
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-00000000a043', 'restaurateur'),
  ('00000000-0000-0000-0000-00000000b043', 'restaurateur');

-- R1 (A, brouillon, sans photo), R3 (A, suspendu), R4 (B, avec une photo et un menu).
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, v.owner::uuid, v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries as c,
  (values
    ('43000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-00000000a043', 'photos-un', 'Photos un'),
    ('43000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-00000000a043', 'photos-trois', 'Photos trois'),
    ('43000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-00000000b043', 'photos-quatre', 'Photos quatre')
  ) as v (id, owner, slug, name)
where c.iso2 = 'SN';
update public.restaurants set status = 'active' where id = '43000000-0000-4000-8000-000000000003';
update public.restaurants set status = 'suspended' where id = '43000000-0000-4000-8000-000000000003';

create temp table fx (k text primary key, v text);
insert into fx values
  ('a', '00000000-0000-0000-0000-00000000a043'),
  ('b', '00000000-0000-0000-0000-00000000b043'),
  ('r1', '43000000-0000-4000-8000-000000000001'),
  ('r3', '43000000-0000-4000-8000-000000000003'),
  ('r4', '43000000-0000-4000-8000-000000000004'),
  ('f', '60000000-0000-4000-8000-000000000'),
  ('o4', '74000000-0000-4000-8000-000000000'),
  ('q4', '84000000-0000-4000-8000-000000000'),
  ('m1', '72000000-0000-4000-8000-0000000000a1'),
  ('m4', '72000000-0000-4000-8000-0000000000a4'),
  ('p4', '50000000-0000-4000-8000-000000000004');

-- Fichiers du stockage, 1 000 octets chacun. Identifiant : « 7x… » dans « restaurant-photos » et « 8x… » dans
-- « menu-photos », où x est le dernier chiffre du restaurant ; les trois derniers chiffres sont ceux du nom.
insert into storage.objects (id, bucket_id, name, metadata)
  select (v.prefix || '000000-0000-4000-8000-000000000' || lpad(n::text, 3, '0'))::uuid, v.bucket,
         v.rid || '/60000000-0000-4000-8000-000000000' || lpad(n::text, 3, '0') || '.webp', '{"size": 1000}'::jsonb
  from generate_series(1, 40) as n,
    (values
      ('71', 'restaurant-photos', '43000000-0000-4000-8000-000000000001'),
      ('73', 'restaurant-photos', '43000000-0000-4000-8000-000000000003'),
      ('74', 'restaurant-photos', '43000000-0000-4000-8000-000000000004'),
      ('81', 'menu-photos', '43000000-0000-4000-8000-000000000001'),
      ('84', 'menu-photos', '43000000-0000-4000-8000-000000000004')
    ) as v (prefix, bucket, rid);

-- Photo existante de R4 ; un menu dans R1 et un dans R4.
insert into public.restaurant_photos (id, restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size)
values ('50000000-0000-4000-8000-000000000004', '43000000-0000-4000-8000-000000000004',
        '43000000-0000-4000-8000-000000000004/60000000-0000-4000-8000-000000000001.webp', 0, true, 'Salle', 'image/webp', 800, 600, 1000);
insert into public.restaurant_menus (id, restaurant_id, category_id, name, is_active)
  select v.id::uuid, c.restaurant_id, c.id, 'Plat', true
  from (values
    ('72000000-0000-4000-8000-0000000000a1', '43000000-0000-4000-8000-000000000001'),
    ('72000000-0000-4000-8000-0000000000a4', '43000000-0000-4000-8000-000000000004')
  ) as v (id, rid)
  join public.menu_categories as c on c.restaurant_id = v.rid::uuid and c.kind = 'lunch';

-- Tentative d'écriture sous une identité : « ok:n » ou « err:SQLSTATE » ; les effets sont toujours annulés.
create function pg_temp.attempt(p_role text, p_uid text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_sql text := p_sql;
  v_uid text := coalesce((select v from fx where '{' || k || '}' = p_uid), p_uid);
  v_fx record;
  v_rows bigint;
  v_out text;
begin
  for v_fx in select k, v from fx loop
    v_sql := replace(v_sql, '{' || v_fx.k || '}', v_fx.v);
  end loop;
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

-- Enregistre une photo de restaurant (fichier n°p_n, miniature n°p_t) ; les effets RESTENT en cas de succès. Renvoie
-- « ok:identifiant » ou « err:SQLSTATE ». p_oid : numéro de l'identifiant du fichier principal si différent de son nom.
create function pg_temp.reg_try(p_actor text, p_rid text, p_n int, p_t int, p_size int default 1000, p_oid int default null)
returns text
language plpgsql
as $fn$
declare
  v_actor uuid := (select v from fx where k = p_actor)::uuid;
  v_rid text := (select v from fx where k = p_rid);
  v_id uuid;
  v_prefix text := '7' || right(v_rid, 1) || '000000-0000-4000-8000-000000000';
begin
  begin
    v_id := public.register_restaurant_photo(
      v_actor, v_rid::uuid,
      v_rid || '/60000000-0000-4000-8000-000000000' || lpad(p_n::text, 3, '0') || '.webp',
      (v_prefix || lpad(coalesce(p_oid, p_n)::text, 3, '0'))::uuid,
      v_rid || '/60000000-0000-4000-8000-000000000' || lpad(p_t::text, 3, '0') || '.webp',
      (v_prefix || lpad(p_t::text, 3, '0'))::uuid,
      'Salle', 'image/webp', 800, 600, p_size);
    return 'ok:' || v_id;
  exception when others then
    return 'err:' || sqlstate;
  end;
end;
$fn$;

-- Pose la photo d'un menu (fichier n°p_n, miniature n°p_t) ; les effets RESTENT en cas de succès.
create function pg_temp.menu_try(p_actor text, p_rid text, p_menu text, p_n int, p_t int)
returns text
language plpgsql
as $fn$
declare
  v_actor uuid := (select v from fx where k = p_actor)::uuid;
  v_rid text := (select v from fx where k = p_rid);
  v_menu uuid := (select v from fx where k = p_menu)::uuid;
  v_prefix text := '8' || right(v_rid, 1) || '000000-0000-4000-8000-000000000';
begin
  begin
    perform public.set_menu_photo(
      v_actor, v_rid::uuid, v_menu,
      v_rid || '/60000000-0000-4000-8000-000000000' || lpad(p_n::text, 3, '0') || '.webp',
      (v_prefix || lpad(p_n::text, 3, '0'))::uuid,
      v_rid || '/60000000-0000-4000-8000-000000000' || lpad(p_t::text, 3, '0') || '.webp',
      (v_prefix || lpad(p_t::text, 3, '0'))::uuid);
    return 'ok';
  exception when others then
    return 'err:' || sqlstate;
  end;
end;
$fn$;

-- 1. Le propriétaire n'écrit plus lui-même une photo ni le chemin d'une photo de menu.
select is(pg_temp.attempt('authenticated', '{a}',
  $q$insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('{r1}', '{r1}/{f}001.webp', 'Salle', 'image/webp', 10, 10, 100)$q$),
  'err:42501', 'photo : le propriétaire ne l’écrit pas lui-même');
select is(pg_temp.attempt('authenticated', '{a}',
  $q$insert into public.restaurant_photos (restaurant_id, storage_path, thumbnail_path, alt_text, content_type, width, height, byte_size)
     values ('{r1}', '{r1}/{f}001.webp', '{r1}/{f}002.webp', 'Salle', 'image/webp', 10, 10, 100)$q$),
  'err:42501', 'photo : même avec une miniature');
select is(pg_temp.attempt('authenticated', '{a}',
  $q$update public.restaurant_menus set photo_path = '{r1}/{f}001.webp', thumbnail_path = '{r1}/{f}002.webp' where id = '{m1}'$q$),
  'err:42501', 'menu : le propriétaire ne pose pas lui-même une photo');
select is(pg_temp.attempt('authenticated', '{a}',
  $q$update public.restaurant_menus set photo_path = null, thumbnail_path = null where id = '{m1}'$q$),
  'err:42501', 'menu : il ne la retire pas non plus (le serveur le fait)');
select is(pg_temp.attempt('authenticated', '{a}',
  $q$insert into public.restaurant_menus (restaurant_id, category_id, name, photo_path)
     select '{r1}', id, 'Plat', '{r1}/{f}001.webp' from public.menu_categories where restaurant_id = '{r1}' and kind = 'lunch'$q$),
  'err:42501', 'menu : pas de photo à la création non plus');

-- 2. Ce que le propriétaire garde.
select is(pg_temp.attempt('authenticated', '{b}', $q$update public.restaurant_photos set alt_text = 'Nouvelle salle' where id = '{p4}'$q$),
  'ok:1', 'photo : il règle encore l’ordre, la photo principale et le texte alternatif');
select is(pg_temp.attempt('authenticated', '{b}', $q$delete from public.restaurant_photos where id = '{p4}'$q$),
  'ok:1', 'photo : il la supprime encore');
select is(pg_temp.attempt('authenticated', '{a}',
  $q$insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '{r1}', id, 'Autre plat' from public.menu_categories where restaurant_id = '{r1}' and kind = 'lunch'$q$),
  'ok:1', 'menu : il crée encore un plat sans photo');
select is(pg_temp.attempt('authenticated', '{a}', $q$update public.restaurant_menus set name = 'Plat du jour' where id = '{m1}'$q$),
  'ok:1', 'menu : il modifie encore le nom');

-- 3. Les deux fonctions sont réservées à la clé de service.
select is(has_function_privilege('authenticated', 'public.register_restaurant_photo(uuid, uuid, text, uuid, text, uuid, text, text, integer, integer, integer)', 'execute'),
  false, 'register_restaurant_photo : pas pour un compte connecté');
select is(has_function_privilege('anon', 'public.register_restaurant_photo(uuid, uuid, text, uuid, text, uuid, text, text, integer, integer, integer)', 'execute'),
  false, 'register_restaurant_photo : pas pour un visiteur');
select is(has_function_privilege('service_role', 'public.register_restaurant_photo(uuid, uuid, text, uuid, text, uuid, text, text, integer, integer, integer)', 'execute'),
  true, 'register_restaurant_photo : la clé de service l’exécute');
select is(has_function_privilege('authenticated', 'public.set_menu_photo(uuid, uuid, uuid, text, uuid, text, uuid)', 'execute'),
  false, 'set_menu_photo : pas pour un compte connecté');
select is(has_function_privilege('anon', 'public.set_menu_photo(uuid, uuid, uuid, text, uuid, text, uuid)', 'execute'),
  false, 'set_menu_photo : pas pour un visiteur');
select is(has_function_privilege('service_role', 'public.set_menu_photo(uuid, uuid, uuid, text, uuid, text, uuid)', 'execute'),
  true, 'set_menu_photo : la clé de service l’exécute');

-- 4. Photos de restaurant : ce que la fonction accepte.
select is(pg_temp.attempt('service_role', null,
  $q$select public.register_restaurant_photo('{a}', '{r1}', '{r1}/{f}001.webp', '71000000-0000-4000-8000-000000000001',
     '{r1}/{f}002.webp', '71000000-0000-4000-8000-000000000002', 'Salle', 'image/webp', 800, 600, 1000)$q$),
  'ok:1', 'la clé de service enregistre la photo d’un propriétaire');
select alike(pg_temp.reg_try('a', 'r1', 1, 2), 'ok:%', 'la première photo est enregistrée');
select is(
  (select position::text || ',' || is_primary::text from public.restaurant_photos
   where restaurant_id = '43000000-0000-4000-8000-000000000001' and storage_path like '%001.webp'),
  '0,true', 'la première photo est la photo principale, en position 0');
select is(
  (select content_type || ',' || width || ',' || height || ',' || byte_size from public.restaurant_photos
   where restaurant_id = '43000000-0000-4000-8000-000000000001' and storage_path like '%001.webp'),
  'image/webp,800,600,1000', 'type, dimensions et poids sont ceux transmis par le serveur');
select alike(pg_temp.reg_try('a', 'r1', 3, 4), 'ok:%', 'la deuxième photo est enregistrée');
select is(
  (select position::text || ',' || is_primary::text from public.restaurant_photos
   where restaurant_id = '43000000-0000-4000-8000-000000000001' and storage_path like '%003.webp'),
  '1,false', 'la deuxième prend la position suivante et n’est pas principale');

-- 5. Photos de restaurant : ce que la fonction refuse.
select is(pg_temp.reg_try('b', 'r1', 5, 6), 'err:42501', 'un autre restaurateur ne peut pas enregistrer chez A');
select is(pg_temp.reg_try('a', 'r3', 5, 6), 'err:42501', 'un restaurant suspendu ne reçoit plus de photo');
select is(pg_temp.reg_try('a', 'r1', 900, 6), 'err:P0002', 'un fichier absent est refusé');
select is(pg_temp.reg_try('a', 'r1', 5, 901), 'err:P0002', 'une miniature absente est refusée');
select is(pg_temp.reg_try('a', 'r1', 5, 6, 1000, 8), 'err:P0002',
  'un fichier remplacé après sa lecture (autre identifiant) est refusé');
select is(pg_temp.reg_try('a', 'r1', 5, 6, 1234), 'err:P0002', 'un poids qui n’est pas celui du fichier est refusé');
select is(pg_temp.attempt('postgres', null,
  $q$select public.register_restaurant_photo('{a}', '{r1}', '{r4}/{f}010.webp', '{o4}010', '{r4}/{f}011.webp', '{o4}011',
     'Salle', 'image/webp', 800, 600, 1000)$q$),
  'err:23514', 'le fichier d’un autre restaurant est refusé, même s’il existe');
select is(pg_temp.attempt('postgres', null,
  $q$select public.register_restaurant_photo('{a}', '{r1}', '{r1}/{f}005.webp', '71000000-0000-4000-8000-000000000005',
     '{r1}/{f}005.webp', '71000000-0000-4000-8000-000000000005', 'Salle', 'image/webp', 800, 600, 1000)$q$),
  'err:23514', 'la miniature ne peut pas être le fichier de la photo');
do $$
begin
  for i in 0..5 loop
    perform pg_temp.reg_try('a', 'r1', 10 + 2 * i, 11 + 2 * i);
  end loop;
end;
$$;
select is((select count(*)::int from public.restaurant_photos where restaurant_id = '43000000-0000-4000-8000-000000000001'),
  8, 'huit photos au plus : les huit premières sont enregistrées');
select is(pg_temp.reg_try('a', 'r1', 30, 31), 'err:23514', 'la neuvième est refusée');

-- 6. Photos de menu.
select is(pg_temp.menu_try('a', 'r1', 'm1', 1, 2), 'ok', 'la photo d’un menu est posée');
select is(pg_temp.menu_try('a', 'r1', 'm1', 3, 4), 'ok', 'elle se remplace par une autre');
select is((select right(photo_path, 8) || ',' || right(thumbnail_path, 8) from public.restaurant_menus where id = '72000000-0000-4000-8000-0000000000a1'),
  '003.webp,004.webp', 'le menu porte la nouvelle photo et sa miniature');
select is(pg_temp.menu_try('b', 'r1', 'm1', 5, 6), 'err:42501', 'un autre restaurateur ne pose pas de photo chez A');
select is(pg_temp.menu_try('a', 'r1', 'm4', 5, 6), 'err:42501', 'le menu d’un autre restaurant est introuvable');
select is(pg_temp.menu_try('a', 'r1', 'm1', 900, 6), 'err:P0002', 'un fichier de menu absent est refusé');
select is(pg_temp.attempt('postgres', null,
  $q$select public.set_menu_photo('{a}', '{r1}', '{m1}', '{r1}/{f}005.webp', '81000000-0000-4000-8000-000000000005', null, null)$q$),
  'err:22023', 'une photo sans sa miniature est refusée');
select is(pg_temp.attempt('postgres', null,
  $q$select public.set_menu_photo('{a}', '{r1}', '{m1}', '{r4}/{f}010.webp', '{q4}010', '{r4}/{f}011.webp', '{q4}011')$q$),
  'err:23514', 'le fichier d’un autre restaurant est refusé pour un menu aussi');

-- 7. Un nom enregistré ne peut plus être redéposé (le contenu lu par le serveur reste celui qui est publié).
do $$ begin perform set_config('storage.allow_delete_query', 'true', true); end; $$;
delete from storage.objects where bucket_id = 'restaurant-photos'
  and name in ('43000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000001.webp',
               '43000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000002.webp');
delete from storage.objects where bucket_id = 'menu-photos'
  and name = '43000000-0000-4000-8000-000000000001/60000000-0000-4000-8000-000000000003.webp';
select is(pg_temp.attempt('authenticated', '{a}',
  $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '{r1}/{f}001.webp')$q$),
  'err:23505', 'photo : le propriétaire ne redépose pas un fichier enregistré après l’avoir supprimé');
select is(pg_temp.attempt('authenticated', '{a}',
  $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '{r1}/{f}002.webp')$q$),
  'err:23505', 'photo : ni sa miniature');
select is(pg_temp.attempt('authenticated', '{a}',
  $q$insert into storage.objects (bucket_id, name) values ('menu-photos', '{r1}/{f}003.webp')$q$),
  'err:23505', 'menu : ni la photo d’un menu');
select is(pg_temp.attempt('authenticated', '{a}',
  $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '{r1}/{f}901.webp')$q$),
  'ok:1', 'un nom neuf reste accepté : l’envoi normal ne change pas');
select is(pg_temp.attempt('postgres', null,
  $q$update storage.objects set name = '{r1}/{f}001.webp' where bucket_id = 'restaurant-photos' and name = '{r1}/{f}040.webp'$q$),
  'err:23505', 'renommer un fichier vers un nom enregistré est refusé aussi');
select is(pg_temp.attempt('postgres', null,
  $q$update storage.objects set name = name, metadata = metadata where bucket_id = 'restaurant-photos' and name = '{r1}/{f}040.webp'$q$),
  'ok:1', 'une mise à jour qui ne change pas le nom n’est pas gênée');

select * from finish();
rollback;
