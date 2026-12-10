-- Gestion des restaurants par leur propriétaire (prompt 14) : politiques d'accès.
--   - un restaurateur A ne lit, ne modifie, ne supprime et ne téléverse rien dans le restaurant d'un restaurateur B ;
--   - il ne fixe jamais le statut, la visibilité publique ni le propriétaire ; il ne supprime jamais un restaurant ;
--   - huit photos au plus par restaurant (limite de la base) ; miniature au format imposé, immuable ;
--   - brouillon de l'assistant : lisible et modifiable par son propriétaire seul.
begin;

select plan(56);

-- Départ « sans géographie » : le pays pilote charge ses niveaux obligatoires ; ce test crée ses restaurants en brouillon dans ce
-- pays et repart d'une base sans géographie (retrait local à la transaction).
set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');
set local session_replication_role = origin;

-- ---------------------------------------------------------------------------------------------------------
-- Identités : restaurateurs A et B, administrateur sans permission (C), restaurateur au compte suspendu (S).
-- ---------------------------------------------------------------------------------------------------------
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@exemple.test'), ('00000000-0000-0000-0000-0000000000b1', 'b@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'c@exemple.test'), ('00000000-0000-0000-0000-0000000000e1', 's@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email, is_active)
  select id, 'Essai ' || left(email, 1), email, id <> '00000000-0000-0000-0000-0000000000e1'
  from auth.users where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000b1', 'restaurateur'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin'), ('00000000-0000-0000-0000-0000000000e1', 'restaurateur');

