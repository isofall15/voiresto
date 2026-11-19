-- Géographie : contraintes des devises, des pays, des niveaux par pays et des subdivisions (niveau incohérent,
-- parent d'un autre pays, cycle, unicité des codes).
begin;

select plan(45);

-- Devise et pays d'essai (indépendants des données de départ).
insert into public.currencies (code, name, decimals) values ('ZZX', 'Devise d''essai', 2);

-- ---------------------------------------------------------------------------------------------------------
-- Devises
-- ---------------------------------------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.currencies (code, name, decimals) values ('zzy', 'minuscules', 2) $$,
  '23514', null, 'un code de devise en minuscules est refusé'
);
select throws_ok(
  $$ insert into public.currencies (code, name, decimals) values ('ZZY', 'trop de décimales', 5) $$,
  '23514', null, 'plus de 4 décimales sont refusées'
);
select throws_ok(
  $$ insert into public.currencies (code, name, decimals) values ('ZZY', 'décimales négatives', -1) $$,
  '23514', null, 'des décimales négatives sont refusées'
);
select throws_ok(
  $$ insert into public.currencies (code, name, decimals) values ('ZZX', 'doublon', 2) $$,
  '23505', null, 'un code de devise est unique'
);

-- ---------------------------------------------------------------------------------------------------------
-- Pays
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZA', 'ZAF',
       '{"fr": "Afrique du Sud", "en": "South Africa", "es": "Sudáfrica", "pt": "África do Sul", "ar": "جنوب أفريقيا"}',
       '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  'un pays valide est accepté'
);
select is(
  (select phone_policy::text || '/' || is_active::text || '/' || economic_zone::text from public.countries where iso2 = 'ZA'),
  'optional/false/other',
  'valeurs par défaut : téléphone facultatif, pays inactif, zone « other »'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZA', 'ZAX', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23505', null, 'iso2 est unique'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZB', 'ZAF', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23505', null, 'iso3 est unique'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('z1', 'ZB1', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'un code iso2 invalide est refusé'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZC', 'ZC', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'un code iso3 de longueur incorrecte est refusé'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"a","en":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'des noms absents dans une des cinq langues sont refusés'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a","de":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'une langue hors des cinq est refusée dans les noms'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'un nom vide est refusé'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":1,"en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'un nom qui n''est pas du texte est refusé'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '["fr"]', '27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'des noms qui ne sont pas un objet sont refusés'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '+27', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'un indicatif avec « + » est refusé (chiffres seulement)'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '0227', 'ZZX', 'Africa/Johannesburg', 'en') $$,
  '23514', null, 'un indicatif commençant par 0 est refusé'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZW', 'Africa/Johannesburg', 'en') $$,
  '23503', null, 'une devise inexistante est refusée (clé étrangère)'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'Africa/Atlantide', 'en') $$,
  '22023', null, 'un fuseau horaire IANA inexistant est refusé'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'pas un fuseau', 'en') $$,
  '22023', null, 'un fuseau horaire mal formé est refusé'
);
select throws_ok(
  $$ insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale)
     values ('ZD', 'ZDD', '{"fr":"a","en":"a","es":"a","pt":"a","ar":"a"}', '27', 'ZZX', 'Africa/Johannesburg', 'de') $$,
  '23514', null, 'une langue par défaut hors des cinq est refusée'
);
select throws_ok(
  $$ update public.countries set default_timezone = 'Mars/Olympus' where iso2 = 'ZA' $$,
  '22023', null, 'le fuseau horaire est aussi contrôlé à la modification'
);
select throws_ok(
  $$ update public.countries set phone_policy = 'maybe' where iso2 = 'ZA' $$,
  '22P02', null, 'une politique du téléphone hors énumération est refusée'
);

-- ---------------------------------------------------------------------------------------------------------
-- Niveaux administratifs par pays : deux pays d'essai, trois niveaux dans le premier, deux dans le second.
-- ---------------------------------------------------------------------------------------------------------
insert into public.countries (id, iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale) values
  ('10000000-0000-0000-0000-000000000001', 'ZE', 'ZEE', '{"fr":"E","en":"E","es":"E","pt":"E","ar":"E"}', '991', 'ZZX', 'Africa/Dakar', 'fr'),
  ('10000000-0000-0000-0000-000000000002', 'ZF', 'ZFF', '{"fr":"F","en":"F","es":"F","pt":"F","ar":"F"}', '992', 'ZZX', 'Africa/Dakar', 'fr');
insert into public.country_admin_levels (id, country_id, depth, code, labels, hierarchy_level) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 1, 'region', '{"fr": "Région"}', 'region'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 2, 'departement', '{"fr": "Département"}', 'department'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 3, 'commune', '{"fr": "Commune"}', 'commune'),
  ('20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000002', 1, 'comte', '{"en": "County"}', null);

