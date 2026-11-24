-- Recherche géographique (prompt 16) : search_nearby_restaurants (proximité) et search_restaurants (nom et zone).
-- Ordre par distance avec des points connus, exclusion de chaque statut non éligible, plafond de dix, curseur sans doublon ni
-- omission (égalités de distance comprises), colonnes retournées exactement conformes, droits, normalisation sans accent, index.
-- Ce test suppose une base de départ SANS restaurant (état d'après « supabase db reset »).
begin;

select plan(133);

-- ---------------------------------------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------------------------------------
-- Départ « sans géographie » : les graines chargent les subdivisions et leurs niveaux obligatoires ; ce test crée les siennes.
set local session_replication_role = replica;
delete from public.administrative_regions;
delete from public.country_admin_levels;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'recherche@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values ('00000000-0000-0000-0000-0000000000a1', 'Recherche', 'recherche@exemple.test');

-- Deux niveaux au Sénégal : région (obligatoire) et ville ou village.
insert into public.country_admin_levels (id, country_id, depth, code, labels, hierarchy_level, is_required)
select v.id::uuid, c.id, v.depth, v.code, v.labels::jsonb, v.hl::public.hierarchy_level, v.required
from public.countries c,
  (values
    ('a0000000-0000-0000-0000-000000000001', 1, 'region', '{"fr": "Région"}', 'region', true),
    ('a0000000-0000-0000-0000-000000000002', 2, 'locality', '{"fr": "Ville"}', 'locality', false)
  ) as v (id, depth, code, labels, hl, required)
where c.iso2 = 'SN';

insert into public.administrative_regions (id, country_id, parent_id, level_id, name, source, data_version)
select v.id::uuid, c.id, v.parent::uuid, v.level::uuid, v.name, 'essai', '1'
from public.countries c,
  (values
    ('b0000000-0000-0000-0000-000000000001', null, 'a0000000-0000-0000-0000-000000000001', 'Région Un'),
    ('b0000000-0000-0000-0000-000000000002', null, 'a0000000-0000-0000-0000-000000000001', 'Région Deux'),
    ('b0000000-0000-0000-0000-0000000000a1', 'b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', 'Ville Un'),
    ('b0000000-0000-0000-0000-0000000000a2', 'b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', 'Ville Deux'),
    ('b0000000-0000-0000-0000-0000000000a3', 'b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', 'Ville Trois')
  ) as v (id, parent, level, name)
where c.iso2 = 'SN';

-- Crée un restaurant et l'amène au statut et à l'abonnement voulus, par les gâchettes réelles (la visibilité est CALCULÉE par la base).
create function pg_temp.mk(
  p_n integer, p_name text, p_lat numeric, p_lng numeric,
  p_status text default 'active', p_sub text default 'active', p_expires interval default interval '30 days',
  p_region uuid default 'b0000000-0000-0000-0000-000000000001', p_locality uuid default 'b0000000-0000-0000-0000-0000000000a1',
  p_neighborhood text default 'Plateau', p_country text default 'SN'
) returns uuid language plpgsql as $$
declare
  v_id uuid := ('50000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
begin
  insert into public.restaurants (id, owner_id, slug, name, country_id, region_id, locality_id, neighborhood,
                                  phone_country_code, phone_number, latitude, longitude)
  select v_id, '00000000-0000-0000-0000-0000000000a1', 'recherche-' || p_n, p_name, c.id,
         case when p_country = 'SN' then p_region end, case when p_country = 'SN' then p_locality end,
         p_neighborhood, '221', '77' || lpad(p_n::text, 7, '0'), p_lat, p_lng
  from public.countries as c where c.iso2 = p_country;
  update public.subscriptions
    set status = p_sub::public.subscription_status, amount_minor = 3000, currency_code = 'XOF',
        started_at = now() - interval '60 days', expires_at = now() + p_expires
    where restaurant_id = v_id;
  if p_status <> 'draft' then
    update public.restaurants set status = p_status::public.restaurant_status where id = v_id;
  end if;
  return v_id;
end;
$$;

-- Point de départ O = (45,000 ; 10,000). Éligibles, du plus proche au plus loin (1 degré de latitude = 111 km) : E1 à E8.
select pg_temp.mk(1, 'Alpha Café', 45.001, 10.0);
select pg_temp.mk(2, 'Bravo Grill', 45.002, 10.0, p_neighborhood => 'Médina');
select pg_temp.mk(3, 'Charlie 100% Bon', 45.005, 10.0, p_locality => 'b0000000-0000-0000-0000-0000000000a2');
select pg_temp.mk(4, 'Delta Maquis', 45.01, 10.0, p_region => 'b0000000-0000-0000-0000-000000000002', p_locality => 'b0000000-0000-0000-0000-0000000000a3', p_neighborhood => 'Gare');
select pg_temp.mk(5, 'Écho Délice', 45.1, 10.0, p_region => 'b0000000-0000-0000-0000-000000000002', p_locality => 'b0000000-0000-0000-0000-0000000000a3');
select pg_temp.mk(6, 'Foxtrot Chez Awa', 45.5, 10.0);
-- Deux restaurants à la MÊME position (égalité de distance) : l'ordre est celui des identifiants.
select pg_temp.mk(7, 'Golf Tie Un', 46.0, 10.0, p_region => 'b0000000-0000-0000-0000-000000000002', p_locality => 'b0000000-0000-0000-0000-0000000000a3');
select pg_temp.mk(8, 'Golf Tie Deux', 46.0, 10.0, p_region => 'b0000000-0000-0000-0000-000000000002', p_locality => 'b0000000-0000-0000-0000-0000000000a3');
-- Un restaurant éligible d'un autre pays (le plus loin de O).
select pg_temp.mk(9, 'Zulu Bamako', 47.0, 10.0, p_country => 'ML');

-- NON éligibles, tous plus proches de O que E1 : s'ils fuyaient, ils seraient en tête de liste.
select pg_temp.mk(21, 'Cachée Brouillon', 45.0001, 10.0, p_status => 'draft');
select pg_temp.mk(22, 'Cachée Attente', 45.0001, 10.0, p_status => 'pending_payment');
select pg_temp.mk(23, 'Cachée Inactif', 45.0001, 10.0, p_status => 'inactive');
select pg_temp.mk(24, 'Cachée Suspendu', 45.0001, 10.0, p_status => 'suspended');
select pg_temp.mk(25, 'Cachée Archivé', 45.0001, 10.0, p_status => 'archived');
select pg_temp.mk(26, 'Cachée Abonnement attente', 45.0001, 10.0, p_sub => 'pending');
select pg_temp.mk(27, 'Cachée Abonnement expiré', 45.0001, 10.0, p_sub => 'expired');
select pg_temp.mk(28, 'Cachée Abonnement suspendu', 45.0001, 10.0, p_sub => 'suspended');
select pg_temp.mk(29, 'Cachée Abonnement annulé', 45.0001, 10.0, p_sub => 'canceled');
select pg_temp.mk(30, 'Cachée Paiement échoué', 45.0001, 10.0, p_sub => 'payment_failed');
-- Abonnement « actif » mais ÉCHU dans le temps (la tâche planifiée n'a pas encore tourné) : la date est contrôlée à chaque requête.
select pg_temp.mk(31, 'Cachée Date dépassée', 45.0001, 10.0, p_expires => interval '-1 hour');

-- Photos : E1 principale avec miniature, E2 principale sans miniature (repli sur la photo), E3 non principale seulement.
insert into public.restaurant_photos (id, restaurant_id, storage_path, thumbnail_path, position, is_primary, alt_text, content_type, width, height, byte_size)
values
  ('c0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
   '50000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000001.webp', '50000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000002.webp',
   0, true, 'Alpha', 'image/webp', 1200, 900, 100000),
  ('c0000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000002',
   '50000000-0000-0000-0000-000000000002/d0000000-0000-0000-0000-000000000003.webp', null,
   0, true, 'Bravo', 'image/webp', 1200, 900, 100000),
  ('c0000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000003',
   '50000000-0000-0000-0000-000000000003/d0000000-0000-0000-0000-000000000004.webp', '50000000-0000-0000-0000-000000000003/d0000000-0000-0000-0000-000000000005.webp',
   1, false, 'Charlie', 'image/webp', 1200, 900, 100000);

analyze public.restaurants;

-- Les fonctions d'aide prennent le rôle « anon » le temps des appels à la base : ce sont les droits d'un visiteur qui s'appliquent.
create function pg_temp.walk_nearby(p_lat double precision, p_lng double precision, p_size integer, p_perturb double precision default 1.0) returns uuid[]
language plpgsql as $$
declare
  v_ids uuid[] := '{}'; v_d double precision; v_id uuid; r record; v_n integer; v_pages integer := 0;
begin
  execute 'set local role anon';
  loop
    v_n := 0;
    for r in select * from public.search_nearby_restaurants(p_lat, p_lng, p_size, v_d, v_id) loop
      v_ids := v_ids || r.id; v_n := v_n + 1; v_d := r.distance_m * p_perturb; v_id := r.id;
    end loop;
    v_pages := v_pages + 1;
    exit when v_n = 0 or v_pages > 100;
  end loop;
  execute 'reset role';
  return v_ids;
end;
$$;

-- Idem pour search_restaurants : par distance (point fourni) ou par nom.
create function pg_temp.walk_search(p_country uuid, p_size integer, p_lat double precision default null, p_lng double precision default null, p_query text default null, p_perturb double precision default 1.0) returns uuid[]
language plpgsql as $$
declare
  v_ids uuid[] := '{}'; v_d double precision; v_name text; v_id uuid; r record; v_n integer; v_pages integer := 0;
begin
  execute 'set local role anon';
  loop
    v_n := 0;
    for r in select * from public.search_restaurants(p_query => p_query, p_country_id => p_country, p_limit => p_size, p_latitude => p_lat, p_longitude => p_lng,
                                                      p_after_distance => v_d, p_after_name => v_name, p_after_id => v_id) loop
      v_ids := v_ids || r.id; v_n := v_n + 1; v_d := r.distance_m * p_perturb; v_name := r.name; v_id := r.id;
    end loop;
    v_pages := v_pages + 1;
    exit when v_n = 0 or v_pages > 100;
    -- Le curseur ne garde que la clé de tri du classement : la distance avec un point de départ, le nom sans.
    if p_lat is null then v_d := null; else v_name := null; end if;
  end loop;
  execute 'reset role';
  return v_ids;
end;
$$;

-- Nombre de lignes d'une requête de comptage, exécutée comme un visiteur.
create function pg_temp.as_anon_count(p_sql text) returns bigint language plpgsql as $$
declare v_count bigint;
begin
  execute 'set local role anon';
  execute p_sql into v_count;
  execute 'reset role';
  return v_count;
end;
$$;

create temp table ids as select n, ('50000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid as id from generate_series(1, 31) as n;

-- ---------------------------------------------------------------------------------------------------------
-- 1. Définition : droits, sécurité, colonnes exactes, extension et index
-- ---------------------------------------------------------------------------------------------------------
select has_extension('extensions', 'unaccent', 'unaccent est installé dans le schéma extensions');

select has_function('public', 'search_nearby_restaurants', array['double precision', 'double precision', 'integer', 'double precision', 'uuid'], 'search_nearby_restaurants existe');
select has_function('public', 'search_restaurants',
  array['text', 'uuid', 'uuid', 'text', 'double precision', 'double precision', 'integer', 'double precision', 'text', 'uuid'], 'search_restaurants existe');

select is(
  (select string_agg(p.proname || ':' || p.prosecdef::text || ':' || p.provolatile::text, ',' order by p.proname)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('search_nearby_restaurants', 'search_restaurants')),
  'search_nearby_restaurants:false:s,search_restaurants:false:s',
  'les deux fonctions sont « SECURITY INVOKER » (aucune fonction SECURITY DEFINER exposée) et STABLE'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('search_nearby_restaurants', 'search_restaurants')
     and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']),
  2, 'chemin de recherche vide sur les deux fonctions'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('search_nearby_restaurants', 'search_restaurants')
     and coalesce(p.proconfig, array[]::text[]) @> array['plan_cache_mode=force_custom_plan']),
  2, 'plans personnalisés (les filtres facultatifs sont simplifiés pour l''index)'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('search_nearby_restaurants', 'search_restaurants')
     and has_function_privilege('anon', p.oid, 'EXECUTE') and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  2, 'anon et authenticated peuvent appeler les deux fonctions'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('search_nearby_restaurants', 'search_restaurants')
     and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')),
  0, 'aucune des deux n''est exécutable par PUBLIC'
);

-- Colonnes retournées : EXACTEMENT la liste autorisée, dans cet ordre, pour les deux fonctions.
select is(
  pg_get_function_result('public.search_nearby_restaurants(double precision, double precision, integer, double precision, uuid)'::regprocedure),
  'TABLE(id uuid, slug text, name text, thumbnail_path text, distance_m double precision, phone_country_code text, phone_number text)',
  'search_nearby_restaurants : colonnes retournées conformes à la liste autorisée'
);
select is(
  pg_get_function_result('public.search_restaurants(text, uuid, uuid, text, double precision, double precision, integer, double precision, text, uuid)'::regprocedure),
  'TABLE(id uuid, slug text, name text, thumbnail_path text, distance_m double precision, phone_country_code text, phone_number text)',
  'search_restaurants : mêmes colonnes retournées'
);

-- Les colonnes de la vue de recherche : aucune donnée privée (ni propriétaire, ni statut, ni modération).
select is(
  (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
   where a.attrelid = 'private.searchable_restaurants'::regclass and a.attnum > 0 and not a.attisdropped),
  'id,slug,name,name_search,location,country_id,region_id,department_id,arrondissement_id,commune_id,locality_id,neighborhood_search,phone_country_code,phone_number',
  'private.searchable_restaurants : colonnes explicites, sans propriétaire ni statut'
);
select is(
  (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
   where a.attrelid = 'private.searchable_primary_photos'::regclass and a.attnum > 0 and not a.attisdropped),
  'restaurant_id,thumbnail_path', 'private.searchable_primary_photos : identifiant du restaurant et chemin de la miniature seulement'
);
select is(
  (select count(*)::int from private.searchable_restaurants), 9, 'la vue de recherche contient les 9 restaurants éligibles et AUCUN des 11 non éligibles'
);
-- Même critère d'éligibilité que la vue publique de la phase 8 (aucune dérive entre les deux définitions).
select is(
  (select coalesce(array_agg(id order by id), array[]::uuid[]) from private.searchable_restaurants),
  (select coalesce(array_agg(id order by id), array[]::uuid[]) from private.visible_restaurants),
  'la vue de recherche et private.visible_restaurants contiennent les MÊMES restaurants'
);
select is(
  (select string_agg(c.relname || ':' || has_table_privilege('anon', c.oid, 'SELECT')::text, ',' order by c.relname) from pg_class c
   where c.oid in ('private.searchable_restaurants'::regclass, 'private.searchable_primary_photos'::regclass)),
  'searchable_primary_photos:true,searchable_restaurants:true', 'lecture accordée à anon sur les deux vues de recherche'
);

select is(private.search_normalize('Éléphant Âne Œuf ÇA'), 'elephant ane oeuf ca', 'search_normalize : minuscules et sans accents');
select is(
  (select p.provolatile::text || ':' || p.proparallel::text from pg_proc p where p.oid = 'private.search_normalize(text)'::regprocedure),
  'i:s', 'search_normalize est immuable (indexable) et sûre en parallèle'
);
select ok(
  has_function_privilege('anon', 'private.search_normalize(text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.search_normalize(text)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.search_normalize(text)', 'EXECUTE'),
  'search_normalize est exécutable par anon (vue de recherche), authenticated et service_role (maintenance de l''index du nom à l''écriture)'
);
select is(
  (select count(*)::int from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where p.oid = 'private.search_normalize(text)'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
  0, 'search_normalize n''est pas exécutable par PUBLIC'
);
select is(
  (select am.amname from pg_class c join pg_am am on am.oid = c.relam where c.oid = 'public.restaurants_name_search_trgm_idx'::regclass),
  'gin', 'index trigramme du nom normalisé : GIN'
);
select alike(
  pg_get_indexdef('public.restaurants_name_search_trgm_idx'::regclass), '%gin_trgm_ops%is_publicly_visible%',
  'index trigramme du nom normalisé : classe gin_trgm_ops, partiel (restaurants visibles seulement)'
);
select hasnt_index('public', 'restaurants', 'restaurants_name_trgm_idx', 'l''index sur le nom brut est retiré (remplacé par l''index du nom normalisé : migration 20261123180000)');
select alike(
  pg_get_indexdef('public.restaurants_name_order_idx'::regclass), '%btree (name, id)%is_publicly_visible%',
  'index de l''ordre alphabétique : (nom, identifiant), partiel (restaurants visibles seulement)'
);
select alike(
  pg_get_indexdef('public.restaurants_location_visible_gist_idx'::regclass), '%gist (location)%is_publicly_visible%',
  'l''index GiST partiel de proximité est toujours en place'
);

-- ---------------------------------------------------------------------------------------------------------
-- 2. Proximité : tri par distance croissante avec des points connus
-- ---------------------------------------------------------------------------------------------------------
create temp table nearby (rank bigint, id uuid, slug text, name text, thumbnail_path text, distance_m double precision, phone_country_code text, phone_number text);
grant insert, select on nearby to anon;
do $$
begin
  set local role anon;
  insert into nearby select row_number() over (), r.* from public.search_nearby_restaurants(45.0, 10.0) as r;
  reset role;
end;
$$;

select is(
  (select array_agg(ids.n order by nearby.rank) from nearby join ids on ids.id = nearby.id),
  array[1, 2, 3, 4, 5, 6, 7, 8, 9],
  'proximité : E1, E2, E3, E4, E5, E6, puis les deux restaurants à égalité (E7, E8 par identifiant), puis E9 : du plus proche au plus loin'
);
select is((select count(*)::int from nearby), 9, 'proximité : 9 restaurants éligibles, aucun des non éligibles');
select ok(
  (select bool_and(d >= prev) from (select distance_m as d, coalesce(lag(distance_m) over (order by rank), 0) as prev from nearby) as s),
  'proximité : distances en ordre croissant'
);
select ok((select distance_m between 100 and 125 from nearby where rank = 1), 'distance de E1 : environ 111 m (0,001 degré de latitude)');
select ok((select distance_m between 215 and 230 from nearby where rank = 2), 'distance de E2 : environ 222 m');
select ok((select distance_m between 550 and 560 from nearby where rank = 3), 'distance de E3 : environ 556 m');
select ok((select distance_m between 1100 and 1125 from nearby where rank = 4), 'distance de E4 : environ 1 112 m');
select ok((select distance_m between 11100 and 11140 from nearby where rank = 5), 'distance de E5 : environ 11,1 km');
select ok((select distance_m between 55500 and 55700 from nearby where rank = 6), 'distance de E6 : environ 55,6 km');
select ok((select distance_m between 111100 and 111300 from nearby where rank = 7 or rank = 8 limit 1), 'distance de E7 et E8 : environ 111 km');
select is((select count(distinct distance_m)::int from nearby where rank in (7, 8)), 1, 'E7 et E8 sont à la MÊME distance (égalité) : l''ordre vient de l''identifiant');

select is(
  (select thumbnail_path from nearby where id = '50000000-0000-0000-0000-000000000001'),
  '50000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000002.webp', 'E1 : la miniature de la photo principale'
);
select is(
  (select thumbnail_path from nearby where id = '50000000-0000-0000-0000-000000000002'),
  '50000000-0000-0000-0000-000000000002/d0000000-0000-0000-0000-000000000003.webp', 'E2 : sans miniature, repli sur la photo principale'
);
select is((select thumbnail_path from nearby where id = '50000000-0000-0000-0000-000000000003'), null, 'E3 : une photo NON principale n''est jamais renvoyée');
select is((select thumbnail_path from nearby where id = '50000000-0000-0000-0000-000000000004'), null, 'E4 : sans photo, chemin nul');
select is(
  (select phone_country_code || '/' || phone_number from nearby where id = '50000000-0000-0000-0000-000000000001'), '221/770000001',
  'indicatif et numéro WhatsApp renvoyés'
);

-- Exclusion de CHAQUE statut non éligible, un par un.
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 21), 0, 'exclu : restaurant en brouillon');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 22), 0, 'exclu : restaurant en attente de paiement');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 23), 0, 'exclu : restaurant inactif');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 24), 0, 'exclu : restaurant suspendu');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 25), 0, 'exclu : restaurant archivé');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 26), 0, 'exclu : abonnement en attente');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 27), 0, 'exclu : abonnement expiré');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 28), 0, 'exclu : abonnement suspendu');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 29), 0, 'exclu : abonnement annulé');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 30), 0, 'exclu : paiement en échec');
select is((select count(*)::int from nearby join ids on ids.id = nearby.id where ids.n = 31), 0, 'exclu : abonnement « actif » mais échu dans le temps (date contrôlée à chaque requête)');
select is(
  (select is_publicly_visible from public.restaurants where id = '50000000-0000-0000-0000-000000000031'), true,
  'contrôle du montage : le restaurant à date dépassée est bien marqué visible par la base (donc c''est la date qui l''exclut)'
);