-- Restaurants (brouillons) : RA1 (A, huit photos), RA2 (A, sept photos), RA3 (A, aucune photo), RB (B, une photo).
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, v.owner::uuid, v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries as c,
  (values
    ('90000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'gest-a-un', 'Gestion A1'),
    ('90000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'gest-a-deux', 'Gestion A2'),
    ('90000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1', 'gest-a-trois', 'Gestion A3'),
    ('90000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'gest-b-un', 'Gestion B1')
  ) as v (id, owner, slug, name)
where c.iso2 = 'SN';

-- Photos des fixtures : chemins au format imposé, noms uniques.
insert into public.restaurant_photos (restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size)
select r.id, r.id || '/' || gen_random_uuid() || '.webp', n, n = 0, 'Photo', 'image/webp', 800, 600, 100000
from (values ('90000000-0000-0000-0000-0000000000a1'::uuid, 8), ('90000000-0000-0000-0000-0000000000a2'::uuid, 7), ('90000000-0000-0000-0000-0000000000b1'::uuid, 1)) as r (id, total),
  generate_series(0, r.total - 1) as n;

-- Fichier de B dans le stockage (pour les essais de suppression).
insert into storage.objects (bucket_id, name) values
  ('restaurant-photos', '90000000-0000-0000-0000-0000000000b1/70000000-0000-4000-8000-000000000001.webp');

-- Brouillon de B (pour les essais d'isolement).
insert into public.restaurant_drafts (owner_id, step, data) values ('00000000-0000-0000-0000-0000000000b1', 2, '{"name": "Brouillon de B"}');

-- ---------------------------------------------------------------------------------------------------------
-- Exécution d'une requête sous l'identité d'un compte, annulée aussitôt : « ok:<lignes> » ou « err:<sqlstate> ».
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.run_as(p_uid uuid, p_role text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_rows bigint;
  v_out text;
begin
  -- Suppressions du stockage : la protection contre les suppressions SQL directes est levée pour l'essai (ce sont les politiques
  -- qu'on vérifie).
  perform set_config('storage.allow_delete_query', 'true', true);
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
-- Structure : miniature, limite et table des brouillons
-- ---------------------------------------------------------------------------------------------------------
select has_column('public', 'restaurant_photos', 'thumbnail_path', 'restaurant_photos : colonne de la miniature');
select has_table('public', 'restaurant_drafts', 'restaurant_drafts : table du brouillon de l''assistant');
select col_is_pk('public', 'restaurant_drafts', 'owner_id', 'restaurant_drafts : un brouillon par restaurateur (le propriétaire est la clé)');
select ok(
  (select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = 'public.restaurant_drafts'::regclass),
  'restaurant_drafts : RLS activée et forcée');
select has_trigger('public', 'restaurant_photos', 'restaurant_photos_enforce_limit', 'restaurant_photos : limite de huit photos par déclencheur');

-- ---------------------------------------------------------------------------------------------------------
-- Huit photos au plus par restaurant
-- (F7 : le propriétaire n'écrit plus lui-même une photo ; la clé de service les enregistre. Les règles de la table
-- — limite, chemins, miniature — sont vérifiées ici avec elle, et le refus au propriétaire l'est dans le test 43.)
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$insert into public.restaurant_photos (restaurant_id, storage_path, position, alt_text, content_type, width, height, byte_size)
       values ('90000000-0000-0000-0000-0000000000a1', '90000000-0000-0000-0000-0000000000a1/' || gen_random_uuid() || '.webp', 8, 'Photo', 'image/webp', 800, 600, 1000)$q$),
  'err:23514', 'une neuvième photo est refusée par la base (huit déjà présentes)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$insert into public.restaurant_photos (restaurant_id, storage_path, position, alt_text, content_type, width, height, byte_size)
       values ('90000000-0000-0000-0000-0000000000a2', '90000000-0000-0000-0000-0000000000a2/' || gen_random_uuid() || '.webp', 7, 'Photo', 'image/webp', 800, 600, 1000)$q$),
  'ok:1', 'la huitième photo (sept déjà présentes) est acceptée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$delete from public.restaurant_photos where id = (select id from public.restaurant_photos where restaurant_id = '90000000-0000-0000-0000-0000000000a1' limit 1)$q$),
  'ok:1', 'le propriétaire supprime une photo');
select is(
  (select count(*)::int from public.restaurant_photos where restaurant_id = '90000000-0000-0000-0000-0000000000a3'), 0,
  'un autre restaurant du même propriétaire n''est pas touché par la limite');

-- ---------------------------------------------------------------------------------------------------------
-- Miniature : format imposé, dossier du restaurant, immuable
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$insert into public.restaurant_photos (restaurant_id, storage_path, thumbnail_path, position, alt_text, content_type, width, height, byte_size)
       values ('90000000-0000-0000-0000-0000000000a3', '90000000-0000-0000-0000-0000000000a3/' || gen_random_uuid() || '.webp', '90000000-0000-0000-0000-0000000000a3/' || gen_random_uuid() || '.webp', 0, 'Photo', 'image/webp', 800, 600, 1000)$q$),
  'ok:1', 'le propriétaire enregistre une photo avec sa miniature');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$insert into public.restaurant_photos (restaurant_id, storage_path, thumbnail_path, position, alt_text, content_type, width, height, byte_size)
       values ('90000000-0000-0000-0000-0000000000a3', '90000000-0000-0000-0000-0000000000a3/' || gen_random_uuid() || '.webp', '90000000-0000-0000-0000-0000000000b1/' || gen_random_uuid() || '.webp', 0, 'Photo', 'image/webp', 800, 600, 1000)$q$),
  'err:23514', 'une miniature dans le dossier d''un autre restaurant est refusée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$insert into public.restaurant_photos (restaurant_id, storage_path, thumbnail_path, position, alt_text, content_type, width, height, byte_size)
       values ('90000000-0000-0000-0000-0000000000a3', '90000000-0000-0000-0000-0000000000a3/' || gen_random_uuid() || '.webp', '90000000-0000-0000-0000-0000000000a3/../x.webp', 0, 'Photo', 'image/webp', 800, 600, 1000)$q$),
  'err:23514', 'une miniature qui sort du format imposé (parcours de répertoire) est refusée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$insert into public.restaurant_photos (restaurant_id, storage_path, thumbnail_path, position, alt_text, content_type, width, height, byte_size)
       values ('90000000-0000-0000-0000-0000000000a3', '90000000-0000-0000-0000-0000000000a3/80000000-0000-4000-8000-000000000001.webp', '90000000-0000-0000-0000-0000000000a3/80000000-0000-4000-8000-000000000001.webp', 0, 'Photo', 'image/webp', 800, 600, 1000)$q$),
  'err:23514', 'la miniature ne peut pas être le même fichier que la photo');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'service_role',
    $q$insert into public.restaurant_photos (restaurant_id, storage_path, thumbnail_path, position, alt_text, content_type, width, height, byte_size)
       values ('90000000-0000-0000-0000-0000000000a3', '90000000-0000-0000-0000-0000000000a3/' || gen_random_uuid() || '.webp', '90000000-0000-0000-0000-0000000000a3/' || gen_random_uuid() || '.exe', 0, 'Photo', 'image/webp', 800, 600, 1000)$q$),
  'err:23514', 'une miniature avec une extension exécutable est refusée');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$update public.restaurant_photos set thumbnail_path = null where restaurant_id = '90000000-0000-0000-0000-0000000000a2'$q$),
  'err:42501', 'la miniature ne se modifie pas après coup (aucun droit de modification de la colonne)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$update public.restaurant_photos set storage_path = storage_path where restaurant_id = '90000000-0000-0000-0000-0000000000a2'$q$),
  'err:42501', 'le chemin de la photo ne se modifie pas non plus');