select throws_ok(
  $$ insert into public.country_admin_levels (country_id, depth, code, labels)
     values ('10000000-0000-0000-0000-000000000001', 2, 'autre', '{"fr": "Autre"}') $$,
  '23505', null, 'deux niveaux d''un même pays ne peuvent pas avoir la même profondeur'
);
select throws_ok(
  $$ insert into public.country_admin_levels (country_id, depth, code, labels)
     values ('10000000-0000-0000-0000-000000000001', 4, 'commune', '{"fr": "Commune bis"}') $$,
  '23505', null, 'deux niveaux d''un même pays ne peuvent pas avoir le même code'
);
select throws_ok(
  $$ insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level)
     values ('10000000-0000-0000-0000-000000000001', 4, 'bis', '{"fr": "Bis"}', 'commune') $$,
  '23505', null, 'un niveau du cahier ne correspond qu''à un seul niveau d''un même pays'
);
select throws_ok(
  $$ insert into public.country_admin_levels (country_id, depth, code, labels)
     values ('10000000-0000-0000-0000-000000000001', 0, 'zero', '{"fr": "Zéro"}') $$,
  '23514', null, 'une profondeur inférieure à 1 est refusée'
);
select throws_ok(
  $$ insert into public.country_admin_levels (country_id, depth, code, labels)
     values ('10000000-0000-0000-0000-000000000001', 4, 'sans-libelle', '{}') $$,
  '23514', null, 'un niveau sans libellé est refusé'
);
select lives_ok(
  $$ insert into public.country_admin_levels (country_id, depth, code, labels)
     values ('10000000-0000-0000-0000-000000000002', 2, 'sous_comte', '{"en": "Sub-county"}') $$,
  'un pays peut avoir moins de niveaux que le cahier, sans correspondance obligatoire'
);

-- ---------------------------------------------------------------------------------------------------------
-- Subdivisions
-- ---------------------------------------------------------------------------------------------------------
insert into public.administrative_regions (id, country_id, parent_id, level_id, code, name, source, data_version) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', null, '20000000-0000-0000-0000-000000000001', 'R1', 'Région Un', 'essai', 'v1'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'D1', 'Département Un', 'essai', 'v1'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', 'C1', 'Commune Un', 'essai', 'v1'),
  ('30000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000002', null, '20000000-0000-0000-0000-000000000011', 'K1', 'Comté Un', 'essai', 'v1');

select throws_ok(
  $$ insert into public.administrative_regions (country_id, parent_id, level_id, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000011',
             '20000000-0000-0000-0000-000000000002', 'Parent étranger', 'essai', 'v1') $$,
  '23503', null, 'un parent d''un autre pays est refusé'
);
select throws_ok(
  $$ insert into public.administrative_regions (country_id, parent_id, level_id, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
             '20000000-0000-0000-0000-000000000011', 'Niveau étranger', 'essai', 'v1') $$,
  '23503', null, 'un niveau d''un autre pays est refusé'
);
select throws_ok(
  $$ insert into public.administrative_regions (country_id, parent_id, level_id, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002',
             '20000000-0000-0000-0000-000000000002', 'Même niveau que le parent', 'essai', 'v1') $$,
  '23514', null, 'un niveau égal à celui du parent est refusé (niveau incohérent)'
);
select throws_ok(
  $$ insert into public.administrative_regions (country_id, parent_id, level_id, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003',
             '20000000-0000-0000-0000-000000000002', 'Niveau plus haut que le parent', 'essai', 'v1') $$,
  '23514', null, 'un niveau plus haut que celui du parent est refusé (niveau incohérent)'
);
select throws_ok(
  $$ insert into public.administrative_regions (country_id, parent_id, level_id, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', null,
             '20000000-0000-0000-0000-000000000002', 'Département sans parent', 'essai', 'v1') $$,
  '23514', null, 'une unité sans parent doit être du premier niveau du pays'
);
select lives_ok(
  $$ insert into public.administrative_regions (country_id, parent_id, level_id, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
             '20000000-0000-0000-0000-000000000003', 'Commune directement sous la région', 'essai', 'v1') $$,
  'un niveau intermédiaire peut être sauté (aucun niveau inexistant n''est imposé)'
);
select throws_ok(
  $$ update public.administrative_regions set parent_id = '30000000-0000-0000-0000-000000000003'
     where id = '30000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'un cycle est refusé (une région ne peut pas devenir l''enfant de sa propre descendance)'
);
select throws_ok(
  $$ update public.administrative_regions set parent_id = id
     where id = '30000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'une unité ne peut pas être son propre parent'
);
select throws_ok(
  $$ insert into public.administrative_regions (country_id, parent_id, level_id, code, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
             '20000000-0000-0000-0000-000000000002', 'D1', 'Code en double', 'essai', 'v1') $$,
  '23505', null, 'un code officiel est unique par pays et par niveau'
);
select throws_ok(
  $$ insert into public.administrative_regions (country_id, level_id, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '', 'essai', 'v1') $$,
  '23514', null, 'un nom vide est refusé'
);
select throws_ok(
  $$ insert into public.administrative_regions (country_id, level_id, name, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Sans source', '', 'v1') $$,
  '23514', null, 'aucune donnée sans provenance : la source est obligatoire'
);
select throws_ok(
  $$ insert into public.administrative_regions (country_id, level_id, name, translations, source, data_version)
     values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Traductions', '{"de": "x"}', 'essai', 'v1') $$,
  '23514', null, 'une traduction dans une langue hors des cinq est refusée'
);
select throws_ok(
  $$ delete from public.administrative_regions where id = '30000000-0000-0000-0000-000000000001' $$,
  '23503', null, 'une unité qui a des enfants ne peut pas être supprimée'
);
select throws_ok(
  $$ update public.country_admin_levels set depth = 5 where id = '20000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'la profondeur d''un niveau déjà utilisé ne peut plus changer'
);
select throws_ok(
  $$ delete from public.country_admin_levels where id = '20000000-0000-0000-0000-000000000002' $$,
  '23503', null, 'un niveau utilisé par des unités ne peut pas être supprimé'
);
select lives_ok(
  $$ update public.administrative_regions set centroid = 'SRID=4326;POINT(-17.4467 14.6928)'::extensions.geography
     where id = '30000000-0000-0000-0000-000000000001' $$,
  'un centroïde geography(Point, 4326) est accepté'
);

select * from finish();

rollback;