-- ---------------------------------------------------------------------------------------------------------
-- 3. Plafond de dix imposé par la base, validation des entrées
-- ---------------------------------------------------------------------------------------------------------
-- Quinze restaurants éligibles de plus, autour de (10 ; 20) : plus de dix résultats possibles.
select pg_temp.mk(100 + n, 'Foule ' || n, 10 + n * 0.0001, 20.0, p_country => 'CI') from generate_series(1, 15) as n;
analyze public.restaurants;

select is(pg_temp.as_anon_count($$ select count(*) from public.search_nearby_restaurants(10.0, 20.0, 50) $$), 10::bigint, 'plafond : 50 demandés, 10 renvoyés');
select is(pg_temp.as_anon_count($$ select count(*) from public.search_nearby_restaurants(10.0, 20.0, 11) $$), 10::bigint, 'plafond : 11 demandés, 10 renvoyés');
select is(pg_temp.as_anon_count($$ select count(*) from public.search_nearby_restaurants(10.0, 20.0, 2147483647) $$), 10::bigint, 'plafond : valeur extrême, 10 renvoyés');
select is(pg_temp.as_anon_count($$ select count(*) from public.search_nearby_restaurants(10.0, 20.0) $$), 10::bigint, 'taille par défaut : dix');
select is(pg_temp.as_anon_count($$ select count(*) from public.search_nearby_restaurants(10.0, 20.0, null) $$), 10::bigint, 'taille nulle : dix');
select is(pg_temp.as_anon_count($$ select count(*) from public.search_nearby_restaurants(10.0, 20.0, 0) $$), 1::bigint, 'taille zéro : un (jamais moins d''un)');
select is(pg_temp.as_anon_count($$ select count(*) from public.search_nearby_restaurants(10.0, 20.0, -5) $$), 1::bigint, 'taille négative : un');
select is(pg_temp.as_anon_count($$ select count(*) from public.search_nearby_restaurants(10.0, 20.0, 3) $$), 3::bigint, 'taille de trois respectée');
select is(pg_temp.as_anon_count($$ select count(*) from public.search_restaurants(p_country_id => (select id from public.countries where iso2 = 'CI'), p_limit => 500) $$), 10::bigint, 'plafond de dix aussi pour search_restaurants');

