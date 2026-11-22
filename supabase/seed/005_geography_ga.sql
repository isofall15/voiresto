-- Subdivisions administratives de GA : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/ga.json : ne pas modifier à la main (relancer « npm run geo:build -- GA »).
-- Source : Gabon - Subnational Administrative Boundaries.
-- Éditeur : OCHA Field Information Services Section (FISS) ; origine des données : INC Gabon (Institut National de Cartographie).
-- Page : https://data.humdata.org/dataset/cod-ab-gab
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v01, valide au 2026-06-01 ; récupérée le 2026-11-22 ; empreinte SHA-256 du fichier : 9f01baeaed8d3f6c7bd2d88902796e6765472b8a12519c885a724e8db9fc3401.
-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.
-- L'activation du pays (countries.is_active) est une décision d'exploitation : elle n'est écrite ni ici ni à chaque rejeu.

-- Niveaux administratifs du pays (nom local de chaque niveau).
insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)
select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required
from public.countries as c
cross join (values
  (1, 'province', '{"fr":"Province"}', 'region', true),
  (2, 'departement', '{"fr":"Département"}', 'department', true)
) as v (depth, code, labels, hierarchy_level, is_required)
where c.iso2 = 'GA'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- Province : 9 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'Gabon - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : INC Gabon (Institut National de Cartographie)', 'v01, valide au 2026-06-01',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'province'
cross join (values
  ('GA01', null, 'Estuaire', '{}', null, null, true),
  ('GA02', null, 'Haut-Ogooue', '{}', null, null, true),
  ('GA03', null, 'Moyen-Ogooue', '{}', null, null, true),
  ('GA04', null, 'Ngounie', '{}', null, null, true),
  ('GA05', null, 'Nyanga', '{}', null, null, true),
  ('GA06', null, 'Ogooue-Ivindo', '{}', null, null, true),
  ('GA07', null, 'Ogooue-Lolo', '{}', null, null, true),
  ('GA08', null, 'Ogooue-Maritime', '{}', null, null, true),
  ('GA09', null, 'Woleu-Ntem', '{}', null, null, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
where c.iso2 = 'GA'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;

-- Département : 48 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'Gabon - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : INC Gabon (Institut National de Cartographie)', 'v01, valide au 2026-06-01',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'departement'
cross join (values
  ('GA0101', 'GA01', 'Komo', '{}', null, null, true),
  ('GA0102', 'GA01', 'Komo-Mondah', '{}', null, null, true),
  ('GA0103', 'GA01', 'Noya', '{}', null, null, true),
  ('GA0104', 'GA01', 'Libreville', '{}', null, null, true),
  ('GA0201', 'GA02', 'Djoue', '{}', null, null, true),
  ('GA0202', 'GA02', 'Djouori-Agnili', '{}', null, null, true),
  ('GA0203', 'GA02', 'Lebombi-Leyou', '{}', null, null, true),
  ('GA0204', 'GA02', 'Lekabi-Lewolo', '{}', null, null, true),
  ('GA0205', 'GA02', 'Lekoko', '{}', null, null, true),
  ('GA0206', 'GA02', 'Lekoni-Lekori', '{}', null, null, true),
  ('GA0207', 'GA02', 'Ogooue-Letili', '{}', null, null, true),
  ('GA0208', 'GA02', 'Passa', '{}', null, null, true),
  ('GA0209', 'GA02', 'Plateaux', '{}', null, null, true),
  ('GA0210', 'GA02', 'Sebe-Brikolo', '{}', null, null, true),
  ('GA0211', 'GA02', 'Bayi-Brikolo', '{}', null, null, true),
  ('GA0301', 'GA03', 'Abanga-Bigne', '{}', null, null, true),
  ('GA0302', 'GA03', 'Ogooue et Lacs', '{}', null, null, true),
  ('GA0401', 'GA04', 'Boumi-Louetsi', '{}', null, null, true),
  ('GA0402', 'GA04', 'Dola', '{}', null, null, true),
  ('GA0403', 'GA04', 'Douya-Onoye', '{}', null, null, true),
  ('GA0404', 'GA04', 'Louetsi-Bibaka', '{}', null, null, true),
  ('GA0405', 'GA04', 'Louetsi-Wano', '{}', null, null, true),
  ('GA0406', 'GA04', 'Ndolou', '{}', null, null, true),
  ('GA0407', 'GA04', 'Ogoulou', '{}', null, null, true),
  ('GA0408', 'GA04', 'Tsamba-Magotsi', '{}', null, null, true),
  ('GA0409', 'GA04', 'Mougalaba', '{}', null, null, true),
  ('GA0501', 'GA05', 'Basse-Banio', '{}', null, null, true),
  ('GA0502', 'GA05', 'Douigni', '{}', null, null, true),
  ('GA0503', 'GA05', 'Doutsila', '{}', null, null, true),
  ('GA0504', 'GA05', 'Haute-Banio', '{}', null, null, true),
  ('GA0505', 'GA05', 'Mougoutsi', '{}', null, null, true),
  ('GA0506', 'GA05', 'Mongo', '{}', null, null, true),
  ('GA0601', 'GA06', 'Ivindo', '{}', null, null, true),
  ('GA0602', 'GA06', 'Lope', '{}', null, null, true),
  ('GA0603', 'GA06', 'Mvoung', '{}', null, null, true),
  ('GA0604', 'GA06', 'Zadie', '{}', null, null, true),
  ('GA0701', 'GA07', 'Lolo-Bouenguidi', '{}', null, null, true),
  ('GA0702', 'GA07', 'Lombo-Bouenguidi', '{}', null, null, true),
  ('GA0703', 'GA07', 'Mouloundou', '{}', null, null, true),
  ('GA0704', 'GA07', 'Offoue-Onoye', '{}', null, null, true),
  ('GA0801', 'GA08', 'Bendje', '{}', null, null, true),
  ('GA0802', 'GA08', 'Etimboue', '{}', null, null, true),
  ('GA0803', 'GA08', 'Ndougou', '{}', null, null, true),
  ('GA0901', 'GA09', 'Haut-Komo', '{}', null, null, true),
  ('GA0902', 'GA09', 'Haut-Ntem', '{}', null, null, true),
  ('GA0903', 'GA09', 'Ntem', '{}', null, null, true),
  ('GA0904', 'GA09', 'Okano', '{}', null, null, true),
  ('GA0905', 'GA09', 'Woleu', '{}', null, null, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'province'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'GA'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;
