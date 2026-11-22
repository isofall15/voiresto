-- Subdivisions administratives de CG : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/cg.json : ne pas modifier à la main (relancer « npm run geo:build -- CG »).
-- Source : Congo - Subnational Administrative Boundaries.
-- Éditeur : OCHA Field Information Services Section (FISS) ; origine des données : Global Administrative Unit Layers (GAUL).
-- Page : https://data.humdata.org/dataset/cod-ab-cog
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v01, valide au 2019-06-17 ; récupérée le 2026-11-22 ; empreinte SHA-256 du fichier : da66fa30fec9fd8916e0af4b721196fefc751c92ca3f521863949e3535cd856c.
-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.
-- L'activation du pays (countries.is_active) est une décision d'exploitation : elle n'est écrite ni ici ni à chaque rejeu.

-- Niveaux administratifs du pays (nom local de chaque niveau).
insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)
select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required
from public.countries as c
cross join (values
  (1, 'departement', '{"fr":"Département"}', 'department', true),
  (2, 'district', '{"fr":"District"}', 'arrondissement', true)
) as v (depth, code, labels, hierarchy_level, is_required)
where c.iso2 = 'CG'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- Département : 12 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'Congo - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Global Administrative Unit Layers (GAUL)', 'v01, valide au 2019-06-17',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'departement'
cross join (values
  ('CG01', null, 'Bouenza', '{}', 13.502698, -4.131154, true),
  ('CG02', null, 'Brazzaville', '{}', 15.266937, -4.234904, true),
  ('CG03', null, 'Cuvette', '{}', 16.295089, -0.543172, true),
  ('CG04', null, 'Cuvette-Ouest', '{}', 14.638193, -0.326009, true),
  ('CG05', null, 'Kouilou', '{}', 12.040019, -4.255358, true),
  ('CG06', null, 'Lekoumou', '{}', 13.635631, -3.090874, true),
  ('CG07', null, 'Likouala', '{}', 17.360647, 1.482579, true),
  ('CG08', null, 'Niari', '{}', 12.364052, -3.361658, true),
  ('CG09', null, 'Plateaux', '{}', 15.426233, -2.024166, true),
  ('CG10', null, 'Point-Noire', '{}', 11.8971, -4.8042, true),
  ('CG11', null, 'Pool', '{}', 15.12026, -3.818538, true),
  ('CG12', null, 'Sangha', '{}', 15.59318, 1.368965, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
where c.iso2 = 'CG'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;

-- District : 89 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'Congo - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Global Administrative Unit Layers (GAUL)', 'v01, valide au 2019-06-17',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'district'
cross join (values
  ('CG0101', 'CG01', 'Boko-Songho', '{}', 13.552563, -4.546098, true),
  ('CG0102', 'CG01', 'Kingoue', '{}', 14.137813, -3.750362, true),
  ('CG0103', 'CG01', 'Loudima', '{}', 13.054857, -3.983926, true),
  ('CG0104', 'CG01', 'Mabombo', '{}', 13.672424, -4.022614, true),
  ('CG0105', 'CG01', 'Madingou', '{}', 13.653246, -4.265949, true),
  ('CG0106', 'CG01', 'Mfouati', '{}', 13.822649, -4.38276, true),
  ('CG0107', 'CG01', 'Mouyondzi', '{}', 13.963166, -3.968903, true),
  ('CG0108', 'CG01', 'Nkayi', '{}', 13.284067, -4.248115, true),
  ('CG0109', 'CG01', 'Tsiaki', '{}', 13.885161, -3.720716, true),
  ('CG0110', 'CG01', 'Yamba', '{}', 14.003056, -4.152673, true),
  ('CG0201', 'CG02', 'Brazzaville', '{}', 15.266937, -4.234904, true),
  ('CG0301', 'CG03', 'Boundji', '{}', 15.290945, -0.879011, true),
  ('CG0302', 'CG03', 'Loukolela', '{}', 17.193129, -0.376486, true),
  ('CG0303', 'CG03', 'Makoua', '{}', 15.578848, 0.113371, true),
  ('CG0304', 'CG03', 'Mossaka', '{}', 16.661921, -0.706441, true),
  ('CG0305', 'CG03', 'Ngoko', '{}', 15.266758, -0.630278, true),
  ('CG0306', 'CG03', 'Ntokou', '{}', 16.110953, 0.089183, true),
  ('CG0307', 'CG03', 'Owando', '{}', 15.885711, -0.518282, true),
  ('CG0308', 'CG03', 'Oyo', '{}', 15.969708, -1.041489, true),
  ('CG0309', 'CG03', 'Tchikapika', '{}', 16.315586, -1.167901, true),
  ('CG0401', 'CG04', 'Etoumbi', '{}', 14.752152, -0.25904, true),
  ('CG0402', 'CG04', 'Ewo', '{}', 14.747139, -0.979491, true),
  ('CG0403', 'CG04', 'Kelle', '{}', 14.281486, -0.029895, true),
  ('CG0404', 'CG04', 'Mbama', '{}', 14.924745, -0.49218, true),
  ('CG0405', 'CG04', 'Mbomo', '{}', 14.7081, 0.721879, true),
  ('CG0406', 'CG04', 'Okoyo', '{}', 14.756212, -1.548669, true),
  ('CG0501', 'CG05', 'Hinda', '{}', 11.982214, -4.666723, true),
  ('CG0502', 'CG05', 'Kakameoka', '{}', 12.06388, -4.159569, true),
  ('CG0503', 'CG05', 'Madingo-Kayes', '{}', 11.734359, -4.004332, true),
  ('CG0504', 'CG05', 'Mvouti', '{}', 12.474598, -4.392055, true),
  ('CG0505', 'CG05', 'Nzambi', '{}', 11.417019, -3.890389, true),
  ('CG0506', 'CG05', 'Tchiamba-Nzassi', '{}', 12.100206, -4.851905, true),
  ('CG0601', 'CG06', 'Bambama', '{}', 13.518351, -2.501166, true),
  ('CG0602', 'CG06', 'Komono', '{}', 13.371443, -2.968292, true),
  ('CG0603', 'CG06', 'Mayeye', '{}', 13.65663, -3.604211, true),
  ('CG0604', 'CG06', 'Sibiti', '{}', 13.113484, -3.655135, true),
  ('CG0605', 'CG06', 'Zanaga', '{}', 13.923118, -3.019476, true),
  ('CG0701', 'CG07', 'Betou', '{}', 18.370058, 3.031135, true),
  ('CG0702', 'CG07', 'Bouanila', '{}', 17.237079, 0.651261, true),
  ('CG0703', 'CG07', 'Dongou', '{}', 17.489806, 2.401305, true),
  ('CG0704', 'CG07', 'Enyelle', '{}', 17.4236, 2.947561, true),
  ('CG0705', 'CG07', 'Epena', '{}', 17.291043, 1.739124, true),
  ('CG0706', 'CG07', 'Impfondo', '{}', 17.89144, 1.339348, true),
  ('CG0707', 'CG07', 'Liranga', '{}', 17.652403, 0.025886, true),
  ('CG0801', 'CG08', 'Banba', '{}', 12.09256, -3.673314, true),
  ('CG0802', 'CG08', 'Divenie', '{}', 12.114871, -2.603147, true),
  ('CG0803', 'CG08', 'Kibangou', '{}', 12.248466, -3.252237, true),
  ('CG0804', 'CG08', 'Kimongo', '{}', 13.163254, -4.529608, true),
  ('CG0805', 'CG08', 'Londela-Kayes', '{}', 13.40653, -4.706712, true),
  ('CG0806', 'CG08', 'Louvakou', '{}', 12.626674, -4.048535, true),
  ('CG0807', 'CG08', 'Makabana', '{}', 12.571638, -3.571595, true),
  ('CG0808', 'CG08', 'Mayoko', '{}', 12.754136, -2.36282, true),
  ('CG0809', 'CG08', 'Mbinda', '{}', 12.826395, -2.052561, true),
  ('CG0810', 'CG08', 'Moungoundou-Nord', '{}', 12.607008, -1.983513, true),
  ('CG0811', 'CG08', 'Moungoundou-Sud', '{}', 12.699835, -2.662891, true),
  ('CG0812', 'CG08', 'Moutamba', '{}', 12.611954, -3.098313, true),
  ('CG0813', 'CG08', 'Nyanga', '{}', 11.786265, -2.720463, true),
  ('CG0814', 'CG08', 'Yaya', '{}', 12.989667, -3.034313, true),
  ('CG0901', 'CG09', 'Abala', '{}', 15.45805, -1.497962, true),
  ('CG0902', 'CG09', 'Allembe', '{}', 15.229116, -1.37434, true),
  ('CG0903', 'CG09', 'Djambala', '{}', 14.783372, -2.663345, true),
  ('CG0904', 'CG09', 'Gamboma', '{}', 15.874182, -1.905561, true),
  ('CG0905', 'CG09', 'Lekana', '{}', 14.501792, -2.214428, true),
  ('CG0906', 'CG09', 'Makotimpoko', '{}', 16.401411, -1.749258, true),
  ('CG0907', 'CG09', 'Mbon', '{}', 15.010539, -1.984574, true),
  ('CG0908', 'CG09', 'Mpouya', '{}', 16.018937, -2.618104, true),
  ('CG0909', 'CG09', 'Ngo', '{}', 15.514562, -2.543898, true),
  ('CG0910', 'CG09', 'Ollombo', '{}', 15.921133, -1.269691, true),
  ('CG0911', 'CG09', 'Ongogni', '{}', 15.968557, -1.550214, true),
  ('CG1001', 'CG10', 'Pointe-Noire', '{}', 11.8971, -4.8042, true),
  ('CG1101', 'CG11', 'Boko', '{}', 14.727465, -4.712197, true),
  ('CG1102', 'CG11', 'Goma-Tsetse', '{}', 15.120259, -4.13944, true),
  ('CG1103', 'CG11', 'Ignie', '{}', 15.536128, -3.89569, true),
  ('CG1104', 'CG11', 'Kimba', '{}', 14.236347, -3.295701, true),
  ('CG1105', 'CG11', 'Kindamba', '{}', 14.4587, -3.77599, true),
  ('CG1106', 'CG11', 'Kinkala', '{}', 14.815789, -4.252469, true),
  ('CG1107', 'CG11', 'Louingui', '{}', 14.671618, -4.505255, true),
  ('CG1108', 'CG11', 'Loumo', '{}', 14.491334, -4.692369, true),
  ('CG1109', 'CG11', 'Mayama', '{}', 14.968521, -3.54009, true),
  ('CG1110', 'CG11', 'Mbandza-Ndounga', '{}', 14.951563, -4.508082, true),
  ('CG1111', 'CG11', 'Mindouli', '{}', 14.361483, -4.226183, true),
  ('CG1112', 'CG11', 'Ngabe', '{}', 15.761177, -3.315391, true),
  ('CG1113', 'CG11', 'Vindza', '{}', 14.568119, -3.184427, true),
  ('CG1201', 'CG12', 'Mokeko', '{}', 16.139562, 1.384074, true),
  ('CG1202', 'CG12', 'Ngbala', '{}', 14.721579, 2.005318, true),
  ('CG1203', 'CG12', 'Ouesso', '{}', 16.052239, 1.613109, true),
  ('CG1204', 'CG12', 'Pikounda', '{}', 16.467466, 0.568963, true),
  ('CG1205', 'CG12', 'Sembe', '{}', 14.862715, 1.689645, true),
  ('CG1206', 'CG12', 'Souanke', '{}', 13.761239, 1.714925, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'departement'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'CG'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;
