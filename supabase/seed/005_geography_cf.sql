-- Subdivisions administratives de CF : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/cf.json : ne pas modifier à la main (relancer « npm run geo:build -- CF »).
-- Source : Central African Republic - Subnational Administrative Boundaries.
-- Éditeur : OCHA Field Information Services Section (FISS) ; origine des données : ICASEES.
-- Page : https://data.humdata.org/dataset/cod-ab-caf
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v02, valide au 2024-05-30 ; récupérée le 2026-11-22 ; empreinte SHA-256 du fichier : d53823de1018a364a0a983ecc77bf0d36924ab17a5cc2dd3b61fc573bc01d66e.
-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.
-- L'activation du pays (countries.is_active) est une décision d'exploitation : elle n'est écrite ni ici ni à chaque rejeu.

-- Niveaux administratifs du pays (nom local de chaque niveau).
insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)
select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required
from public.countries as c
cross join (values
  (1, 'prefecture', '{"fr":"Préfecture"}', 'department', true),
  (2, 'sous_prefecture', '{"fr":"Sous-préfecture"}', 'arrondissement', true)
) as v (depth, code, labels, hierarchy_level, is_required)
where c.iso2 = 'CF'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- Préfecture : 20 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'Central African Republic - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : ICASEES', 'v02, valide au 2024-05-30',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'prefecture'
cross join (values
  ('CF11', null, 'Ombella M''Poko', '{}', null, null, true),
  ('CF12', null, 'Lobaye', '{}', null, null, true),
  ('CF21', null, 'Mambéré-Kadéï', '{}', null, null, true),
  ('CF22', null, 'Nana-Mambéré', '{}', null, null, true),
  ('CF23', null, 'Sangha-Mbaéré', '{}', null, null, true),
  ('CF24', null, 'Mambéré', '{}', null, null, true),
  ('CF31', null, 'Ouham Pendé', '{}', null, null, true),
  ('CF32', null, 'Ouham', '{}', null, null, true),
  ('CF33', null, 'Ouham-Fafa', '{}', null, null, true),
  ('CF34', null, 'Lim-pendé', '{}', null, null, true),
  ('CF41', null, 'Kémo', '{}', null, null, true),
  ('CF42', null, 'Nana-Gribizi', '{}', null, null, true),
  ('CF43', null, 'Ouaka', '{}', null, null, true),
  ('CF51', null, 'Bamingui-Bangoran', '{}', null, null, true),
  ('CF52', null, 'Haute-Kotto', '{}', null, null, true),
  ('CF53', null, 'Vakaga', '{}', null, null, true),
  ('CF61', null, 'Basse-Kotto', '{}', null, null, true),
  ('CF62', null, 'Mbomou', '{}', null, null, true),
  ('CF63', null, 'Haut-Mbomou', '{}', null, null, true),
  ('CF71', null, 'Bangui', '{}', null, null, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
where c.iso2 = 'CF'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;

-- Sous-préfecture : 85 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'Central African Republic - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : ICASEES', 'v02, valide au 2024-05-30',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'sous_prefecture'
cross join (values
  ('CF112', 'CF11', 'Damara', '{}', null, null, true),
  ('CF113', 'CF11', 'Bogangolo', '{}', null, null, true),
  ('CF114', 'CF11', 'Boali', '{}', null, null, true),
  ('CF115', 'CF11', 'Bossembélé', '{}', null, null, true),
  ('CF116', 'CF11', 'Yaloké', '{}', null, null, true),
  ('CF121', 'CF12', 'Mbaïki', '{}', null, null, true),
  ('CF122', 'CF12', 'Mongoumba', '{}', null, null, true),
  ('CF123', 'CF12', 'Boda', '{}', null, null, true),
  ('CF124', 'CF12', 'Boganangone', '{}', null, null, true),
  ('CF125', 'CF12', 'Boganda', '{}', null, null, true),
  ('CF126', 'CF12', 'Moboma', '{}', null, null, true),
  ('CF211', 'CF21', 'Berbérati', '{}', null, null, true),
  ('CF212', 'CF21', 'Gamboula', '{}', null, null, true),
  ('CF215', 'CF21', 'Sosso-Nakombo', '{}', null, null, true),
  ('CF216', 'CF21', 'Dédé-Mokouba', '{}', null, null, true),
  ('CF221', 'CF22', 'Bouar', '{}', null, null, true),
  ('CF222', 'CF22', 'Baoro', '{}', null, null, true),
  ('CF223', 'CF22', 'Baboua', '{}', null, null, true),
  ('CF224', 'CF22', 'Abba', '{}', null, null, true),
  ('CF231', 'CF23', 'Nola', '{}', null, null, true),
  ('CF232', 'CF23', 'Bambio', '{}', null, null, true),
  ('CF233', 'CF23', 'Bayanga', '{}', null, null, true),
  ('CF241', 'CF24', 'Carnot', '{}', null, null, true),
  ('CF242', 'CF24', 'Amada-Gaza', '{}', null, null, true),
  ('CF243', 'CF24', 'Gadzi', '{}', null, null, true),
  ('CF244', 'CF24', 'Semkpa-Mbaéré', '{}', null, null, true),
  ('CF311', 'CF31', 'Bozoum', '{}', null, null, true),
  ('CF312', 'CF31', 'Bocaranga', '{}', null, null, true),
  ('CF313', 'CF31', 'Koui', '{}', null, null, true),
  ('CF316', 'CF31', 'Bossemptélé', '{}', null, null, true),
  ('CF321', 'CF32', 'Bossangoa', '{}', null, null, true),
  ('CF322', 'CF32', 'Nana-Bakassa', '{}', null, null, true),
  ('CF323', 'CF32', 'Markounda', '{}', null, null, true),
  ('CF324', 'CF32', 'Nanga-Boguila', '{}', null, null, true),
  ('CF331', 'CF33', 'Batangafo', '{}', null, null, true),
  ('CF332', 'CF33', 'Kabo', '{}', null, null, true),
  ('CF333', 'CF33', 'Bouca', '{}', null, null, true),
  ('CF334', 'CF33', 'Sido', '{}', null, null, true),
  ('CF341', 'CF34', 'Paoua', '{}', null, null, true),
  ('CF342', 'CF34', 'Ngaoundaye', '{}', null, null, true),
  ('CF343', 'CF34', 'Ndim', '{}', null, null, true),
  ('CF344', 'CF34', 'Kodi', '{}', null, null, true),
  ('CF345', 'CF34', 'Taley', '{}', null, null, true),
  ('CF411', 'CF41', 'Sibut', '{}', null, null, true),
  ('CF412', 'CF41', 'Dékoa', '{}', null, null, true),
  ('CF413', 'CF41', 'Mala', '{}', null, null, true),
  ('CF414', 'CF41', 'Njoukou', '{}', null, null, true),
  ('CF421', 'CF42', 'Kaga-Bandoro', '{}', null, null, true),
  ('CF422', 'CF42', 'Mbrès', '{}', null, null, true),
  ('CF423', 'CF42', 'Nana-Outa', '{}', null, null, true),
  ('CF431', 'CF43', 'Bambari', '{}', null, null, true),
  ('CF432', 'CF43', 'Bakala', '{}', null, null, true),
  ('CF433', 'CF43', 'Grimari', '{}', null, null, true),
  ('CF434', 'CF43', 'Kouango', '{}', null, null, true),
  ('CF435', 'CF43', 'Ippy', '{}', null, null, true),
  ('CF511', 'CF51', 'Ndélé', '{}', null, null, true),
  ('CF512', 'CF51', 'Bamingui', '{}', null, null, true),
  ('CF521', 'CF52', 'Bria', '{}', null, null, true),
  ('CF522', 'CF52', 'Ouadda', '{}', null, null, true),
  ('CF523', 'CF52', 'Yalinga', '{}', null, null, true),
  ('CF524', 'CF52', 'Ouandja-Kotto', '{}', null, null, true),
  ('CF531', 'CF53', 'Birao', '{}', null, null, true),
  ('CF532', 'CF53', 'Ouada-Djallé', '{}', null, null, true),
  ('CF533', 'CF53', 'Ouandja', '{}', null, null, true),
  ('CF534', 'CF53', 'Am-Dafok', '{}', null, null, true),
  ('CF611', 'CF61', 'Mobaye', '{}', null, null, true),
  ('CF612', 'CF61', 'Alindao', '{}', null, null, true),
  ('CF613', 'CF61', 'Kembé', '{}', null, null, true),
  ('CF614', 'CF61', 'Mingala', '{}', null, null, true),
  ('CF615', 'CF61', 'Zangba', '{}', null, null, true),
  ('CF616', 'CF61', 'Satéma', '{}', null, null, true),
  ('CF621', 'CF62', 'Bangassou', '{}', null, null, true),
  ('CF622', 'CF62', 'Ouango', '{}', null, null, true),
  ('CF623', 'CF62', 'Gambo', '{}', null, null, true),
  ('CF624', 'CF62', 'Rafai', '{}', null, null, true),
  ('CF625', 'CF62', 'Bakouma', '{}', null, null, true),
  ('CF631', 'CF63', 'Obo', '{}', null, null, true),
  ('CF632', 'CF63', 'Bambouti', '{}', null, null, true),
  ('CF633', 'CF63', 'Zémio', '{}', null, null, true),
  ('CF634', 'CF63', 'Djémah', '{}', null, null, true),
  ('CF635', 'CF63', 'Mboki', '{}', null, null, true),
  ('CF711', 'CF71', 'Bangui-Centre', '{}', null, null, true),
  ('CF712', 'CF71', 'Bangui-Kagas', '{}', null, null, true),
  ('CF713', 'CF71', 'Bangui-Fleuve', '{}', null, null, true),
  ('CF714', 'CF71', 'Bangui-Rapides', '{}', null, null, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'prefecture'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'CF'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;
