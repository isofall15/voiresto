-- Géographie (prompt 13) : emprise des pays, lecture publique limitée aux colonnes utiles, écriture réservée aux
-- administrateurs autorisés (« geography:manage »), et qualité des données importées du pays pilote (Sénégal : 14 régions,
-- 46 départements, 125 arrondissements). Les contraintes de hiérarchie (parent d'un autre pays, niveau incohérent, cycle,
-- doublon de code) sont éprouvées dans 05-geography.test.sql ; la matrice complète des droits d'écriture dans
-- 20-rls-admin.test.sql. Ce fichier prouve ce qui a été ajouté : les données chargées par supabase/seed/ et leurs droits.
begin;

select plan(46);

-- Nombre de lignes touchées par une instruction exécutée EN TANT QUE le compte demandé (rôle de l'API et identité de la
-- session). Les CTE qui modifient des données ne sont pas permises dans une sous-requête, d'où cette fonction.
create function pg_temp.affected(p_role text, p_uid uuid, p_sql text)
returns bigint
language plpgsql
as $fn$
declare
  v_rows bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
  execute p_sql;
  get diagnostics v_rows = row_count;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_rows;
end;
$fn$;

-- ---------------------------------------------------------------------------------------------------------
-- Emprise des pays
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from public.countries where bbox_west is not null and bbox_south is not null
     and bbox_east is not null and bbox_north is not null),
  24, 'les 24 pays du cahier ont une emprise (Natural Earth)'
);
select is(
  (select bbox_west::text || ',' || bbox_south::text || ',' || bbox_east::text || ',' || bbox_north::text
   from public.countries where iso2 = 'SN'),
  '-17.537000,12.305000,-11.377000,16.692000', 'emprise du Sénégal : valeurs de la source (Natural Earth 1:10m), arrondies vers l''extérieur'
);
select is(
  (select count(*)::int from public.countries
   where bbox_west >= bbox_east or bbox_south >= bbox_north or bbox_west < -180 or bbox_east > 180
      or bbox_south < -90 or bbox_north > 90),
  0, 'chaque emprise est ordonnée (ouest avant est, sud avant nord) et dans les bornes du globe'
);
select throws_ok(
  $$ update public.countries set bbox_north = null where iso2 = 'SN' $$,
  '23514', null, 'une emprise partielle est refusée : les quatre bornes vont ensemble'
);
select throws_ok(
  $$ update public.countries set bbox_west = bbox_east where iso2 = 'SN' $$,
  '23514', null, 'une emprise dont l''ouest n''est pas avant l''est est refusée'
);
select throws_ok(
  $$ update public.countries set bbox_north = 91 where iso2 = 'SN' $$,
  '23514', null, 'une latitude hors des bornes du globe est refusée dans l''emprise'
);
select lives_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZY', 'ZYY', '{"fr":"Y","en":"Y","es":"Y","pt":"Y","ar":"Y"}', '998', 'XOF', 'Africa/Dakar', 'fr') $$,
  'un pays sans emprise connue est permis (aucun contrôle de plausibilité pour lui)'
);

-- ---------------------------------------------------------------------------------------------------------
-- Pays pilote : niveaux déclarés
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'SN'),
  'region:region:true,departement:department:true,arrondissement:arrondissement:false,commune:commune:false,localite:locality:false',
  'Sénégal : cinq niveaux ; région et département obligatoires, arrondissement facultatif (décision du propriétaire du 22/11/2026), commune et ville ou village facultatifs (sans données)'
);
select is(
  (select labels->>'fr' from public.country_admin_levels as l join public.countries as c on c.id = l.country_id
   where c.iso2 = 'SN' and l.code = 'localite'),
  'Ville ou village', 'le nom local de chaque niveau est renseigné (langue officielle du pays)'
);