-- ---------------------------------------------------------------------------------------------------------
-- Un restaurateur A face au restaurant d'un restaurateur B : ni lire, ni modifier, ni supprimer, ni téléverser
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.restaurants where id = '90000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne lit pas le restaurant de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.restaurant_photos where restaurant_id = '90000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne lit pas les photos de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.subscriptions where restaurant_id = '90000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne lit pas l''abonnement de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurants set name = 'Piraté' where id = '90000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne modifie pas le restaurant de B (aucune ligne visible)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$delete from public.restaurants where id = '90000000-0000-0000-0000-0000000000b1'$q$),
  'err:42501', 'A ne supprime pas le restaurant de B (aucun droit de suppression)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_photos set is_primary = false where restaurant_id = '90000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne modifie pas les photos de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$delete from public.restaurant_photos where restaurant_id = '90000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne supprime pas les photos de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurant_photos (restaurant_id, storage_path, position, alt_text, content_type, width, height, byte_size)
       values ('90000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-0000000000b1/' || gen_random_uuid() || '.webp', 5, 'Photo', 'image/webp', 800, 600, 1000)$q$),
  'err:42501', 'A n''ajoute pas de photo au restaurant de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '90000000-0000-0000-0000-0000000000b1/70000000-0000-4000-8000-000000000002.webp')$q$),
  'err:42501', 'A ne téléverse pas dans le dossier du restaurant de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$delete from storage.objects where bucket_id = 'restaurant-photos' and name = '90000000-0000-0000-0000-0000000000b1/70000000-0000-4000-8000-000000000001.webp'$q$),
  'ok:0', 'A ne supprime pas les fichiers du restaurant de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '90000000-0000-0000-0000-0000000000a1/70000000-0000-4000-8000-000000000003.webp')$q$),
  'ok:1', 'A téléverse dans le dossier de SON restaurant');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into storage.objects (bucket_id, name) values ('restaurant-photos', '90000000-0000-0000-0000-0000000000a1/mon-fichier.exe')$q$),
  'err:42501', 'un nom de fichier qui n''est pas au format imposé est refusé, même dans son propre dossier');

-- ---------------------------------------------------------------------------------------------------------
-- Statut, visibilité et propriétaire : jamais modifiables par le propriétaire ; aucune suppression
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurants set name = 'Nouveau nom' where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'ok:1', 'le propriétaire modifie les champs de sa fiche');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurants set status = 'active' where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'err:42501', 'le propriétaire ne fixe jamais le statut « actif »');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurants set status = 'pending_payment' where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'err:42501', 'le passage en attente de paiement est réservé au serveur');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurants set status = 'archived' where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'err:42501', 'l''archivage est réservé au serveur (confirmation, audit)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurants set is_publicly_visible = true where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'err:42501', 'le propriétaire ne modifie pas la visibilité publique');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurants set owner_id = '00000000-0000-0000-0000-0000000000b1' where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'err:42501', 'le propriétaire ne change pas le propriétaire');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$delete from public.restaurants where id = '90000000-0000-0000-0000-0000000000a1'$q$),
  'err:42501', 'le propriétaire ne supprime pas définitivement son restaurant (réservé au superadministrateur)');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurants (owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude, timezone, status)
       select '00000000-0000-0000-0000-0000000000a1', 'pirate-actif', 'Pirate', id, 'Plateau', '221', '771234567', 14.69, -17.44, 'Africa/Dakar', 'active' from public.countries where iso2 = 'SN'$q$),
  'err:42501', 'un restaurant ne se crée pas directement en statut « actif »');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurants (owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude, timezone)
       select '00000000-0000-0000-0000-0000000000b1', 'vol-de-fiche', 'Vol', id, 'Plateau', '221', '771234567', 14.69, -17.44, 'Africa/Dakar' from public.countries where iso2 = 'SN'$q$),
  'err:42501', 'A ne crée pas de restaurant au nom de B (le propriétaire est l''identité authentifiée)');

