-- Restaurants : structure, contraintes (GPS, slug, textes, téléphone, fuseau), localisation administrative,
-- valeurs déduites par la base, et gardes contre les écritures d'un client.
begin;

select plan(89);

-- Départ « sans géographie » (état d'avant le prompt 13) : les graines chargent désormais les subdivisions et les niveaux
-- du pays pilote (Sénégal), dont trois niveaux obligatoires. Ce test crée ses propres restaurants (et, selon le cas, ses propres
-- niveaux) dans ce pays : il repart d'une base sans géographie, comme avant. Le retrait reste local à la transaction (annulée à la
-- fin) ; les gâchettes ordinaires sont suspendues le temps du retrait (clés étrangères entre subdivisions).
set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');
set local session_replication_role = origin;

-- Propriétaire et pays (le Sénégal est chargé par les données de départ).
-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'proprio@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'autre@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'Awa Proprio', 'proprio@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'Autre Proprio', 'autre@exemple.test');

-- ---------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------
select has_table('public', 'restaurants', 'la table restaurants existe');
select columns_are(
  'public', 'restaurants',
  array[
    'id', 'owner_id', 'slug', 'name', 'description', 'country_id', 'region_id', 'department_id',
    'arrondissement_id', 'commune_id', 'locality_id', 'neighborhood', 'manual_locality',
    'manual_locality_flagged_at', 'manual_locality_reviewed_at', 'phone_country_code', 'phone_number',
    'latitude', 'longitude', 'location', 'status', 'is_publicly_visible', 'timezone', 'published_at',
    'archived_at', 'created_at', 'updated_at',
    'deactivated_by_admin_at', 'reviewed_at', 'description_reviewed_at', 'description_hidden_at', 'primary_locale'
  ],
  'restaurants : colonnes exactes'
);
select col_type_is('public', 'restaurants', 'location', 'extensions.geography(Point,4326)', 'location est un geography(Point, 4326)');
select col_type_is('public', 'restaurants', 'status', 'public', 'restaurant_status', 'status est de type restaurant_status');
select col_not_null('public', 'restaurants', 'owner_id', 'owner_id est obligatoire');
select col_not_null('public', 'restaurants', 'neighborhood', 'le quartier est obligatoire');
select col_is_unique('public', 'restaurants', 'slug', 'slug est unique');
select enum_has_labels(
  'public', 'restaurant_status',
  array['draft', 'pending_payment', 'active', 'inactive', 'suspended', 'archived'],
  'restaurant_status : les six statuts demandés'
);
select fk_ok('public', 'restaurants', 'owner_id', 'public', 'profiles', 'id', 'owner_id référence profiles');
select fk_ok('public', 'restaurants', 'region_id', 'public', 'administrative_regions', 'id', 'region_id référence administrative_regions');
select fk_ok('public', 'restaurants', 'locality_id', 'public', 'administrative_regions', 'id', 'locality_id référence administrative_regions');

-- Index exigés.
select is(
  (select am.amname from pg_class c join pg_am am on am.oid = c.relam where c.oid = 'public.restaurants_location_visible_gist_idx'::regclass),
  'gist',
  'index de proximité : GiST'
);
select alike(
  pg_get_indexdef('public.restaurants_location_visible_gist_idx'::regclass),
  '%WHERE is_publicly_visible%',
  'l''index GiST est partiel : WHERE is_publicly_visible'
);
select has_index('public', 'restaurants', 'restaurants_country_region_commune_idx', array['country_id', 'region_id', 'commune_id'], 'index sur (country_id, région, commune)');
select alike(
  pg_get_indexdef('public.restaurants_name_search_trgm_idx'::regclass), '%gin_trgm_ops%', 'index trigramme sur le nom (normalisé : minuscules et sans accents)'
);
select has_index('public', 'restaurants', 'restaurants_owner_id_idx', 'owner_id', 'index sur owner_id');
select ok(
  exists (
    select 1 from pg_index i where i.indrelid = 'public.restaurants'::regclass and i.indisunique
      and pg_get_indexdef(i.indexrelid) like '%(slug)%'
  ),
  'index unique sur slug'
);

