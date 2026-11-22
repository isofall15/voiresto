-- Subdivisions administratives de TD : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/td.json : ne pas modifier à la main (relancer « npm run geo:build -- TD »).
-- Source : Chad - Subnational Administrative Boundaries.
-- Éditeur : OCHA Field Information Services Section (FISS) ; origine des données : Institut National de la Statistique, des Etudes Economiques et Démographiques du Tchad.
-- Page : https://data.humdata.org/dataset/cod-ab-tcd
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v01, valide au 2025-02-12 ; récupérée le 2026-11-22 ; empreinte SHA-256 du fichier : 82eea5315cc8c637337b8c89321b2599986df1a06ecbb02ee778c522345171ae.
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
where c.iso2 = 'TD'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- Province : 23 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'Chad - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Institut National de la Statistique, des Etudes Economiques et Démographiques du T', 'v01, valide au 2025-02-12',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'province'
cross join (values
  ('TCD01', null, 'BATHA', '{}', 18.886322, 14.305986, true),
  ('TCD02', null, 'BORKOU', '{}', 18.086665, 17.078121, true),
  ('TCD03', null, 'CHARI BAGUIRMI', '{}', 16.37478, 11.103236, true),
  ('TCD04', null, 'GUÉRA', '{}', 18.104693, 11.455755, true),
  ('TCD05', null, 'HADJER LAMIS', '{}', 16.09245, 12.419767, true),
  ('TCD06', null, 'KANEM', '{}', 15.044161, 14.911766, true),
  ('TCD07', null, 'LAC', '{}', 14.158437, 13.76872, true),
  ('TCD08', null, 'LOGONE OCCIDENTAL', '{}', 15.924157, 8.7525, true),
  ('TCD09', null, 'LOGONE ORIENTAL', '{}', 16.4627, 8.303809, true),
  ('TCD10', null, 'MANDOUL', '{}', 17.587628, 8.734115, true),
  ('TCD11', null, 'MAYO KEBBI EST', '{}', 15.806949, 10.215178, true),
  ('TCD12', null, 'MAYO KEBBI OUEST', '{}', 14.866718, 9.224859, true),
  ('TCD13', null, 'MOYEN CHARI', '{}', 18.865955, 9.315121, true),
  ('TCD14', null, 'OUADDAÏ', '{}', 20.595442, 13.032277, true),
  ('TCD15', null, 'SALAMAT', '{}', 20.718061, 10.626065, true),
  ('TCD16', null, 'TANDJILÉ', '{}', 16.652498, 9.648009, true),
  ('TCD17', null, 'WADI FIRA', '{}', 21.402065, 14.939626, true),
  ('TCD18', null, 'N''DJAMENA', '{}', 15.048157, 12.124983, true),
  ('TCD19', null, 'BARH EL GAZEL', '{}', 16.897825, 14.451821, true),
  ('TCD20', null, 'ENNEDI EST', '{}', 23.180317, 17.887393, true),
  ('TCD21', null, 'SILA', '{}', 21.874054, 12.074762, true),
  ('TCD22', null, 'TIBESTI', '{}', 18.236657, 20.176179, true),
  ('TCD23', null, 'ENNEDI OUEST', '{}', 20.962391, 18.256149, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
where c.iso2 = 'TD'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;

-- Département : 70 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'Chad - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Institut National de la Statistique, des Etudes Economiques et Démographiques du T', 'v01, valide au 2025-02-12',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'departement'
cross join (values
  ('TCD0101', 'TCD01', 'Batha Ouest', '{}', 18.395585, 14.308, true),
  ('TCD0102', 'TCD01', 'Batha Est', '{}', 19.56846, 14.308, true),
  ('TCD0103', 'TCD01', 'Fitri', '{}', 17.511475, 12.799479, true),
  ('TCD0201', 'TCD02', 'Borkou', '{}', 18.972646, 16.486658, true),
  ('TCD0202', 'TCD02', 'Borkou Yala', '{}', 17.098308, 17.32441, true),
  ('TCD0301', 'TCD03', 'Baguirmi', '{}', 16.352178, 11.435505, true),
  ('TCD0302', 'TCD03', 'Chari', '{}', 15.2303, 11.729, true),
  ('TCD0303', 'TCD03', 'Loug Chari', '{}', 16.827451, 10.458, true),
  ('TCD0401', 'TCD04', 'Guéra', '{}', 18.875591, 11.997, true),
  ('TCD0402', 'TCD04', 'Abtouyour', '{}', 18.098472, 12.0055, true),
  ('TCD0403', 'TCD04', 'Bahar Signaka', '{}', 18.540395, 10.756, true),
  ('TCD0404', 'TCD04', 'Mangalmé', '{}', 19.5473, 12.2975, true),
  ('TCD0501', 'TCD05', 'Dagana', '{}', 15.470656, 12.975996, true),
  ('TCD0502', 'TCD05', 'Dababa', '{}', 16.877209, 12.313859, true),
  ('TCD0503', 'TCD05', 'Haraze Al Biar', '{}', 15.045108, 12.596495, true),
  ('TCD0601', 'TCD06', 'Kanem', '{}', 15.188891, 14.099, true),
  ('TCD0602', 'TCD06', 'Nord Kanem', '{}', 15.313936, 15.293761, true),
  ('TCD0603', 'TCD06', 'Wadi Bissam', '{}', 15.691314, 13.5225, true),
  ('TCD0701', 'TCD07', 'Mamdi', '{}', 14.527569, 13.288734, true),
  ('TCD0702', 'TCD07', 'Wayi', '{}', 15.248294, 13.417803, true),
  ('TCD0703', 'TCD07', 'Kaya', '{}', 14.305934, 13.484958, true),
  ('TCD0704', 'TCD07', 'Fouli', '{}', 14.039583, 14.024822, true),
  ('TCD0801', 'TCD08', 'Lac wey', '{}', 15.978342, 8.64165, true),
  ('TCD0802', 'TCD08', 'Djode', '{}', 15.509238, 8.680762, true),
  ('TCD0803', 'TCD08', 'Gueni', '{}', 15.770296, 8.960224, true),
  ('TCD0804', 'TCD08', 'Ngourkosso', '{}', 16.326821, 8.971182, true),
  ('TCD0901', 'TCD09', 'La pendé', '{}', 16.939026, 8.857173, true),
  ('TCD0902', 'TCD09', 'Kouh Est', '{}', 17.11089, 8.368833, true),
  ('TCD0903', 'TCD09', 'Kouh Ouest', '{}', 16.868037, 8.182458, true),
  ('TCD0904', 'TCD09', 'La nya', '{}', 16.611018, 8.562445, true),
  ('TCD0905', 'TCD09', 'La Nya pendé', '{}', 16.48196, 8.007018, true),
  ('TCD0906', 'TCD09', 'Monts de lam', '{}', 15.847531, 8.069097, true),
  ('TCD1001', 'TCD10', 'Mandoul Oriental', '{}', 17.687502, 9.136266, true),
  ('TCD1002', 'TCD10', 'Barh Sara', '{}', 17.752841, 8.37107, true),
  ('TCD1003', 'TCD10', 'Mandoul Occidental', '{}', 17.28333, 8.599381, true),
  ('TCD1101', 'TCD11', 'Mayo Boneye', '{}', 15.779562, 10.254366, true),
  ('TCD1102', 'TCD11', 'La kabbia', '{}', 15.377975, 9.524472, true),
  ('TCD1103', 'TCD11', 'Mayo Lemyé', '{}', 15.396607, 10.858584, true),
  ('TCD1104', 'TCD11', 'Mont Illi', '{}', 15.057986, 9.769435, true),
  ('TCD1201', 'TCD12', 'Mayo Dallah', '{}', 14.958448, 9.079499, true),
  ('TCD1202', 'TCD12', 'Lac Léré', '{}', 14.382759, 9.618561, true),
  ('TCD1203', 'TCD12', 'Mayo Binder', '{}', 14.482714, 9.843917, true),
  ('TCD1301', 'TCD13', 'Bahr Koh', '{}', 17.969919, 9.514664, true),
  ('TCD1302', 'TCD13', 'Grande Sido', '{}', 18.540652, 8.452212, true),
  ('TCD1303', 'TCD13', 'Lac Iro', '{}', 19.05274, 9.80148, true),
  ('TCD1401', 'TCD14', 'Ouara', '{}', 20.896627, 13.70904, true),
  ('TCD1402', 'TCD14', 'Djourf Al Ahmar', '{}', 20.596743, 12.324101, true),
  ('TCD1403', 'TCD14', 'Assoungha', '{}', 21.954275, 13.453965, true),
  ('TCD1501', 'TCD15', 'Bahr Azoum', '{}', 20.372911, 10.973543, true),
  ('TCD1502', 'TCD15', 'Aboudeia', '{}', 19.461022, 11.547624, true),
  ('TCD1503', 'TCD15', 'Haraze Mangueigne', '{}', 21.293874, 10.408154, true),
  ('TCD1601', 'TCD16', 'Tandjilé Est', '{}', 16.786934, 9.657014, true),
  ('TCD1602', 'TCD16', 'Tandjilé Ouest', '{}', 15.791198, 9.363243, true),
  ('TCD1603', 'TCD16', 'Tandjilé Centre', '{}', 16.18546, 9.299063, true),
  ('TCD1701', 'TCD17', 'Biltine', '{}', 20.529963, 14.945235, true),
  ('TCD1702', 'TCD17', 'Dar Tama', '{}', 21.960726, 14.450733, true),
  ('TCD1703', 'TCD17', 'Kobé', '{}', 22.427002, 15.074868, true),
  ('TCD1704', 'TCD17', 'Megri', '{}', 21.867131, 15.359646, true),
  ('TCD1801', 'TCD18', 'N''Djamena', '{}', 15.048157, 12.124983, true),
  ('TCD1901', 'TCD19', 'Barh El Gazel Sud', '{}', 16.557118, 13.695364, true),
  ('TCD1902', 'TCD19', 'Barh El Gazel Nord', '{}', 17.015337, 14.77347, true),
  ('TCD1903', 'TCD19', 'Barh El Gazel Ouest', '{}', 16.247776, 13.278699, true),
  ('TCD2001', 'TCD20', 'Amdjarass', '{}', 23.180401, 17.989586, true),
  ('TCD2002', 'TCD20', 'Wadi Hawar', '{}', 22.713238, 15.805304, true),
  ('TCD2101', 'TCD21', 'Kimiti', '{}', 21.875151, 11.880039, true),
  ('TCD2102', 'TCD21', 'Abdi', '{}', 21.212616, 12.909347, true),
  ('TCD2201', 'TCD22', 'Tibesti Est', '{}', 19.004029, 20.774762, true),
  ('TCD2202', 'TCD22', 'Tibesti Ouest', '{}', 16.575031, 20.143701, true),
  ('TCD2301', 'TCD23', 'Fada', '{}', 20.962391, 18.256149, true),
  ('TCD2302', 'TCD23', 'Mourtcha', '{}', 20.909031, 16.345096, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'province'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'TD'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;