-- Un nouveau restaurant : brouillon non visible, avec son abonnement « en attente » créé par la base.
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select '90000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a1', 'gest-a-quatre', 'Gestion A4', id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries where iso2 = 'SN';
select is((select status::text from public.restaurants where id = '90000000-0000-0000-0000-0000000000a4'), 'draft', 'un nouveau restaurant est un brouillon');
select is((select status::text from public.subscriptions where restaurant_id = '90000000-0000-0000-0000-0000000000a4'), 'pending', 'son abonnement est créé « en attente »');
select is((select is_publicly_visible from public.restaurants where id = '90000000-0000-0000-0000-0000000000a4'), false, 'il n''est jamais visible publiquement avant le paiement');
update public.restaurants set status = 'pending_payment' where id = '90000000-0000-0000-0000-0000000000a4';
select is((select is_publicly_visible from public.restaurants where id = '90000000-0000-0000-0000-0000000000a4'), false, 'en attente de paiement, il n''est toujours pas visible');
select is(
  pg_temp.run_as(null, 'anon', $q$select 1 from public.public_restaurants where id = '90000000-0000-0000-0000-0000000000a4'$q$),
  'ok:0', 'un visiteur ne voit pas un restaurant en attente de paiement dans les vues publiques');

-- ---------------------------------------------------------------------------------------------------------
-- Brouillon de l'assistant : lisible et modifiable par son propriétaire seul
-- ---------------------------------------------------------------------------------------------------------
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurant_drafts (owner_id, step, data) values ('00000000-0000-0000-0000-0000000000a1', 1, '{"name": "Chez Awa"}')$q$),
  'ok:1', 'A enregistre son brouillon');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurant_drafts (owner_id, step, data) values ('00000000-0000-0000-0000-0000000000b1', 1, '{}')$q$),
  'err:42501', 'A n''écrit pas de brouillon au nom de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$select 1 from public.restaurant_drafts where owner_id = '00000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne lit pas le brouillon de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$update public.restaurant_drafts set step = 4 where owner_id = '00000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne modifie pas le brouillon de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated', $q$delete from public.restaurant_drafts where owner_id = '00000000-0000-0000-0000-0000000000b1'$q$),
  'ok:0', 'A ne supprime pas le brouillon de B');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000b1', 'authenticated', $q$update public.restaurant_drafts set step = 3 where owner_id = '00000000-0000-0000-0000-0000000000b1'$q$),
  'ok:1', 'B modifie son propre brouillon');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000b1', 'authenticated', $q$update public.restaurant_drafts set owner_id = '00000000-0000-0000-0000-0000000000a1' where owner_id = '00000000-0000-0000-0000-0000000000b1'$q$),
  'err:42501', 'le propriétaire d''un brouillon ne se modifie jamais');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000b1', 'authenticated', $q$delete from public.restaurant_drafts where owner_id = '00000000-0000-0000-0000-0000000000b1'$q$),
  'ok:1', 'B supprime son brouillon');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurant_drafts (owner_id, step, data) values ('00000000-0000-0000-0000-0000000000a1', 5, '{}')$q$),
  'err:23514', 'l''étape d''un brouillon va de 1 à 4');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurant_drafts (owner_id, step, data) values ('00000000-0000-0000-0000-0000000000a1', 1, '[1, 2]')$q$),
  'err:23514', 'les réponses d''un brouillon forment un objet');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000a1', 'authenticated',
    $q$insert into public.restaurant_drafts (owner_id, step, data) values ('00000000-0000-0000-0000-0000000000a1', 1, jsonb_build_object('name', repeat('x', 9000)))$q$),
  'err:23514', 'un brouillon de plus de huit kilo-octets est refusé');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000c1', 'authenticated',
    $q$insert into public.restaurant_drafts (owner_id, step, data) values ('00000000-0000-0000-0000-0000000000c1', 1, '{}')$q$),
  'err:42501', 'un administrateur (rôle autre que restaurateur) n''écrit pas de brouillon');
select is(
  pg_temp.run_as('00000000-0000-0000-0000-0000000000e1', 'authenticated',
    $q$insert into public.restaurant_drafts (owner_id, step, data) values ('00000000-0000-0000-0000-0000000000e1', 1, '{}')$q$),
  'err:42501', 'un compte suspendu n''écrit pas de brouillon');
select is(
  pg_temp.run_as(null, 'anon', $q$select 1 from public.restaurant_drafts$q$),
  'err:42501', 'un visiteur ne lit aucun brouillon (aucun droit)');

select * from finish();
rollback;