-- ---------------------------------------------------------------------------------------------------------
-- Création, valeurs par défaut et valeurs déduites
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
     select '40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'chez-awa', 'Chez Awa',
            c.id, 'Plateau', '221', '771234567', 14.6928, -17.4467
     from public.countries c where c.iso2 = 'SN' $$,
  'un restaurant valide est créé'
);
select is(
  (select status::text || '/' || is_publicly_visible::text from public.restaurants where slug = 'chez-awa'),
  'draft/false',
  'valeurs par défaut : brouillon, non visible'
);
select is(
  (select timezone from public.restaurants where slug = 'chez-awa'),
  'Africa/Dakar',
  'le fuseau horaire par défaut est celui du pays'
);
select is(
  (select round(extensions.st_x(location::extensions.geometry)::numeric, 4)::text || ',' || round(extensions.st_y(location::extensions.geometry)::numeric, 4)::text
   from public.restaurants where slug = 'chez-awa'),
  '-17.4467,14.6928',
  'location est déduit des coordonnées (longitude, latitude)'
);
select is(
  (select extensions.st_srid(location::extensions.geometry) from public.restaurants where slug = 'chez-awa'),
  4326,
  'location est en WGS 84 (SRID 4326)'
);
select throws_ok(
  $$ update public.restaurants set location = null where slug = 'chez-awa' $$,
  '428C9', null, 'location est générée : elle ne s''écrit pas'
);
select is(
  (select published_at is null and archived_at is null and manual_locality_flagged_at is null from public.restaurants where slug = 'chez-awa'),
  true,
  'ni publié, ni archivé, ni signalé à la création'
);

-- Un fuseau propre au restaurant est accepté, un fuseau inconnu est refusé.
select lives_ok(
  $$ update public.restaurants set timezone = 'Africa/Lagos' where slug = 'chez-awa' $$,
  'un fuseau IANA propre au restaurant est accepté'
);
select throws_ok(
  $$ update public.restaurants set timezone = 'Africa/Atlantide' where slug = 'chez-awa' $$,
  '22023', null, 'un fuseau horaire inexistant est refusé'
);

-- ---------------------------------------------------------------------------------------------------------
-- Contraintes GPS
-- ---------------------------------------------------------------------------------------------------------
select throws_ok(
  $$ update public.restaurants set latitude = 90.000001 where slug = 'chez-awa' $$,
  '23514', null, 'latitude supérieure à 90 refusée'
);
select throws_ok(
  $$ update public.restaurants set latitude = -90.000001 where slug = 'chez-awa' $$,
  '23514', null, 'latitude inférieure à -90 refusée'
);
select throws_ok(
  $$ update public.restaurants set longitude = 180.000001 where slug = 'chez-awa' $$,
  '23514', null, 'longitude supérieure à 180 refusée'
);
select throws_ok(
  $$ update public.restaurants set longitude = -180.000001 where slug = 'chez-awa' $$,
  '23514', null, 'longitude inférieure à -180 refusée'
);
select throws_ok(
  $$ update public.restaurants set latitude = 'NaN' where slug = 'chez-awa' $$,
  '23514', null, 'une latitude NaN est refusée'
);
select lives_ok(
  $$ update public.restaurants set latitude = 90, longitude = 180 where slug = 'chez-awa' $$,
  'les bornes exactes (90 et 180) sont acceptées'
);
select lives_ok(
  $$ update public.restaurants set latitude = -90, longitude = -180 where slug = 'chez-awa' $$,
  'les bornes exactes (-90 et -180) sont acceptées'
);
select throws_ok(
  $$ update public.restaurants set latitude = null where slug = 'chez-awa' $$,
  '23502', null, 'la latitude est obligatoire'
);
select lives_ok(
  $$ update public.restaurants set latitude = 14.6928, longitude = -17.4467 where slug = 'chez-awa' $$,
  'retour à des coordonnées de Dakar'
);

