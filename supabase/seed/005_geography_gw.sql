-- Subdivisions administratives de GW : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/gw.json : ne pas modifier à la main (relancer « npm run geo:build -- GW »).
-- Source : Guinea-Bissau - Subnational Administrative Boundaries.
-- Éditeur : OCHA Field Information Services Section (FISS) ; origine des données : Second Administrative Level Boundaries (SALB).
-- Page : https://data.humdata.org/dataset/cod-ab-gnb
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v01, valide au 2021-06-09 ; récupérée le 2026-11-22 ; empreinte SHA-256 du fichier : f42d00e0129a6fc5ece65dfd94774f53966f7fd7a3c602a51d22aa92fffe6818.
-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.
-- L'activation du pays (countries.is_active) est une décision d'exploitation : elle n'est écrite ni ici ni à chaque rejeu.

-- Niveaux administratifs du pays (nom local de chaque niveau).
insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)
select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required
from public.countries as c
cross join (values
  (1, 'regiao', '{"pt":"Região"}', 'region', true),
  (2, 'setor', '{"pt":"Setor"}', 'department', true)
) as v (depth, code, labels, hierarchy_level, is_required)
where c.iso2 = 'GW'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- regiao : 9 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'Guinea-Bissau - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Second Administrative Level Boundaries (SALB)', 'v01, valide au 2021-06-09',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'regiao'
cross join (values
  ('GW01', null, 'Bafata', '{}', -14.754614, 12.13829, true),
  ('GW02', null, 'Biombo', '{}', -15.785565, 11.881091, true),
  ('GW03', null, 'Bolama/Bijagos', '{}', -16.342725, 11.541626, true),
  ('GW04', null, 'Cacheu', '{}', -15.990266, 12.194394, true),
  ('GW05', null, 'Gabu', '{}', -14.186602, 12.11949, true),
  ('GW06', null, 'Oio', '{}', -15.340597, 12.28747, true),
  ('GW07', null, 'Quinara', '{}', -14.969532, 11.634851, true),
  ('GW08', null, 'Bissau', '{}', -15.612305, 11.86943, true),
  ('GW09', null, 'Tombali', '{}', -15.111697, 11.305598, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
where c.iso2 = 'GW'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;

-- setor : 39 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'Guinea-Bissau - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Second Administrative Level Boundaries (SALB)', 'v01, valide au 2021-06-09',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'setor'
cross join (values
  ('GW0101', 'GW01', 'Bafata', '{}', -14.585532, 12.188255, true),
  ('GW0102', 'GW01', 'Bambadinca', '{}', -14.853277, 12.018955, true),
  ('GW0103', 'GW01', 'Contuboel', '{}', -14.693338, 12.480595, true),
  ('GW0104', 'GW01', 'Galomaro/Cosse', '{}', -14.611596, 11.966655, true),
  ('GW0105', 'GW01', 'Gamamudo/Ganadu', '{}', -14.809798, 12.27541, true),
  ('GW0106', 'GW01', 'Xitole', '{}', -14.679675, 11.763365, true),
  ('GW0201', 'GW02', 'Quinhamel', '{}', -15.869425, 11.871788, true),
  ('GW0202', 'GW02', 'Prabis', '{}', -15.739484, 11.811422, true),
  ('GW0203', 'GW02', 'Safim', '{}', -15.67381, 11.941495, true),
  ('GW0301', 'GW03', 'Bolama', '{}', -15.536151, 11.566986, true),
  ('GW0302', 'GW03', 'Bubaque', '{}', -15.740462, 11.234221, true),
  ('GW0303', 'GW03', 'Caravela', '{}', -16.342725, 11.541626, true),
  ('GW0304', 'GW03', 'Uno', '{}', -16.122521, 11.112896, true),
  ('GW0401', 'GW04', 'Bigene', '{}', -15.836073, 12.361765, true),
  ('GW0402', 'GW04', 'Bula', '{}', -15.757298, 12.140705, true),
  ('GW0403', 'GW04', 'Cacheu/Calequisse', '{}', -16.109833, 12.16409, true),
  ('GW0404', 'GW04', 'Caio', '{}', -16.181135, 11.95239, true),
  ('GW0405', 'GW04', 'Canchungo', '{}', -16.012338, 12.070795, true),
  ('GW0406', 'GW04', 'Sao Domingos', '{}', -16.364131, 12.320933, true),
  ('GW0501', 'GW05', 'Boe', '{}', -14.099825, 11.85795, true),
  ('GW0502', 'GW05', 'Gabu', '{}', -14.223125, 12.173455, true),
  ('GW0503', 'GW05', 'Pirada', '{}', -14.096982, 12.54197, true),
  ('GW0504', 'GW05', 'Pitche', '{}', -13.875374, 12.400463, true),
  ('GW0505', 'GW05', 'Sonaco', '{}', -14.403226, 12.38953, true),
  ('GW0601', 'GW06', 'Bissora', '{}', -15.503234, 12.198065, true),
  ('GW0602', 'GW06', 'Farim', '{}', -15.175682, 12.525585, true),
  ('GW0603', 'GW06', 'Mansaba', '{}', -15.199421, 12.327735, true),
  ('GW0604', 'GW06', 'Mansoa', '{}', -15.227272, 12.05006, true),
  ('GW0605', 'GW06', 'Nhacra', '{}', -15.509145, 11.97204, true),
  ('GW0701', 'GW07', 'Buba', '{}', -14.975258, 11.621799, true),
  ('GW0702', 'GW07', 'Empada', '{}', -15.250186, 11.486601, true),
  ('GW0703', 'GW07', 'Fulacunda', '{}', -15.141175, 11.788455, true),
  ('GW0704', 'GW07', 'Tite', '{}', -15.402642, 11.759027, true),
  ('GW0800', 'GW08', 'Sector Autonomo de Bissau', '{}', -15.612305, 11.86943, true),
  ('GW0901', 'GW09', 'Bedanda', '{}', -15.023476, 11.25701, true),
  ('GW0902', 'GW09', 'Cacine', '{}', -14.97799, 11.107076, true),
  ('GW0903', 'GW09', 'Catio', '{}', -15.262777, 11.342085, true),
  ('GW0904', 'GW09', 'Quebo', '{}', -14.705987, 11.514434, true),
  ('GW0905', 'GW09', 'Komo', '{}', -15.318204, 11.19742, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'regiao'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'GW'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;