-- Entrées invalides : refusées par la base elle-même (le serveur applicatif les refuse aussi).
select throws_ok($$ select * from public.search_nearby_restaurants(91, 10) $$, '22023', null, 'latitude hors bornes refusée');
select throws_ok($$ select * from public.search_nearby_restaurants(10, 181) $$, '22023', null, 'longitude hors bornes refusée');
select throws_ok($$ select * from public.search_nearby_restaurants(null, 10) $$, '22023', null, 'latitude nulle refusée');
select throws_ok($$ select * from public.search_nearby_restaurants('NaN'::double precision, 10) $$, '22023', null, 'latitude NaN refusée');
select throws_ok($$ select * from public.search_nearby_restaurants(10, 'Infinity'::double precision) $$, '22023', null, 'longitude infinie refusée');
select throws_ok($$ select * from public.search_nearby_restaurants(10, 10, 10, 5.0, null) $$, '22023', null, 'curseur incomplet (distance sans identifiant) refusé');
select throws_ok($$ select * from public.search_nearby_restaurants(10, 10, 10, null, gen_random_uuid()) $$, '22023', null, 'curseur incomplet (identifiant sans distance) refusé');
select throws_ok($$ select * from public.search_nearby_restaurants(10, 10, 10, -1.0, gen_random_uuid()) $$, '22023', null, 'distance de curseur négative refusée');
select throws_ok($$ select * from public.search_nearby_restaurants(10, 10, 10, 'NaN'::double precision, gen_random_uuid()) $$, '22023', null, 'distance de curseur NaN refusée');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Curseur : aucun doublon, aucune omission (égalités de distance comprises)
-- ---------------------------------------------------------------------------------------------------------
create temp table expected_near on commit drop as
  select array_agg(r.id order by r.location operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(10.0, 45.0), 4326)::extensions.geography, r.id) as ids
  from private.searchable_restaurants as r where r.name not like 'Foule%';
