-- Subdivisions administratives de GQ : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/gq.json : ne pas modifier à la main (relancer « npm run geo:build -- GQ »).
-- Source : Equatorial Guinea - Subnational Administrative Boundaries.
-- Éditeur : OCHA Field Information Services Section (FISS) ; origine des données : www.gadm.org.
-- Page : https://data.humdata.org/dataset/cod-ab-gnq
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v01, valide au 2021-07-15 ; récupérée le 2026-11-22 ; empreinte SHA-256 du fichier : 39ccca994a2fc4b904a17adadd55efc7e329f7b472afa3c1133bfe8bea6ea68b.
-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.
-- L'activation du pays (countries.is_active) est une décision d'exploitation : elle n'est écrite ni ici ni à chaque rejeu.

-- Niveaux administratifs du pays (nom local de chaque niveau).
insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)
select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required
from public.countries as c
cross join (values
  (1, 'provincia', '{"es":"Provincia"}', 'region', true),
  (2, 'subdivision', '{"es":"Subdivisión"}', 'department', true)
) as v (depth, code, labels, hierarchy_level, is_required)
where c.iso2 = 'GQ'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- provincia : 7 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'Equatorial Guinea - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : www.gadm.org', 'v01, valide au 2021-07-15',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'provincia'
cross join (values
  ('GQ198', null, 'Annobón', '{}', 5.638993, -1.434998, true),
  ('GQ199', null, 'Bioko Norte', '{}', 8.774723, 3.661805, true),
  ('GQ200', null, 'Bioko Sur', '{}', 8.622084, 3.426806, true),
  ('GQ201', null, 'Centro Sur', '{}', 10.25761, 1.58463, true),
  ('GQ202', null, 'Kié-Ntem', '{}', 11.140345, 1.947615, true),
  ('GQ203', null, 'Litoral', '{}', 9.79645, 1.634361, true),
  ('GQ204', null, 'Wele-Nzas', '{}', 11.107992, 1.496772, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
where c.iso2 = 'GQ'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;

-- subdivision : 32 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'Equatorial Guinea - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : www.gadm.org', 'v01, valide au 2021-07-15',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'subdivision'
cross join (values
  ('GQ198001', 'GQ198', 'Mabana', '{}', 5.63707, -1.448851, true),
  ('GQ198002', 'GQ198', 'San Antonio de Palé', '{}', 5.635269, -1.423366, true),
  ('GQ199001', 'GQ199', 'Baney', '{}', 8.810469, 3.625539, true),
  ('GQ199002', 'GQ199', 'Malabo', '{}', 8.750416, 3.727864, true),
  ('GQ199003', 'GQ199', 'Rebola', '{}', 8.872886, 3.702909, true),
  ('GQ200001', 'GQ200', 'Luba', '{}', 8.568311, 3.425694, true),
  ('GQ200002', 'GQ200', 'Riaba', '{}', 8.743572, 3.407388, true),
  ('GQ201001', 'GQ201', 'Acurenam', '{}', 10.529135, 1.195189, true),
  ('GQ201002', 'GQ201', 'Bicurga', '{}', 10.401693, 1.665565, true),
  ('GQ201003', 'GQ201', 'Evinayong', '{}', 10.468261, 1.445534, true),
  ('GQ201004', 'GQ201', 'Niefang', '{}', 10.207805, 1.750783, true),
  ('GQ201005', 'GQ201', 'Nkimi', '{}', 10.28098, 1.992758, true),
  ('GQ202001', 'GQ202', 'Bidjabidjan', '{}', 11.264522, 1.816139, true),
  ('GQ202002', 'GQ202', 'Ebebiyin', '{}', 11.220631, 2.041737, true),
  ('GQ202003', 'GQ202', 'Micomeseng', '{}', 10.546365, 2.046988, true),
  ('GQ202004', 'GQ202', 'Nasng', '{}', 11.025237, 1.982753, true),
  ('GQ202005', 'GQ202', 'Nkue', '{}', 10.781693, 2.054461, true),
  ('GQ202006', 'GQ202', 'Nsok-Nsomo', '{}', 11.084538, 1.809981, true),
  ('GQ203001', 'GQ203', 'Bata', '{}', 9.86304, 1.73772, true),
  ('GQ203002', 'GQ203', 'Bitica', '{}', 9.975559, 1.423777, true),
  ('GQ203003', 'GQ203', 'Cogo', '{}', 9.875393, 1.200108, true),
  ('GQ203004', 'GQ203', 'Corisco', '{}', 9.319722, 0.913611, true),
  ('GQ203005', 'GQ203', 'Machinda', '{}', 9.974863, 2.086718, true),
  ('GQ203006', 'GQ203', 'Mbini', '{}', 9.616915, 1.366172, true),
  ('GQ203007', 'GQ203', 'Rio Campo', '{}', 9.897578, 1.01978, true),
  ('GQ204001', 'GQ204', 'Aconibe', '{}', 11.060687, 1.211847, true),
  ('GQ204002', 'GQ204', 'Añisok', '{}', 10.895237, 1.775396, true),
  ('GQ204003', 'GQ204', 'Ayene', '{}', 10.991, 1.490569, true),
  ('GQ204004', 'GQ204', 'Ciudad Nueva Oyala', '{}', 10.691045, 1.681122, true),
  ('GQ204005', 'GQ204', 'Mongomeyen', '{}', 10.860083, 1.294464, true),
  ('GQ204006', 'GQ204', 'Mongomo', '{}', 11.183761, 1.616383, true),
  ('GQ204007', 'GQ204', 'Nsork', '{}', 11.272483, 1.190567, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'provincia'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'GQ'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;
