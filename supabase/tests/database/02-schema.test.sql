-- Structure du socle : extensions, schéma privé, types énumérés, tables, colonnes, clés et index.
-- Vérifie l'état RÉEL de la base reconstruite par « supabase db reset » (reproductibilité : toute migration
-- doit avoir produit ce que ce test attend).
begin;

select plan(59);

-- Extensions et schémas.
select has_extension('extensions', 'postgis', 'PostGIS est installé dans le schéma extensions');
select has_extension('extensions', 'pgcrypto', 'pgcrypto est installé dans le schéma extensions');
select has_extension('extensions', 'citext', 'citext est installé dans le schéma extensions');
select has_extension('extensions', 'pg_trgm', 'pg_trgm est installé dans le schéma extensions');
select has_schema('private', 'le schéma privé existe');
select has_function('private', 'set_updated_at', 'la fonction set_updated_at() existe dans le schéma privé');
select has_function('private', 'assert_valid_timezone', 'le contrôle de fuseau IANA existe dans le schéma privé');

-- Types énumérés du périmètre.
select enum_has_labels('public', 'app_role', array['visitor', 'restaurateur', 'admin', 'superadmin'], 'app_role');
select enum_has_labels('public', 'economic_zone', array['uemoa', 'cemac', 'other'], 'economic_zone');
select enum_has_labels('public', 'phone_policy', array['required', 'optional'], 'phone_policy');
select enum_has_labels(
  'public', 'payment_method',
  array['wave', 'orange_money', 'mtn_momo', 'other_mobile_money', 'card'], 'payment_method'
);
select enum_has_labels(
  'public', 'hierarchy_level',
  array['region', 'department', 'arrondissement', 'commune', 'locality'], 'hierarchy_level'
);

-- Existence des tables.
select has_table('public', 'profiles', 'la table profiles existe');
select has_table('public', 'user_roles', 'la table user_roles existe');
select has_table('public', 'permissions', 'la table permissions existe');
select has_table('public', 'role_permissions', 'la table role_permissions existe');
select has_table('public', 'user_permissions', 'la table user_permissions existe');
select has_table('public', 'currencies', 'la table currencies existe');
select has_table('public', 'countries', 'la table countries existe');
select has_table('public', 'country_admin_levels', 'la table country_admin_levels existe');
select has_table('public', 'country_payment_methods', 'la table country_payment_methods existe');
select has_table('public', 'administrative_regions', 'la table administrative_regions existe');

-- profiles : EXACTEMENT les champs du formulaire d'inscription (plus langue, état et horodatage). Ni mot de
-- passe, ni confirmation de mot de passe.
select columns_are(
  'public', 'profiles',
  array['id', 'full_name', 'email', 'phone', 'preferred_locale', 'is_active', 'created_at', 'updated_at'],
  'profiles : colonnes exactes (aucun mot de passe stocké)'
);
select col_not_null('public', 'profiles', 'full_name', 'profiles.full_name est obligatoire');
select col_not_null('public', 'profiles', 'email', 'profiles.email est obligatoire');
select col_is_null('public', 'profiles', 'phone', 'profiles.phone est facultatif');
select col_type_is('public', 'profiles', 'email', 'extensions', 'citext', 'profiles.email est de type citext');
select col_is_pk('public', 'profiles', 'id', 'profiles.id est la clé primaire');
select fk_ok(
  'public', 'profiles', 'id', 'auth', 'users', 'id', 'profiles.id référence auth.users(id)'
);
select col_has_default('public', 'profiles', 'preferred_locale', 'preferred_locale a une valeur par défaut');

-- Rôles et permissions.
select columns_are(
  'public', 'user_roles', array['user_id', 'role', 'granted_by', 'granted_at'], 'user_roles : colonnes exactes'
);
select col_type_is('public', 'user_roles', 'role', 'public', 'app_role', 'user_roles.role est de type app_role');
select columns_are(
  'public', 'permissions', array['code', 'description', 'is_reserved', 'created_at'], 'permissions : colonnes exactes'
);
select col_is_pk('public', 'permissions', 'code', 'permissions.code est la clé primaire (unique)');
select columns_are(
  'public', 'role_permissions', array['role', 'permission_code'], 'role_permissions : colonnes exactes'
);
select columns_are(
  'public', 'user_permissions', array['user_id', 'permission_code', 'granted_by', 'granted_at'],
  'user_permissions : colonnes exactes'
);
select fk_ok('public', 'user_roles', 'user_id', 'public', 'profiles', 'id', 'user_roles.user_id référence profiles');
select fk_ok(
  'public', 'user_permissions', 'permission_code', 'public', 'permissions', 'code',
  'user_permissions.permission_code référence permissions'
);