create temp table walks on commit drop as
  select 1 as size, pg_temp.walk_nearby(45.0, 10.0, 1) as ids
  union all select 2, pg_temp.walk_nearby(45.0, 10.0, 2)
  union all select 3, pg_temp.walk_nearby(45.0, 10.0, 3)
  union all select 10, pg_temp.walk_nearby(45.0, 10.0, 10)
  -- Distance du curseur DÉGRADÉE (un dix-milliardième de moins ou de plus : ce que fait le JSON de l'API) : la base relit la distance exacte.
  union all select 31, pg_temp.walk_nearby(45.0, 10.0, 3, 1.0000000000001)
  union all select 32, pg_temp.walk_nearby(45.0, 10.0, 3, 0.9999999999999);
-- Les neuf premiers restaurants rencontrés sont les éligibles de O ; la « foule » (quinze restaurants à plus de 4 000 km) vient ensuite.
select is((select array_length(ids, 1) from walks where size = 1), 24, 'curseur, pages de 1 : tous les restaurants éligibles rencontrés (24)');
select is((select array_length(ids, 1) from walks where size = 3), 24, 'curseur, pages de 3 : tous les restaurants éligibles rencontrés (24)');
select is(
  (select ids[1:9] from walks where size = 1), (select ids from expected_near),
  'curseur, pages de 1 : l''ordre est EXACTEMENT celui de (distance, identifiant), égalité E7/E8 comprise'
);
select is((select ids[1:9] from walks where size = 2), (select ids from expected_near), 'curseur, pages de 2 : même ordre exact (une page coupe la paire à égalité)');
select is((select ids[1:9] from walks where size = 3), (select ids from expected_near), 'curseur, pages de 3 : même ordre exact');
select is((select ids from walks where size = 10), (select ids from walks where size = 1), 'curseur, pages de 10 : même suite complète que pages de 1');
select is((select ids from walks where size = 31), (select ids from walks where size = 1), 'curseur à distance arrondie vers le HAUT : la base relit la distance exacte, même suite, aucun doublon ni omission');
select is((select ids from walks where size = 32), (select ids from walks where size = 1), 'curseur à distance arrondie vers le BAS : même suite, aucun doublon ni omission');
select is((select count(distinct x)::int from walks, unnest(ids) as x where size = 1), 24, 'curseur, pages de 1 : aucun doublon');
select is((select count(distinct x)::int from walks, unnest(ids) as x where size = 3), 24, 'curseur, pages de 3 : aucun doublon');

-- ---------------------------------------------------------------------------------------------------------
-- 5. search_restaurants : nom (sans accent ni majuscule), pays, zone, quartier
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.names(p_query text default null, p_country uuid default null, p_area uuid default null, p_neighborhood text default null,
                              p_lat double precision default null, p_lng double precision default null) returns text
language plpgsql as $$
declare v_names text;
begin
  execute 'set local role anon';
  -- Un nom seul est refusé par la base : sans zone ni position, la recherche porte sur le Sénégal.
  select coalesce(string_agg(r.name, ' | ' order by r.rn), '') into v_names from (
    select s.name, row_number() over () as rn
    from public.search_restaurants(
      p_query,
      case when p_country is null and p_area is null and p_lat is null then (select c.id from public.countries as c where c.iso2 = 'SN') else p_country end,
      p_area, p_neighborhood, p_lat, p_lng) as s
  ) as r;
  execute 'reset role';
  return v_names;
end;
$$;

select is(pg_temp.names('cafe'), 'Alpha Café', 'nom : « cafe » trouve « Café » (sans accent)');
select is(pg_temp.names('CAFÉ'), 'Alpha Café', 'nom : majuscules et accent');
select is(pg_temp.names('echo delice'), 'Écho Délice', 'nom : accents sur plusieurs mots');
select is(pg_temp.names('  chez  '), 'Foxtrot Chez Awa', 'nom : espaces autour ignorés, sous-chaîne');
select is(pg_temp.names('100%'), 'Charlie 100% Bon', 'nom : « % » est un caractère ordinaire, pas un joker');
select is(pg_temp.names('%%%'), '', 'nom : « %%% » ne trouve RIEN (jamais toute la liste)');
select is(pg_temp.names('___'), '', 'nom : « ___ » ne trouve RIEN (« _ » n''est pas un joker)');
select is(pg_temp.names('ab' || chr(92)), '', 'nom : une barre oblique inverse est un caractère ordinaire');
select is(pg_temp.names('cachée'), '', 'nom : les restaurants non éligibles ne sortent jamais, même par leur nom');
select is(pg_temp.names('Cachee Brouillon'), '', 'nom : un brouillon ne sort pas');
select is(pg_temp.names('zzzxqy'), '', 'nom : aucun résultat est une liste vide');
select throws_ok($$ select * from public.search_restaurants('ab') $$, '22023', null, 'nom de moins de trois caractères refusé');
select throws_ok($$ select * from public.search_restaurants() $$, '22023', null, 'aucun critère : refusé (jamais la liste complète)');
select throws_ok($$ select * from public.search_restaurants('chez') $$, '22023', null, 'un nom SEUL (ni zone ni position) est refusé : il obligerait à trier des dizaines de milliers de restaurants');
select throws_ok($$ select * from public.search_restaurants(p_neighborhood => 'Plateau', p_country_id => (select id from public.countries where iso2 = 'SN')) $$, '22023', null, 'quartier sans zone refusé');
select throws_ok($$ select * from public.search_restaurants('chez', null, null, null, 10.0, null) $$, '22023', null, 'latitude sans longitude refusée');
select throws_ok($$ select * from public.search_restaurants('chez', null, null, null, null, null, 10, 5.0, null, null) $$, '22023', null, 'curseur sans identifiant refusé');
select throws_ok($$ select * from public.search_restaurants('chez', null, null, null, 10.0, 10.0, 10, null, 'Nom', gen_random_uuid()) $$, '22023', null, 'curseur par nom refusé quand le classement est par distance');
select throws_ok($$ select * from public.search_restaurants('chez', null, null, null, null, null, 10, 5.0, null, gen_random_uuid()) $$, '22023', null, 'curseur par distance refusé quand le classement est par nom');

select is(pg_temp.names('zulu', p_country => (select id from public.countries where iso2 = 'SN')), '', 'pays : un restaurant d''un autre pays ne sort pas dans ce pays');
select is(pg_temp.names(p_country => (select id from public.countries where iso2 = 'ML')), 'Zulu Bamako', 'pays : un pays ne montre que ses propres restaurants');
select is(pg_temp.names(p_area => 'b0000000-0000-0000-0000-000000000002'), 'Delta Maquis | Écho Délice | Golf Tie Deux | Golf Tie Un', 'zone : une région (colonne region_id)');
select is(pg_temp.names(p_area => 'b0000000-0000-0000-0000-0000000000a1'), 'Alpha Café | Bravo Grill | Foxtrot Chez Awa', 'zone : une ville (colonne locality_id)');
select is(pg_temp.names(p_area => 'b0000000-0000-0000-0000-0000000000a1', p_neighborhood => 'plateau'), 'Alpha Café | Foxtrot Chez Awa', 'zone et quartier : sans majuscule');
select is(pg_temp.names(p_area => 'b0000000-0000-0000-0000-0000000000a1', p_neighborhood => 'medina'), 'Bravo Grill', 'zone et quartier : sans accent');
select is(pg_temp.names(p_area => 'b0000000-0000-0000-0000-0000000000a1', p_neighborhood => 'inconnu'), '', 'zone et quartier inconnu : aucun résultat');
select is(pg_temp.names('chez', p_area => 'b0000000-0000-0000-0000-0000000000a1'), 'Foxtrot Chez Awa', 'nom et zone combinés');
select is(pg_temp.names('chez', p_area => 'b0000000-0000-0000-0000-000000000002'), '', 'nom et zone : aucun restaurant de ce nom dans cette zone');
select is(pg_temp.names(p_area => 'b0000000-0000-0000-0000-0000000000a1', p_lat => 45.0, p_lng => 10.0), 'Alpha Café | Bravo Grill | Foxtrot Chez Awa', 'zone avec point de départ : classée par distance (E1, E2, E6)');
select is(
  pg_temp.as_anon_count($$ select count(*) from public.search_restaurants(p_country_id => (select id from public.countries where iso2 = 'SN'), p_latitude => 45.0, p_longitude => 10.0) where distance_m is null $$), 0::bigint,
  'avec un point de départ, la distance est renseignée'
);
select is(
  pg_temp.as_anon_count($$ select count(*) from public.search_restaurants(p_country_id => (select id from public.countries where iso2 = 'SN')) where distance_m is not null $$), 0::bigint,
  'sans point de départ, la distance est nulle (jamais inventée)'
);

-- Curseur de search_restaurants : par nom puis par distance, sans doublon ni omission.
create temp table walks2 on commit drop as
  select 'nom1' as kind, pg_temp.walk_search((select id from public.countries where iso2 = 'SN'), 1) as ids
  union all select 'nom4', pg_temp.walk_search((select id from public.countries where iso2 = 'SN'), 4)
  union all select 'dist1', pg_temp.walk_search((select id from public.countries where iso2 = 'SN'), 1, 45.0, 10.0)
  union all select 'dist3', pg_temp.walk_search((select id from public.countries where iso2 = 'SN'), 3, 45.0, 10.0)
  -- Nom + position : 15 restaurants « Foule » autour de (10 ; 20). Pages de 10 : la première est PLEINE (temps A, lecture des plus proches),
  -- la seconde n'a que 5 lignes (temps B, filtre puis tri) ; pages de 3 : mélange des deux ; les deux marches donnent la même suite.
  union all select 'foule10', pg_temp.walk_search(null, 10, 10.0, 20.0, 'foule')
  union all select 'dist3p', pg_temp.walk_search((select id from public.countries where iso2 = 'SN'), 3, 45.0, 10.0, null, 1.0000000000001)
  union all select 'foule3', pg_temp.walk_search(null, 3, 10.0, 20.0, 'foule')
  union all select 'foule1', pg_temp.walk_search(null, 1, 10.0, 20.0, 'foule');
select is((select array_length(ids, 1) from walks2 where kind = 'nom1'), 8, 'par nom, pages de 1 : les 8 restaurants éligibles du pays rencontrés');
select is((select ids from walks2 where kind = 'nom4'), (select ids from walks2 where kind = 'nom1'), 'par nom : pages de 4 et pages de 1 donnent la même suite');
select is((select count(distinct x)::int from walks2, unnest(ids) as x where kind = 'nom1'), 8, 'par nom : aucun doublon');
select is(
  (select ids from walks2 where kind = 'nom1'),
  (select array_agg(r.id order by r.name, r.id) from private.searchable_restaurants as r where r.country_id = (select id from public.countries where iso2 = 'SN')),
  'par nom : ordre exact (nom, identifiant)'
);
select is((select ids from walks2 where kind = 'dist3'), (select ids from walks2 where kind = 'dist1'), 'par distance : pages de 3 et pages de 1 donnent la même suite');
select is((select ids from walks2 where kind = 'dist3p'), (select ids from walks2 where kind = 'dist1'), 'par distance, distance du curseur dégradée : même suite (distance exacte relue)');
select is((select ids[1:8] from walks2 where kind = 'dist1'),
  (select array_agg(id order by n) from ids where n in (1, 2, 3, 4, 5, 6, 7, 8)), 'par distance : ordre exact E1 à E8 (égalité E7/E8 par identifiant)');
select is((select count(distinct x)::int from walks2, unnest(ids) as x where kind = 'dist1'), 8, 'par distance : aucun doublon');
select is((select array_length(ids, 1) from walks2 where kind = 'foule10'), 15, 'nom + position, pages de 10 (temps A puis temps B) : les 15 restaurants rencontrés');
select is((select ids from walks2 where kind = 'foule3'), (select ids from walks2 where kind = 'foule10'), 'nom + position : pages de 3 et pages de 10 donnent la même suite');
select is((select ids from walks2 where kind = 'foule1'), (select ids from walks2 where kind = 'foule10'), 'nom + position : pages de 1 et pages de 10 donnent la même suite');
select is((select count(distinct x)::int from walks2, unnest(ids) as x where kind = 'foule10'), 15, 'nom + position : aucun doublon');
select is(
  (select ids from walks2 where kind = 'foule10'),
  (select array_agg(r.id order by r.location operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(20.0, 10.0), 4326)::extensions.geography, r.id)
   from private.searchable_restaurants as r where r.name_search like '%foule%'),
  'nom + position : ordre exact (distance, identifiant)'
);