-- ---------------------------------------------------------------------------------------------------------
-- Pays pilote : données importées (contrôle de qualité)
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(l.code || '=' || n::text, ',' order by l.depth)
   from (select r.level_id, count(*) as n from public.administrative_regions as r
         join public.countries as c on c.id = r.country_id where c.iso2 = 'SN' group by r.level_id) as g
   join public.country_admin_levels as l on l.id = g.level_id),
  'region=14,departement=46,arrondissement=125', 'Sénégal : 14 régions, 46 départements, 125 arrondissements (effectifs de la source)'
);
select is(
  (select count(*)::int from public.administrative_regions as r join public.country_admin_levels as l on l.id = r.level_id
   where r.parent_id is null and l.depth <> 1),
  0, 'aucun orphelin : toute unité sans parent est du premier niveau'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.administrative_regions as p on p.id = r.parent_id
   join public.country_admin_levels as rl on rl.id = r.level_id
   join public.country_admin_levels as pl on pl.id = p.level_id
   where pl.depth >= rl.depth or p.country_id <> r.country_id),
  0, 'chaque parent est du même pays et d''un niveau plus haut'
);
select is(
  (select count(*)::int from (
     select country_id, level_id, code from public.administrative_regions where code is not null
     group by country_id, level_id, code having count(*) > 1) as duplicates),
  0, 'aucun doublon de code officiel par pays et par niveau'
);
select is(
  (with recursive walk as (
     select r.id as start_id, r.parent_id, array[r.id] as path, false as looped from public.administrative_regions as r
     union all
     select w.start_id, p.parent_id, w.path || p.id, p.id = any (w.path)
     from walk as w join public.administrative_regions as p on p.id = w.parent_id where not w.looped
   )
   select count(*)::int from walk where looped),
  0, 'aucun cycle de parenté'
);
select is(
  (with recursive walk as (
     select r.id as start_id, r.parent_id, 1 as steps from public.administrative_regions as r
     join public.countries as c on c.id = r.country_id where c.iso2 = 'SN'
     union all
     select w.start_id, p.parent_id, w.steps + 1 from walk as w join public.administrative_regions as p on p.id = w.parent_id
   )
   select max(steps) from walk),
  3, 'Sénégal : la chaîne la plus longue compte trois unités (région, département, arrondissement)'
);
select is(
  (select count(*)::int from public.administrative_regions as p join public.country_admin_levels as pl on pl.id = p.level_id
   join public.countries as pc on pc.id = p.country_id
   where pc.iso2 = 'SN' and pl.code in ('region', 'departement')
     and not exists (select 1 from public.administrative_regions as c where c.parent_id = p.id)),
  0, 'chaque région a au moins un département, chaque département au moins un arrondissement'
);
select is(
  (select count(*)::int from public.administrative_regions
   where name <> btrim(name) or name = '' or char_length(name) > 200 or name ~ '[[:cntrl:]]'
      or source = '' or data_version = '' or code is null),
  0, 'noms valables, codes de la source et provenance renseignés pour toutes les unités'
);
select is(
  (select count(*)::int from public.administrative_regions as r join public.countries as c on c.id = r.country_id
   where c.iso2 = 'SN' and r.centroid is null),
  0, 'Sénégal : chaque unité a son centre (sept pays n''en ont pas dans leur source : Burkina Faso, Centrafrique, Gabon, Mali, RDC, Rwanda, Tanzanie)'
);
select is(
  (select string_agg(code || ':' || name, ',' order by code) from public.administrative_regions where not is_active),
  'SN010404:N/A',
  'une seule unité est masquée : l''arrondissement que la source officielle nomme « N/A » (jamais proposé dans les listes)'
);
select is(
  (select count(*)::int from public.administrative_regions where is_active and name ~* '^(n/?a|na|null|none|inconnu|unknown)$'),
  0, 'aucun nom d''attente de la source n''est visible'
);
select is(
  (select count(*)::int from public.administrative_regions as r join public.countries as c on c.id = r.country_id
   where c.iso2 = 'SN'
     and not (extensions.st_x(r.centroid::extensions.geometry) between c.bbox_west - 0.5 and c.bbox_east + 0.5
          and extensions.st_y(r.centroid::extensions.geometry) between c.bbox_south - 0.5 and c.bbox_north + 0.5)),
  0, 'tous les centres sont dans l''emprise du pays (marge de 0,5 degré)'
);
select is(
  (select r.data_version from public.administrative_regions as r where r.code = 'SN01'),
  'v02, valide au 2024-05-20', 'la version et la date de validité de la source sont consignées'
);
select is(
  (select g.name || ' > ' || p.name || ' > ' || r.name
   from public.administrative_regions as r
   join public.administrative_regions as p on p.id = r.parent_id
   join public.administrative_regions as g on g.id = p.parent_id
   where r.code = 'SN010101'),
  'Dakar > Dakar > Almadies', 'exemple de chaîne : région, département, arrondissement'
);
select is(
  (select count(*)::int from public.administrative_regions as r where r.parent_id = (select id from public.administrative_regions where code = 'SN01')),
  5, 'la région de Dakar a cinq départements'
);
select is(
  (select is_active from public.countries where iso2 = 'SN'), true,
  'le Sénégal (pays pilote) est actif : décision du propriétaire du 22/11/2026, après le recoupement de ses données'
);