-- ---------------------------------------------------------------------------------------------------------
-- Slug, nom, textes
-- ---------------------------------------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.restaurants (owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
     select '00000000-0000-0000-0000-0000000000c1', 'chez-awa', 'Doublon', c.id, 'Plateau', '221', '771234567', 14.6, -17.4
     from public.countries c where c.iso2 = 'SN' $$,
  '23505', null, 'le slug est unique'
);
select throws_ok(
  $$ update public.restaurants set slug = 'Chez-Awa' where slug = 'chez-awa' $$,
  '23514', null, 'un slug avec des majuscules est refusé'
);
select throws_ok(
  $$ update public.restaurants set slug = 'chez awa' where slug = 'chez-awa' $$,
  '23514', null, 'un slug avec une espace est refusé'
);
select throws_ok(
  $$ update public.restaurants set slug = '-chez-awa' where slug = 'chez-awa' $$,
  '23514', null, 'un slug qui commence par un tiret est refusé'
);
select throws_ok(
  $$ update public.restaurants set slug = 'ab' where slug = 'chez-awa' $$,
  '23514', null, 'un slug de moins de 3 caractères est refusé'
);
select throws_ok(
  $$ update public.restaurants set name = '<b>Chez Awa</b>' where slug = 'chez-awa' $$,
  '23514', null, 'un nom avec du HTML est refusé'
);
select throws_ok(
  $$ update public.restaurants set name = '' where slug = 'chez-awa' $$,
  '23514', null, 'un nom vide est refusé'
);
select throws_ok(
  $$ update public.restaurants set description = 'Bienvenue <script>alert(1)</script>' where slug = 'chez-awa' $$,
  '23514', null, 'une description avec du HTML est refusée'
);
select lives_ok(
  $$ update public.restaurants set description = E'Cuisine sénégalaise.\nThiéboudienne le vendredi.' where slug = 'chez-awa' $$,
  'une description avec des sauts de ligne est acceptée'
);
select throws_ok(
  $$ update public.restaurants set description = repeat('x', 2001) where slug = 'chez-awa' $$,
  '23514', null, 'une description de plus de 2000 caractères est refusée'
);
select throws_ok(
  $$ update public.restaurants set neighborhood = '' where slug = 'chez-awa' $$,
  '23514', null, 'un quartier vide est refusé'
);

-- ---------------------------------------------------------------------------------------------------------
-- Téléphone et WhatsApp
-- ---------------------------------------------------------------------------------------------------------
select throws_ok(
  $$ update public.restaurants set phone_country_code = '+221' where slug = 'chez-awa' $$,
  '23514', null, 'un indicatif avec « + » est refusé'
);
select throws_ok(
  $$ update public.restaurants set phone_number = '77 123 45 67' where slug = 'chez-awa' $$,
  '23514', null, 'un numéro avec des espaces est refusé'
);
select throws_ok(
  $$ update public.restaurants set phone_number = '123' where slug = 'chez-awa' $$,
  '23514', null, 'un numéro trop court est refusé'
);
select throws_ok(
  $$ update public.restaurants set phone_number = '12345678901234' where slug = 'chez-awa' $$,
  '23514', null, 'un numéro qui dépasse 15 chiffres avec l''indicatif est refusé (E.164)'
);

-- ---------------------------------------------------------------------------------------------------------
-- Localisation administrative : niveaux, chaîne, niveaux obligatoires, saisie complémentaire
-- ---------------------------------------------------------------------------------------------------------
insert into public.country_admin_levels (id, country_id, depth, code, labels, hierarchy_level, is_required)
select v.id::uuid, c.id, v.depth, v.code, v.labels::jsonb, v.hl::public.hierarchy_level, v.req
from public.countries c,
  (values
    ('20000000-0000-0000-0000-0000000000a1', 1, 'region', '{"fr": "Région"}', 'region', true),
    ('20000000-0000-0000-0000-0000000000a2', 2, 'departement', '{"fr": "Département"}', 'department', true),
    ('20000000-0000-0000-0000-0000000000a3', 3, 'commune', '{"fr": "Commune"}', 'commune', false)
  ) as v (id, depth, code, labels, hl, req)