-- ---------------------------------------------------------------------------------------------------------
-- 5 bis. Régression (trouvée par la mesure sur un million de restaurants) : l'index du nom appelle private.search_normalize pour le
-- rôle qui ÉCRIT. Sans le droit d'exécution, le propriétaire ne pouvait plus renommer son restaurant visible.
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.try_as(p_role text, p_sql text) returns text language plpgsql as $$
declare v_out text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    v_out := 'ok';
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  execute 'reset role';
  return v_out;
end;
$$;
select is(
  pg_temp.try_as('authenticated', $$ update public.restaurants set name = 'Alpha Renommé' where id = '50000000-0000-0000-0000-000000000001' $$),
  'ok', 'le propriétaire peut renommer son restaurant VISIBLE (maintenance de l''index du nom)'
);
select is((select name from public.restaurants where id = '50000000-0000-0000-0000-000000000001'), 'Alpha Renommé', 'le nouveau nom est enregistré');
select is(
  pg_temp.try_as('service_role', $$ update public.restaurants set neighborhood = 'Médina' where id = '50000000-0000-0000-0000-000000000003' $$),
  'ok', 'le serveur (service_role) peut modifier un restaurant visible'
);
select is(pg_temp.names('renomme'), 'Alpha Renommé', 'la recherche par nom trouve le nouveau nom (l''index est à jour)');
select is(pg_temp.names('alpha cafe'), '', 'l''ancien nom ne trouve plus rien');
update public.restaurants set name = 'Alpha Café' where id = '50000000-0000-0000-0000-000000000001';