-- ---------------------------------------------------------------------------------------------------------
-- Lecture publique (visiteur) : colonnes utiles seulement, aucune écriture
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(a.attname, ',' order by a.attnum)
   from pg_attribute as a
   where a.attrelid = 'public.administrative_regions'::regclass and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('anon', 'public.administrative_regions', a.attname, 'SELECT')),
  'id,country_id,parent_id,level_id,code,name,translations,is_active',
  'colonnes que le visiteur peut lire dans les subdivisions (liste fermée)'
);
select is(
  (select string_agg(a.attname, ',' order by a.attnum)
   from pg_attribute as a
   where a.attrelid = 'public.administrative_regions'::regclass and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('authenticated', 'public.administrative_regions', a.attname, 'SELECT')
     and not has_column_privilege('anon', 'public.administrative_regions', a.attname, 'SELECT')),
  'source,data_version,centroid,created_at,updated_at',
  'un compte connecté lit en plus la provenance, les dates et le centre'
);

set local role anon;
select lives_ok(
  $$ select id, country_id, parent_id, level_id, code, name, translations, is_active from public.administrative_regions limit 1 $$,
  'le visiteur lit les colonnes nécessaires aux listes déroulantes'
);
select lives_ok('select count(*) from public.administrative_regions', 'le visiteur peut compter les subdivisions');
select throws_ok('select source from public.administrative_regions limit 1', '42501', null, 'le visiteur ne lit pas la provenance');
select throws_ok('select data_version from public.administrative_regions limit 1', '42501', null, 'le visiteur ne lit pas la version des données');
select throws_ok('select centroid from public.administrative_regions limit 1', '42501', null, 'le visiteur ne lit pas les centres');
select throws_ok('select created_at from public.administrative_regions limit 1', '42501', null, 'le visiteur ne lit pas les dates de création');
select throws_ok('select * from public.administrative_regions limit 1', '42501', null, 'le visiteur ne peut pas demander toutes les colonnes');
select lives_ok('select bbox_west, bbox_east from public.countries where iso2 = ''SN''', 'le visiteur lit l''emprise des pays');
select lives_ok('select id, depth, code, labels, hierarchy_level, is_required from public.country_admin_levels limit 1', 'le visiteur lit les niveaux des pays');
select throws_ok(
  $$ insert into public.administrative_regions (country_id, level_id, name, source, data_version)
     select country_id, id, 'Intrus', 'essai', 'v1' from public.country_admin_levels limit 1 $$,
  '42501', null, 'le visiteur ne peut pas créer de subdivision'
);
select throws_ok('update public.administrative_regions set name = ''x''', '42501', null, 'le visiteur ne peut pas modifier une subdivision');
select throws_ok('delete from public.administrative_regions', '42501', null, 'le visiteur ne peut pas supprimer une subdivision');
select throws_ok('update public.countries set bbox_west = 0', '42501', null, 'le visiteur ne peut pas modifier l''emprise d''un pays');
reset role;

-- ---------------------------------------------------------------------------------------------------------
-- Écriture : réservée aux administrateurs autorisés
-- ---------------------------------------------------------------------------------------------------------
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin-geo@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Essai restaurateur', 'restaurateur@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'Essai admin géographie', 'admin-geo@exemple.test');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin');
insert into public.user_permissions (user_id, permission_code) values
  ('00000000-0000-0000-0000-0000000000c1', 'geography:manage');

-- Un restaurateur lit tout, n'écrit rien.
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select lives_ok('select source, data_version, centroid from public.administrative_regions limit 1', 'un restaurateur lit la provenance et les centres');
select throws_ok(
  $$ insert into public.administrative_regions (country_id, level_id, name, source, data_version)
     select country_id, id, 'Intrus', 'essai', 'v1' from public.country_admin_levels limit 1 $$,
  '42501', null, 'un restaurateur ne peut pas créer de subdivision'
);
reset role;
select is(
  pg_temp.affected('authenticated', '00000000-0000-0000-0000-0000000000a1'::uuid, $q$update public.administrative_regions set name = 'Piraté'$q$),
  0::bigint, 'un restaurateur ne modifie aucune subdivision (la politique ne lui montre aucune ligne à modifier)'
);
select is(
  pg_temp.affected('authenticated', '00000000-0000-0000-0000-0000000000a1'::uuid, $q$delete from public.administrative_regions$q$),
  0::bigint, 'un restaurateur ne supprime aucune subdivision'
);
select is(
  pg_temp.affected('authenticated', '00000000-0000-0000-0000-0000000000a1'::uuid, $q$update public.countries set bbox_east = 0$q$),
  0::bigint, 'un restaurateur ne modifie l''emprise d''aucun pays'
);

-- Un administrateur autorisé corrige l'emprise d'un pays.
select is(
  pg_temp.affected('authenticated', '00000000-0000-0000-0000-0000000000c1'::uuid, $q$update public.countries set bbox_east = bbox_east + 0.001 where iso2 = 'SN'$q$),
  1::bigint, 'un administrateur autorisé (geography:manage) modifie l''emprise d''un pays'
);

select * from finish();

rollback;