-- Pays et devises.
select columns_are(
  'public', 'currencies', array['code', 'name', 'decimals', 'created_at', 'updated_at'], 'currencies : colonnes exactes'
);
select columns_are(
  'public', 'countries',
  array[
    'id', 'iso2', 'iso3', 'names', 'dial_code', 'currency_code', 'default_timezone', 'default_locale',
    'phone_policy', 'is_active', 'economic_zone', 'created_at', 'updated_at',
    'bbox_west', 'bbox_south', 'bbox_east', 'bbox_north'
  ],
  'countries : colonnes exactes'
);
select col_type_is('public', 'countries', 'names', 'jsonb', 'countries.names est de type jsonb');
select fk_ok('public', 'countries', 'currency_code', 'public', 'currencies', 'code', 'countries.currency_code référence currencies');
select col_is_unique('public', 'countries', 'iso2', 'countries.iso2 est unique');
select col_is_unique('public', 'countries', 'iso3', 'countries.iso3 est unique');
select columns_are(
  'public', 'country_admin_levels',
  array['id', 'country_id', 'depth', 'code', 'labels', 'hierarchy_level', 'is_required', 'created_at', 'updated_at'],
  'country_admin_levels : colonnes exactes'
);
select columns_are(
  'public', 'country_payment_methods',
  array['country_id', 'method', 'is_active', 'created_at', 'updated_at'],
  'country_payment_methods : colonnes exactes'
);

-- Subdivisions : hiérarchie auto-référencée.
select columns_are(
  'public', 'administrative_regions',
  array[
    'id', 'country_id', 'parent_id', 'level_id', 'code', 'name', 'translations', 'source', 'data_version',
    'centroid', 'is_active', 'created_at', 'updated_at'
  ],
  'administrative_regions : colonnes exactes'
);
select col_type_is('public', 'administrative_regions', 'centroid', 'extensions.geography(Point,4326)', 'le centroïde est de type geography(Point, 4326)');
select fk_ok(
  'public', 'administrative_regions', array['country_id', 'parent_id'],
  'public', 'administrative_regions', array['country_id', 'id'],
  'le parent est référencé avec le pays (même pays obligatoire)'
);
select fk_ok(
  'public', 'administrative_regions', array['country_id', 'level_id'],
  'public', 'country_admin_levels', array['country_id', 'id'],
  'le niveau est référencé avec le pays (même pays obligatoire)'
);

-- Index exigés.
select has_index(
  'public', 'administrative_regions', 'administrative_regions_country_parent_level_idx',
  array['country_id', 'parent_id', 'level_id'], 'index sur (country_id, parent_id, level_id)'
);
select has_index(
  'public', 'administrative_regions', 'administrative_regions_name_trgm_idx', 'name',
  'index sur le nom'
);
select is(
  (select am.amname from pg_class c join pg_am am on am.oid = c.relam
   where c.oid = 'public.administrative_regions_name_trgm_idx'::regclass),
  'gin',
  'l''index sur le nom est un index GIN (trigrammes)'
);
select is(
  (select pg_get_indexdef('public.administrative_regions_name_trgm_idx'::regclass) like '%gin_trgm_ops%'),
  true,
  'l''index sur le nom utilise les trigrammes (gin_trgm_ops)'
);

-- Déclencheurs d'horodatage.
select has_trigger('public', 'profiles', 'profiles_set_updated_at', 'profiles : updated_at est tenu par déclencheur');
select has_trigger('public', 'countries', 'countries_set_updated_at', 'countries : updated_at est tenu par déclencheur');
select has_trigger('public', 'administrative_regions', 'administrative_regions_set_updated_at', 'administrative_regions : updated_at est tenu par déclencheur');

-- Les fonctions d'aide sont définies avec un chemin de recherche vide.
select is(
  (
    select count(*)::int
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
  ),
  0,
  'toute fonction du schéma privé fixe un search_path vide'
);
-- Règle de sécurité permanente : toute fonction SECURITY DEFINER (schémas public et private) fixe un chemin de
-- recherche vide. Ce test garde la règle pour les fonctions des prochaines phases.
select is(
  (
    select count(*)::int
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prosecdef
      and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
  ),
  0,
  'toute fonction SECURITY DEFINER (public et private) fixe un search_path vide'
);

select * from finish();

rollback;