where c.iso2 = 'SN';
-- Un autre pays d'essai, avec son propre niveau « région ».
insert into public.currencies (code, name, decimals) values ('ZZX', 'Devise d''essai', 2);
insert into public.countries (id, iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
values ('10000000-0000-0000-0000-0000000000f1', 'ZE', 'ZEE', '{"fr":"E","en":"E","es":"E","pt":"E","ar":"E"}', '991', 'ZZX', 'Africa/Dakar', 'fr');
insert into public.country_admin_levels (id, country_id, depth, code, labels, hierarchy_level)
values ('20000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-0000000000f1', 1, 'region', '{"fr": "Région"}', 'region');

insert into public.administrative_regions (id, country_id, parent_id, level_id, name, source, data_version)
select v.id::uuid, c.id, v.parent::uuid, v.level::uuid, v.name, 'essai', 'v1'
from public.countries c,
  (values
    ('30000000-0000-0000-0000-0000000000a1', null, '20000000-0000-0000-0000-0000000000a1', 'Région Dakar'),
    ('30000000-0000-0000-0000-0000000000a2', '30000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a2', 'Département Dakar'),
    ('30000000-0000-0000-0000-0000000000a3', '30000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-0000000000a3', 'Commune Plateau'),
    ('30000000-0000-0000-0000-0000000000a4', null, '20000000-0000-0000-0000-0000000000a1', 'Région Thiès'),
    ('30000000-0000-0000-0000-0000000000a5', '30000000-0000-0000-0000-0000000000a4', '20000000-0000-0000-0000-0000000000a2', 'Département Thiès')
  ) as v (id, parent, level, name)
where c.iso2 = 'SN';
insert into public.administrative_regions (id, country_id, parent_id, level_id, name, source, data_version)
values ('30000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-0000000000f1', null, '20000000-0000-0000-0000-0000000000b1', 'Région étrangère', 'essai', 'v1');

select lives_ok(
  $$ update public.restaurants set region_id = '30000000-0000-0000-0000-0000000000a1',
       department_id = '30000000-0000-0000-0000-0000000000a2', commune_id = '30000000-0000-0000-0000-0000000000a3'
     where slug = 'chez-awa' $$,
  'une chaîne cohérente (région, département, commune) est acceptée'
);
select throws_ok(
  $$ update public.restaurants set region_id = '30000000-0000-0000-0000-0000000000a2' where slug = 'chez-awa' $$,
  '23514', null, 'une unité d''un autre niveau dans la colonne région est refusée'
);
select throws_ok(
  $$ update public.restaurants set region_id = '30000000-0000-0000-0000-0000000000b1' where slug = 'chez-awa' $$,
  '23503', null, 'une unité d''un autre pays est refusée'
);
select throws_ok(
  $$ update public.restaurants set region_id = '30000000-0000-0000-0000-0000000000a4' where slug = 'chez-awa' $$,
  '23514', null, 'une chaîne incohérente (département d''une autre région) est refusée'
);
select throws_ok(
  $$ update public.restaurants set locality_id = '30000000-0000-0000-0000-0000000000a3' where slug = 'chez-awa' $$,
  '23514', null, 'une commune dans la colonne ville ou village est refusée'
);
select throws_ok(
  $$ update public.restaurants set department_id = '30000000-0000-0000-0000-000000000099' where slug = 'chez-awa' $$,
  '23503', null, 'une unité inexistante est refusée'
);

-- Niveaux obligatoires : exigés à l'entrée en attente de paiement, pas en brouillon.
select lives_ok(
  $$ update public.restaurants set region_id = null, department_id = null, commune_id = null where slug = 'chez-awa' $$,
  'un brouillon peut être incomplet'
);
select throws_ok(
  $$ update public.restaurants set status = 'pending_payment' where slug = 'chez-awa' $$,
  '23514', null, 'les niveaux obligatoires du pays (région, département) sont exigés en attente de paiement'
);
select lives_ok(
  $$ update public.restaurants set status = 'pending_payment', region_id = '30000000-0000-0000-0000-0000000000a1',
       department_id = '30000000-0000-0000-0000-0000000000a2' where slug = 'chez-awa' $$,
  'la commune, facultative dans ce pays, n''est pas exigée'
);
select lives_ok(
  $$ update public.restaurants set status = 'draft' where slug = 'chez-awa' $$,
  'retour en brouillon'
);

-- Saisie contrôlée complémentaire : validée et signalée à la modération.
select lives_ok(
  $$ update public.restaurants set manual_locality = 'Keur Massar Nord' where slug = 'chez-awa' $$,
  'une localité saisie à la main est acceptée'
);
select isnt(
  (select manual_locality_flagged_at from public.restaurants where slug = 'chez-awa'),
  null,
  'elle est signalée à la modération (date posée par la base)'
);
select is(
  (select manual_locality_reviewed_at from public.restaurants where slug = 'chez-awa'),
  null,
  'et non encore examinée'
);
select throws_ok(
  $$ update public.restaurants set manual_locality = '<img src=x>' where slug = 'chez-awa' $$,
  '23514', null, 'une localité saisie avec du HTML est refusée'
);
select throws_ok(
  $$ update public.restaurants set manual_locality = 'X' where slug = 'chez-awa' $$,
  '23514', null, 'une localité d''un seul caractère est refusée'
);
select throws_ok(
  $$ update public.restaurants set locality_id = '30000000-0000-0000-0000-0000000000a3' where slug = 'chez-awa' $$,
  '23514', null, 'une localité saisie à la main et une localité de la base ne coexistent pas'
);
select lives_ok(
  $$ update public.restaurants set manual_locality = null where slug = 'chez-awa' $$,
  'effacer la localité saisie à la main est accepté'
);
select is(
  (select manual_locality_flagged_at is null from public.restaurants where slug = 'chez-awa'),
  true,
  'le signalement disparaît avec la saisie'
);

-- ---------------------------------------------------------------------------------------------------------
-- Publication, archivage, immutabilité du slug
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ update public.restaurants set slug = 'chez-awa-dakar' where slug = 'chez-awa' $$,
  'le slug peut changer tant que le restaurant n''est pas publié'
);
select lives_ok(
  $$ update public.restaurants set status = 'active', region_id = '30000000-0000-0000-0000-0000000000a1',
       department_id = '30000000-0000-0000-0000-0000000000a2' where slug = 'chez-awa-dakar' $$,
  'le restaurant est activé'
);
select isnt(
  (select published_at from public.restaurants where slug = 'chez-awa-dakar'),
  null,
  'la date de première publication est posée à l''activation'
);
select throws_ok(
  $$ update public.restaurants set slug = 'autre-slug' where slug = 'chez-awa-dakar' $$,
  '23514', null, 'le slug d''un restaurant publié ne change plus'
);
select lives_ok(
  $$ update public.restaurants set status = 'inactive' where slug = 'chez-awa-dakar' $$,
  'un restaurant publié puis désactivé garde sa date de publication'
);
select throws_ok(
  $$ update public.restaurants set slug = 'autre-slug' where slug = 'chez-awa-dakar' $$,
  '23514', null, 'le slug reste immuable même désactivé'
);
select lives_ok(
  $$ update public.restaurants set status = 'archived' where slug = 'chez-awa-dakar' $$,
  'le restaurant est archivé'
);
select isnt(
  (select archived_at from public.restaurants where slug = 'chez-awa-dakar'),
  null,
  'la date d''archivage est posée par la base'
);
select lives_ok(
  $$ update public.restaurants set status = 'inactive' where slug = 'chez-awa-dakar' $$,
  'le restaurant est restauré'
);
select is(
  (select archived_at is null from public.restaurants where slug = 'chez-awa-dakar'),
  true,
  'la date d''archivage est effacée à la restauration'
);
select cmp_ok(
  (select updated_at from public.restaurants where slug = 'chez-awa-dakar'), '>',
  (select created_at from public.restaurants where slug = 'chez-awa-dakar'),
  'updated_at avance à chaque modification'
);

