-- Subdivisions administratives de BJ : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/bj.json : ne pas modifier à la main (relancer « npm run geo:build -- BJ »).
-- Source : Benin - Subnational Administrative Boundaries.
-- Éditeur : OCHA Field Information Services Section (FISS) ; origine des données : Secondary Administrative Level Boundary (SALB) Project, OCHA ROWCA.
-- Page : https://data.humdata.org/dataset/cod-ab-ben
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v01, valide au 2019-08-16 ; récupérée le 2026-11-22 ; empreinte SHA-256 du fichier : e0f02c361977aafce83b5e0a827f7024691cf3d0ad3db7b7f1f6db245398aa49.
-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.
-- L'activation du pays (countries.is_active) est une décision d'exploitation : elle n'est écrite ni ici ni à chaque rejeu.

-- Niveaux administratifs du pays (nom local de chaque niveau).
insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)
select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required
from public.countries as c
cross join (values
  (1, 'departement', '{"fr":"Département"}', 'department', true),
  (2, 'commune', '{"fr":"Commune"}', 'commune', true)
) as v (depth, code, labels, hierarchy_level, is_required)
where c.iso2 = 'BJ'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- Département : 12 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'Benin - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Secondary Administrative Level Boundary (SALB) Project, OCHA ROWCA', 'v01, valide au 2019-08-16',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'departement'
cross join (values
  ('BJ01', null, 'Alibori', '{}', 2.763106, 11.459223, true),
  ('BJ02', null, 'Atacora', '{}', 1.520397, 10.701603, true),
  ('BJ03', null, 'Atlantique', '{}', 2.202056, 6.630242, true),
  ('BJ04', null, 'Borgou', '{}', 2.760739, 9.705867, true),
  ('BJ05', null, 'Collines', '{}', 2.183249, 8.110868, true),
  ('BJ06', null, 'Couffo', '{}', 1.757508, 7.098472, true),
  ('BJ07', null, 'Donga', '{}', 1.713157, 9.257165, true),
  ('BJ08', null, 'Littoral', '{}', 2.425195, 6.37227, true),
  ('BJ09', null, 'Mono', '{}', 1.839117, 6.502226, true),
  ('BJ10', null, 'Oueme', '{}', 2.490394, 6.6528, true),
  ('BJ11', null, 'Plateau', '{}', 2.640984, 7.098872, true),
  ('BJ12', null, 'Zou', '{}', 2.124994, 7.286213, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
where c.iso2 = 'BJ'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;

-- Commune : 77 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'Benin - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Secondary Administrative Level Boundary (SALB) Project, OCHA ROWCA', 'v01, valide au 2019-08-16',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'commune'
cross join (values
  ('BJ0101', 'BJ01', 'Banikoara', '{}', 2.483058, 11.32439, true),
  ('BJ0102', 'BJ01', 'Gogounou', '{}', 2.711921, 10.849802, true),
  ('BJ0103', 'BJ01', 'Kandi', '{}', 3.039772, 11.278653, true),
  ('BJ0104', 'BJ01', 'Karimama', '{}', 2.711352, 11.911917, true),
  ('BJ0105', 'BJ01', 'Malanville', '{}', 3.24784, 11.642255, true),
  ('BJ0106', 'BJ01', 'Segbana', '{}', 3.504237, 10.969185, true),
  ('BJ0201', 'BJ02', 'Boukombe', '{}', 1.10537, 10.220287, true),
  ('BJ0202', 'BJ02', 'Kerou', '{}', 2.002579, 10.968141, true),
  ('BJ0203', 'BJ02', 'Kobli', '{}', 0.930441, 10.472104, true),
  ('BJ0204', 'BJ02', 'Kouande', '{}', 1.765036, 10.424084, true),
  ('BJ0205', 'BJ02', 'Materi', '{}', 1.057958, 10.814732, true),
  ('BJ0206', 'BJ02', 'Natitingou', '{}', 1.377217, 10.225627, true),
  ('BJ0207', 'BJ02', 'Pehunco', '{}', 2.036635, 10.289039, true),
  ('BJ0208', 'BJ02', 'Tanguieta', '{}', 1.397135, 10.94897, true),
  ('BJ0209', 'BJ02', 'Toucountouna', '{}', 1.479714, 10.543061, true),
  ('BJ0301', 'BJ03', 'Abomey-Calavi', '{}', 2.325246, 6.521739, true),
  ('BJ0302', 'BJ03', 'Allada', '{}', 2.114891, 6.682951, true),
  ('BJ0303', 'BJ03', 'Kpomasse', '{}', 2.027121, 6.480439, true),
  ('BJ0304', 'BJ03', 'Ouidah', '{}', 2.142187, 6.389011, true),
  ('BJ0305', 'BJ03', 'So-Ava', '{}', 2.452127, 6.515712, true),
  ('BJ0306', 'BJ03', 'Toffo', '{}', 2.182464, 6.844575, true),
  ('BJ0307', 'BJ03', 'Tori-Bossito', '{}', 2.151416, 6.529583, true),
  ('BJ0308', 'BJ03', 'Ze', '{}', 2.321898, 6.763276, true),
  ('BJ0401', 'BJ04', 'Bembereke', '{}', 2.748035, 10.24293, true),
  ('BJ0402', 'BJ04', 'Kalale', '{}', 3.30575, 10.362622, true),
  ('BJ0403', 'BJ04', 'N''Dali', '{}', 2.465092, 9.684101, true),
  ('BJ0404', 'BJ04', 'Nikki', '{}', 3.217637, 9.941001, true),
  ('BJ0405', 'BJ04', 'Parakou', '{}', 2.601007, 9.350512, true),
  ('BJ0406', 'BJ04', 'Perere', '{}', 3.015896, 9.59553, true),
  ('BJ0407', 'BJ04', 'Sinende', '{}', 2.360237, 10.245225, true),
  ('BJ0408', 'BJ04', 'Tchaourou', '{}', 2.547694, 9.224724, true),
  ('BJ0501', 'BJ05', 'Bante', '{}', 1.864875, 8.346886, true),
  ('BJ0502', 'BJ05', 'Dassa-Zoume', '{}', 2.263702, 7.691019, true),
  ('BJ0503', 'BJ05', 'Glazoue', '{}', 2.237998, 8.164451, true),
  ('BJ0504', 'BJ05', 'Ouesse', '{}', 2.532594, 8.44847, true),
  ('BJ0505', 'BJ05', 'Savalou', '{}', 1.866295, 7.884705, true),
  ('BJ0506', 'BJ05', 'Save', '{}', 2.542503, 8.008012, true),
  ('BJ0601', 'BJ06', 'Aplahoue', '{}', 1.73229, 7.191532, true),
  ('BJ0602', 'BJ06', 'Djakotomey', '{}', 1.682072, 6.871856, true),
  ('BJ0603', 'BJ06', 'Dogbo', '{}', 1.774666, 6.783338, true),
  ('BJ0604', 'BJ06', 'Klouekanme', '{}', 1.822861, 7.068183, true),
  ('BJ0605', 'BJ06', 'Lalo', '{}', 1.965533, 6.872718, true),
  ('BJ0606', 'BJ06', 'Toviklin', '{}', 1.815478, 6.900152, true),
  ('BJ0701', 'BJ07', 'Bassila', '{}', 1.910646, 8.969077, true),
  ('BJ0702', 'BJ07', 'Djougou', '{}', 1.821688, 9.694839, true),
  ('BJ0703', 'BJ07', 'Copargo', '{}', 1.548556, 9.876701, true),
  ('BJ0704', 'BJ07', 'Ouake', '{}', 1.440361, 9.608349, true),
  ('BJ0800', 'BJ08', 'Cotonou', '{}', 2.425195, 6.37227, true),
  ('BJ0901', 'BJ09', 'Athieme', '{}', 1.71652, 6.561694, true),
  ('BJ0902', 'BJ09', 'Bopa', '{}', 1.929289, 6.63204, true),
  ('BJ0903', 'BJ09', 'Come', '{}', 1.885014, 6.420756, true),
  ('BJ0904', 'BJ09', 'Grand-Popo', '{}', 1.867931, 6.354178, true),
  ('BJ0905', 'BJ09', 'Houeyogbe', '{}', 1.848308, 6.553869, true),
  ('BJ0906', 'BJ09', 'Lokossa', '{}', 1.69918, 6.691279, true),
  ('BJ1001', 'BJ10', 'Adjarra', '{}', 2.687731, 6.485182, true),
  ('BJ1002', 'BJ10', 'Adjohoun', '{}', 2.495928, 6.705048, true),
  ('BJ1003', 'BJ10', 'Aguegues', '{}', 2.53986, 6.475982, true),
  ('BJ1004', 'BJ10', 'Akpo-Misserete', '{}', 2.591061, 6.572483, true),
  ('BJ1005', 'BJ10', 'Avrankou', '{}', 2.65159, 6.564714, true),
  ('BJ1006', 'BJ10', 'Bonou', '{}', 2.481803, 6.876785, true),
  ('BJ1007', 'BJ10', 'Dangbo', '{}', 2.501501, 6.571943, true),
  ('BJ1008', 'BJ10', 'Porto-Novo', '{}', 2.620291, 6.484028, true),
  ('BJ1009', 'BJ10', 'Seme-Kpodji', '{}', 2.598673, 6.403446, true),
  ('BJ1101', 'BJ11', 'Adja-Ouere', '{}', 2.595494, 7.014534, true),
  ('BJ1102', 'BJ11', 'Ifangni', '{}', 2.69895, 6.638248, true),
  ('BJ1103', 'BJ11', 'Ketou', '{}', 2.606175, 7.432666, true),
  ('BJ1104', 'BJ11', 'Pobe', '{}', 2.67325, 7.080369, true),
  ('BJ1105', 'BJ11', 'Sakete', '{}', 2.658495, 6.771004, true),
  ('BJ1201', 'BJ12', 'Abomey', '{}', 1.972786, 7.180098, true),
  ('BJ1202', 'BJ12', 'Agbangnizoun', '{}', 1.961804, 7.075551, true),
  ('BJ1203', 'BJ12', 'Bohicon', '{}', 2.063904, 7.199569, true),
  ('BJ1204', 'BJ12', 'Cove', '{}', 2.285739, 7.321821, true),
  ('BJ1205', 'BJ12', 'Djidja', '{}', 1.976259, 7.401986, true),
  ('BJ1206', 'BJ12', 'Ouinhi', '{}', 2.485963, 7.07616, true),
  ('BJ1207', 'BJ12', 'Za-Kpota', '{}', 2.186085, 7.232197, true),
  ('BJ1208', 'BJ12', 'Zagnanado', '{}', 2.420984, 7.258471, true),
  ('BJ1209', 'BJ12', 'Zogbodomey', '{}', 2.197321, 7.026194, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'departement'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'BJ'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;