-- ---------------------------------------------------------------------------------------------------------
-- 6. Index : le parcours par l'index est possible (pas de tri complet de la table)
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.plan_of(p_sql text) returns text language plpgsql as $$
declare v_plan text;
begin
  execute 'explain (format json) ' || p_sql into v_plan;
  return v_plan;
end;
$$;
set local enable_seqscan = off;
set local enable_sort = off;
select alike(
  pg_temp.plan_of($q$
    select r.id from public.restaurants as r where r.is_publicly_visible
    order by r.location operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(10.0, 45.0), 4326)::extensions.geography, r.id limit 10
  $q$),
  '%restaurants_location_visible_gist_idx%', 'plan de la proximité : l''index GiST partiel restaurants_location_visible_gist_idx est utilisé (tri par l''opérateur de distance)'
);
select unalike(
  pg_temp.plan_of($q$
    select r.id from public.restaurants as r where r.is_publicly_visible
    order by r.location operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(10.0, 45.0), 4326)::extensions.geography, r.id limit 10
  $q$),
  '%Seq Scan%', 'plan de la proximité : aucun parcours séquentiel de la table des restaurants'
);
select alike(
  pg_temp.plan_of($q$
    select r.id from public.restaurants as r where r.is_publicly_visible
    order by r.location operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint(10.0, 45.0), 4326)::extensions.geography, r.id limit 10
  $q$),
  '%Incremental Sort%', 'plan de la proximité : tri incrémental sur (distance, identifiant), la distance étant déjà ordonnée par l''index'
);
select alike(
  pg_temp.plan_of($q$ select r.id from public.restaurants as r where r.is_publicly_visible order by r.name, r.id limit 10 $q$),
  '%restaurants_name_order_idx%', 'plan de l''ordre alphabétique : l''index (nom, identifiant) est utilisé'
);
reset enable_sort;
-- Index de trigrammes : sur une table de quarante lignes, n'importe quel index partiel peut servir un parcours par bitmap ; son usage réel
-- (index trigramme du nom normalisé, « Bitmap Index Scan ») est capturé sur un million de lignes par scripts/perf/measure-search.mjs
-- (plan « nom_rare_pays », docs/scalability.md section 14). Sa définition (GIN, gin_trgm_ops, partiel) est vérifiée plus haut.
reset enable_seqscan;

select * from finish();

rollback;
