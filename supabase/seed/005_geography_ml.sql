-- Subdivisions administratives de ML : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/ml.json : ne pas modifier à la main (relancer « npm run geo:build -- ML »).
-- Source : Mali - Subnational Administrative Boundaries.
-- Éditeur : OCHA Field Information Services Section (FISS) ; origine des données : Mali Institut Géographique  (IGM).
-- Page : https://data.humdata.org/dataset/cod-ab-mli
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v03, valide au 2025-09-04 ; récupérée le 2026-11-22 ; empreinte SHA-256 du fichier : 7268a6f7e9b23c96bc13a190532c3255614411b8cde9b0197625f2173ad83aa2.
-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.
-- L'activation du pays (countries.is_active) est une décision d'exploitation : elle n'est écrite ni ici ni à chaque rejeu.

-- Niveaux administratifs du pays (nom local de chaque niveau).
insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)
select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required
from public.countries as c
cross join (values
  (1, 'region', '{"fr":"Région"}', 'region', true),
  (2, 'cercle', '{"fr":"Cercle"}', 'department', true)
) as v (depth, code, labels, hierarchy_level, is_required)
where c.iso2 = 'ML'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- Région : 20 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'Mali - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Mali Institut Géographique  (IGM)', 'v03, valide au 2025-09-04',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'region'
cross join (values
  ('ML01', null, 'Kayes', '{}', null, null, true),
  ('ML02', null, 'Koulikoro', '{}', null, null, true),
  ('ML03', null, 'Sikasso', '{}', null, null, true),
  ('ML04', null, 'Segou', '{}', null, null, true),
  ('ML05', null, 'Mopti', '{}', null, null, true),
  ('ML06', null, 'Timbuktu', '{"fr":"Tombouctou"}', null, null, true),
  ('ML07', null, 'Gao', '{}', null, null, true),
  ('ML08', null, 'Kidal', '{}', null, null, true),
  ('ML09', null, 'Taoudenni', '{}', null, null, true),
  ('ML10', null, 'Ménaka', '{}', null, null, true),
  ('ML11', null, 'Nioro', '{}', null, null, true),
  ('ML12', null, 'Kita', '{}', null, null, true),
  ('ML13', null, 'Dioïla', '{}', null, null, true),
  ('ML14', null, 'Nara', '{}', null, null, true),
  ('ML15', null, 'Bougouni', '{}', null, null, true),
  ('ML16', null, 'Koutiala', '{}', null, null, true),
  ('ML17', null, 'San', '{}', null, null, true),
  ('ML18', null, 'Douentza', '{}', null, null, true),
  ('ML19', null, 'Bandiagara', '{}', null, null, true),
  ('ML20', null, 'Bamako', '{}', null, null, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
where c.iso2 = 'ML'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;

-- Cercle : 160 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'Mali - Subnational Administrative Boundaries — OCHA Field Information Services Section (FISS) ; origine des données : Mali Institut Géographique  (IGM)', 'v03, valide au 2025-09-04',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,
  v.is_active
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'cercle'
cross join (values
  ('ML0101', 'ML01', 'Kayes', '{}', null, null, true),
  ('ML0102', 'ML01', 'Bafoulebe', '{"fr":"Bafoulabé"}', null, null, true),
  ('ML0103', 'ML01', 'Yelimane', '{"fr":"Yélimané"}', null, null, true),
  ('ML0104', 'ML01', 'Kenieba', '{"fr":"Kéniéba"}', null, null, true),
  ('ML0105', 'ML01', 'Ambididi', '{"fr":"Ambidédi"}', null, null, true),
  ('ML0106', 'ML01', 'Aourou', '{}', null, null, true),
  ('ML0107', 'ML01', 'Diamou', '{}', null, null, true),
  ('ML0108', 'ML01', 'Oussoubidiagna', '{}', null, null, true),
  ('ML0109', 'ML01', 'Segala', '{"fr":"Ségala"}', null, null, true),
  ('ML0110', 'ML01', 'Sadiola', '{}', null, null, true),
  ('ML0201', 'ML02', 'Koulikoro', '{}', null, null, true),
  ('ML0202', 'ML02', 'Banamba', '{}', null, null, true),
  ('ML0203', 'ML02', 'Kangaba', '{}', null, null, true),
  ('ML0204', 'ML02', 'Kati', '{}', null, null, true),
  ('ML0205', 'ML02', 'Kolokani', '{}', null, null, true),
  ('ML0206', 'ML02', 'Nyamina', '{}', null, null, true),
  ('ML0207', 'ML02', 'Siby', '{}', null, null, true),
  ('ML0208', 'ML02', 'Neguela', '{}', null, null, true),
  ('ML0301', 'ML03', 'Sikasso', '{}', null, null, true),
  ('ML0302', 'ML03', 'Kadiolo', '{}', null, null, true),
  ('ML0303', 'ML03', 'Danderesso', '{}', null, null, true),
  ('ML0304', 'ML03', 'Kignan', '{}', null, null, true),
  ('ML0305', 'ML03', 'Klela', '{}', null, null, true),
  ('ML0306', 'ML03', 'Lobougoula', '{}', null, null, true),
  ('ML0307', 'ML03', 'Loulouni', '{}', null, null, true),
  ('ML0308', 'ML03', 'Niena', '{}', null, null, true),
  ('ML0401', 'ML04', 'Segou', '{}', null, null, true),
  ('ML0402', 'ML04', 'Bla', '{}', null, null, true),
  ('ML0403', 'ML04', 'Baraoueli', '{}', null, null, true),
  ('ML0404', 'ML04', 'Niono', '{}', null, null, true),
  ('ML0405', 'ML04', 'Macina', '{}', null, null, true),
  ('ML0406', 'ML04', 'Dioro', '{}', null, null, true),
  ('ML0407', 'ML04', 'Farako', '{}', null, null, true),
  ('ML0408', 'ML04', 'Nampala', '{}', null, null, true),
  ('ML0409', 'ML04', 'Sokolo', '{}', null, null, true),
  ('ML0410', 'ML04', 'Markala', '{}', null, null, true),
  ('ML0411', 'ML04', 'Sarro', '{}', null, null, true),
  ('ML0501', 'ML05', 'Mopti', '{}', null, null, true),
  ('ML0502', 'ML05', 'Djenne', '{"fr":"Djenné"}', null, null, true),
  ('ML0503', 'ML05', 'Tenenkou', '{"fr":"Ténenkou"}', null, null, true),
  ('ML0504', 'ML05', 'Youwarou', '{}', null, null, true),
  ('ML0505', 'ML05', 'Konna', '{}', null, null, true),
  ('ML0506', 'ML05', 'Korientze', '{"fr":"Korientzé"}', null, null, true),
  ('ML0507', 'ML05', 'Sofara', '{}', null, null, true),
  ('ML0508', 'ML05', 'Togueré-Coumbé', '{"fr":"Toguéré-Coumbé"}', null, null, true),
  ('ML0601', 'ML06', 'Timbuktu', '{"fr":"Tombouctou"}', null, null, true),
  ('ML0602', 'ML06', 'Goundam', '{}', null, null, true),
  ('ML0603', 'ML06', 'Dire', '{"fr":"Diré"}', null, null, true),
  ('ML0604', 'ML06', 'Soumpi', '{}', null, null, true),
  ('ML0605', 'ML06', 'Rharous', '{}', null, null, true),
  ('ML0606', 'ML06', 'Bintagoungou', '{}', null, null, true),
  ('ML0607', 'ML06', 'Sarafere', '{"fr":"Saraféré"}', null, null, true),
  ('ML0608', 'ML06', 'Bambara-Maoude', '{"fr":"Bambara-Maoudé"}', null, null, true),
  ('ML0609', 'ML06', 'Lere', '{"fr":"Léré"}', null, null, true),
  ('ML0610', 'ML06', 'Gossi', '{}', null, null, true),
  ('ML0611', 'ML06', 'Tonka', '{}', null, null, true),
  ('ML0612', 'ML06', 'Ber', '{}', null, null, true),
  ('ML0613', 'ML06', 'Gargando', '{}', null, null, true),
  ('ML0701', 'ML07', 'Gao', '{}', null, null, true),
  ('ML0702', 'ML07', 'Bourem', '{}', null, null, true),
  ('ML0703', 'ML07', 'Ansongo', '{}', null, null, true),
  ('ML0704', 'ML07', 'Almoustrat', '{}', null, null, true),
  ('ML0705', 'ML07', 'Bamba', '{}', null, null, true),
  ('ML0706', 'ML07', 'Ouattagouna', '{}', null, null, true),
  ('ML0707', 'ML07', 'Sony Aliber', '{}', null, null, true),
  ('ML0708', 'ML07', 'Djebock', '{}', null, null, true),
  ('ML0709', 'ML07', 'Talataye', '{}', null, null, true),
  ('ML0710', 'ML07', 'Tessit', '{"fr":"Téssit"}', null, null, true),
  ('ML0711', 'ML07', 'Ntillit', '{"fr":"N''tillit"}', null, null, true),
  ('ML0712', 'ML07', 'Gabero', '{"fr":"Gabéro"}', null, null, true),
  ('ML0713', 'ML07', 'Ersane', '{}', null, null, true),
  ('ML0714', 'ML07', 'Tabankort', '{}', null, null, true),
  ('ML0715', 'ML07', 'Tin-Aouker', '{}', null, null, true),
  ('ML0716', 'ML07', 'Kassambere', '{"fr":"Kassambéré"}', null, null, true),
  ('ML0801', 'ML08', 'Kidal', '{}', null, null, true),
  ('ML0802', 'ML08', 'Abelbara', '{"fr":"AbeÏbara"}', null, null, true),
  ('ML0803', 'ML08', 'Tin-Essako', '{}', null, null, true),
  ('ML0804', 'ML08', 'Tessalit', '{}', null, null, true),
  ('ML0805', 'ML08', 'Achibogho', '{}', null, null, true),
  ('ML0806', 'ML08', 'Anefi', '{"fr":"Anéfif"}', null, null, true),
  ('ML0807', 'ML08', 'Timetrine', '{"fr":"Timétrine"}', null, null, true),
  ('ML0808', 'ML08', 'Aguelhoc', '{"fr":"Aguel-Hoc"}', null, null, true),
  ('ML0809', 'ML08', 'Takalote', '{}', null, null, true),
  ('ML0901', 'ML09', 'Taoudenni', '{}', null, null, true),
  ('ML0902', 'ML09', 'Araouane', '{}', null, null, true),
  ('ML0903', 'ML09', 'Foum-Elba', '{}', null, null, true),
  ('ML0904', 'ML09', 'Bou-Djebeha', '{"fr":"Boû-Djebeha"}', null, null, true),
  ('ML0905', 'ML09', 'Al-Ourche', '{}', null, null, true),
  ('ML0906', 'ML09', 'Achouratt', '{}', null, null, true),
  ('ML1001', 'ML10', 'Menaka', '{"fr":"Ménaka"}', null, null, true),
  ('ML1002', 'ML10', 'Tidermene', '{"fr":"Tidermène"}', null, null, true),
  ('ML1003', 'ML10', 'Inekar', '{"fr":"Inékar"}', null, null, true),
  ('ML1004', 'ML10', 'Anderamboukane', '{"fr":"Andéramboukane"}', null, null, true),
  ('ML1005', 'ML10', 'Anouzagrene', '{"fr":"Anouzagrène"}', null, null, true),
  ('ML1006', 'ML10', 'Inlamawane (Fanfi)', '{}', null, null, true),
  ('ML1101', 'ML11', 'Nioro', '{}', null, null, true),
  ('ML1102', 'ML11', 'Diema', '{}', null, null, true),
  ('ML1103', 'ML11', 'Diangounte Camara', '{}', null, null, true),
  ('ML1104', 'ML11', 'Sandare', '{}', null, null, true),
  ('ML1105', 'ML11', 'Troungoumbe', '{}', null, null, true),
  ('ML1106', 'ML11', 'Bema', '{}', null, null, true),
  ('ML1201', 'ML12', 'Kita', '{}', null, null, true),
  ('ML1202', 'ML12', 'Sagabari', '{}', null, null, true),
  ('ML1203', 'ML12', 'Sebekoro', '{"fr":"Sébékoro"}', null, null, true),
  ('ML1204', 'ML12', 'Toukoto', '{}', null, null, true),
  ('ML1205', 'ML12', 'Sefeto', '{"fr":"Séféto"}', null, null, true),
  ('ML1206', 'ML12', 'Sirakoro', '{}', null, null, true),
  ('ML1301', 'ML13', 'Dioila', '{"fr":"Dioïla"}', null, null, true),
  ('ML1302', 'ML13', 'Banco', '{}', null, null, true),
  ('ML1303', 'ML13', 'Beleko', '{"fr":"Béléko"}', null, null, true),
  ('ML1304', 'ML13', 'Fana', '{}', null, null, true),
  ('ML1305', 'ML13', 'Massigui', '{}', null, null, true),
  ('ML1306', 'ML13', 'Mena', '{"fr":"Ména"}', null, null, true),
  ('ML1401', 'ML14', 'Nara', '{}', null, null, true),
  ('ML1402', 'ML14', 'Balle', '{"fr":"Ballé"}', null, null, true),
  ('ML1403', 'ML14', 'Dilly', '{}', null, null, true),
  ('ML1404', 'ML14', 'Mourdiah', '{}', null, null, true),
  ('ML1405', 'ML14', 'Guire', '{"fr":"Guiré"}', null, null, true),
  ('ML1406', 'ML14', 'Fallou', '{}', null, null, true),
  ('ML1501', 'ML15', 'Bougouni', '{}', null, null, true),
  ('ML1502', 'ML15', 'Yanfolila', '{}', null, null, true),
  ('ML1503', 'ML15', 'Kolondieba', '{"fr":"Kolondièba"}', null, null, true),
  ('ML1504', 'ML15', 'Garalo', '{}', null, null, true),
  ('ML1505', 'ML15', 'Koumantou', '{}', null, null, true),
  ('ML1506', 'ML15', 'Selingue', '{"fr":"Sélingué"}', null, null, true),
  ('ML1507', 'ML15', 'Ouelessebougou', '{}', null, null, true),
  ('ML1508', 'ML15', 'Kadiana', '{}', null, null, true),
  ('ML1509', 'ML15', 'Fakola', '{}', null, null, true),
  ('ML1510', 'ML15', 'Dogo', '{}', null, null, true),
  ('ML1601', 'ML16', 'Koutiala', '{}', null, null, true),
  ('ML1602', 'ML16', 'Yorosso', '{}', null, null, true),
  ('ML1603', 'ML16', 'M’Pessoba', '{"fr":"M’Péssoba"}', null, null, true),
  ('ML1604', 'ML16', 'Molobala', '{}', null, null, true),
  ('ML1605', 'ML16', 'Koury', '{}', null, null, true),
  ('ML1606', 'ML16', 'Konseguel a', '{"fr":"Konséguéla"}', null, null, true),
  ('ML1607', 'ML16', 'Kouniana', '{}', null, null, true),
  ('ML1608', 'ML16', 'Zangasso', '{}', null, null, true),
  ('ML1701', 'ML17', 'San', '{}', null, null, true),
  ('ML1702', 'ML17', 'Tominian', '{}', null, null, true),
  ('ML1703', 'ML17', 'Kimparana', '{}', null, null, true),
  ('ML1704', 'ML17', 'Yangasso', '{}', null, null, true),
  ('ML1705', 'ML17', 'Fangasso', '{}', null, null, true),
  ('ML1706', 'ML17', 'Mandiakuy', '{}', null, null, true),
  ('ML1707', 'ML17', 'Sy', '{}', null, null, true),
  ('ML1801', 'ML18', 'Douentza', '{}', null, null, true),
  ('ML1802', 'ML18', 'Bore', '{"fr":"Boré"}', null, null, true),
  ('ML1803', 'ML18', 'Hombori', '{}', null, null, true),
  ('ML1804', 'ML18', 'Ngouna', '{}', null, null, true),
  ('ML1805', 'ML18', 'Mondoro', '{}', null, null, true),
  ('ML1806', 'ML18', 'Boni', '{}', null, null, true),
  ('ML1901', 'ML19', 'Bandiagara', '{}', null, null, true),
  ('ML1902', 'ML19', 'Koro', '{}', null, null, true),
  ('ML1903', 'ML19', 'Bankass', '{}', null, null, true),
  ('ML1904', 'ML19', 'Kendie', '{}', null, null, true),
  ('ML1905', 'ML19', 'Ningari', '{}', null, null, true),
  ('ML1906', 'ML19', 'Diallassagou', '{}', null, null, true),
  ('ML1907', 'ML19', 'Sangha', '{}', null, null, true),
  ('ML1908', 'ML19', 'Kani', '{}', null, null, true),
  ('ML1909', 'ML19', 'Sokoura', '{}', null, null, true),
  ('ML2001', 'ML20', 'Bamako', '{}', null, null, true)
) as v (code, parent_code, name, translations, lon, lat, is_active)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'region'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'ML'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = excluded.is_active;