-- ---------------------------------------------------------------------------------------------------------
-- Gardes contre un client (rôle authenticated) : brouillon seulement, colonnes réservées au serveur.
-- Les privilèges et la politique ci-dessous n'existent QUE dans cette transaction (annulée à la fin) : ils
-- simulent ce que le prompt 08 accordera, pour prouver que la base se défend déjà seule.
-- ---------------------------------------------------------------------------------------------------------
grant select, insert, update on public.restaurants to authenticated;
-- Lecture des pays : le formulaire de création les lit (droit accordé avec les politiques, prompt 08).
grant select on public.countries to authenticated;
create policy zz_pays on public.countries for select to authenticated using (true);
create policy zz_ouvert on public.restaurants for all to authenticated using (true) with check (true);
-- Phase 8 : le client est désormais un propriétaire IDENTIFIÉ (jeton de l'utilisateur c2). Sans identité, la base
-- refuse la modification d'une fiche (private.can_edit_restaurant) : le scénario d'origine simulait un client
-- anonyme qui n'existe plus. Toutes les assertions ci-dessous sont inchangées.
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000c2", "role": "authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$ insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
     select '40000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000c2', 'chez-moussa', 'Chez Moussa',
            c.id, 'Médina', '221', '781234567', 14.69, -17.44
     from public.countries c where c.iso2 = 'SN' $$,
  'un client crée un restaurant en brouillon'
);
select throws_ok(
  $$ insert into public.restaurants (owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude, status)
     select '00000000-0000-0000-0000-0000000000c2', 'chez-triche', 'Chez Triche', c.id, 'Médina', '221', '781234567', 14.69, -17.44, 'active'
     from public.countries c where c.iso2 = 'SN' $$,
  '42501', null, 'un client ne peut pas créer un restaurant actif'
);
select throws_ok(
  $$ insert into public.restaurants (owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude, is_publicly_visible)
     select '00000000-0000-0000-0000-0000000000c2', 'chez-triche', 'Chez Triche', c.id, 'Médina', '221', '781234567', 14.69, -17.44, true
     from public.countries c where c.iso2 = 'SN' $$,
  '42501', null, 'un client ne peut pas créer un restaurant visible'
);
select throws_ok(
  $$ update public.restaurants set status = 'active' where slug = 'chez-moussa' $$,
  '42501', null, 'un client ne peut pas modifier le statut'
);
select throws_ok(
  $$ update public.restaurants set owner_id = '00000000-0000-0000-0000-0000000000c1' where slug = 'chez-moussa' $$,
  '42501', null, 'un client ne peut pas changer le propriétaire'
);
select throws_ok(
  $$ update public.restaurants set is_publicly_visible = true where slug = 'chez-moussa' $$,
  '42501', null, 'un client ne peut pas modifier la visibilité'
);
select throws_ok(
  $$ update public.restaurants set published_at = now() where slug = 'chez-moussa' $$,
  '42501', null, 'un client ne peut pas fixer la date de publication'
);
select lives_ok(
  $$ update public.restaurants set name = 'Chez Moussa et fils', manual_locality = 'Keur Gorgui' where slug = 'chez-moussa' $$,
  'un client modifie le nom et saisit une localité (colonnes autorisées)'
);
select isnt(
  (select manual_locality_flagged_at from public.restaurants where slug = 'chez-moussa'),
  null,
  'la saisie du client est signalée à la modération par la base'
);
select throws_ok(
  $$ update public.restaurants set manual_locality_flagged_at = null where slug = 'chez-moussa' $$,
  '42501', null, 'un client ne peut pas effacer le signalement de modération'
);

reset role;

select * from finish();

rollback;
