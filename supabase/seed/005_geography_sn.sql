-- Subdivisions administratives de SN : niveaux du pays et unités importées.
--
-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/sn.json : ne pas modifier à la main (relancer « npm run geo:build -- SN »).
-- Source : COD-AB Sénégal (limites administratives communes, niveaux 0 à 3).
-- Éditeur : OCHA Field Information Services Section (FISS), d'après les données du Gouvernement du Sénégal (2009), mises à jour par OCHA ROWCA.
-- Page : https://data.humdata.org/dataset/cod-ab-sen
-- Licence : Creative Commons Attribution pour les organisations intergouvernementales (CC BY-IGO) (http://creativecommons.org/licenses/by/3.0/igo/legalcode).
-- Version : v02, valide au 2024-05-20 ; récupérée le 2026-11-21 ; empreinte SHA-256 du fichier : 6ea6a22e7428aca7277935dc97ad6ab664ff3642f0871f9ec4ebfae2b2c4d23b.
-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.
-- Le pays reste INACTIF : son activation suit le contrôle et la relecture des données (docs/geography-coverage.md).

-- Niveaux administratifs du pays (nom local de chaque niveau).
insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)
select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required
from public.countries as c
cross join (values
  (1, 'region', '{"fr":"Région"}', 'region', true),
  (2, 'departement', '{"fr":"Département"}', 'department', true),
  (3, 'arrondissement', '{"fr":"Arrondissement"}', 'arrondissement', true),
  (4, 'commune', '{"fr":"Commune"}', 'commune', false),
  (5, 'localite', '{"fr":"Ville ou village"}', 'locality', false)
) as v (depth, code, labels, hierarchy_level, is_required)
where c.iso2 = 'SN'
on conflict (country_id, depth) do update set
  code = excluded.code,
  labels = excluded.labels,
  hierarchy_level = excluded.hierarchy_level,
  is_required = excluded.is_required;

-- Région : 14 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid)
select c.id, null::uuid, l.id, v.code, v.name, v.translations::jsonb, 'COD-AB Sénégal (limites administratives communes, niveaux 0 à 3) — OCHA Field Information Services Section (FISS), d''après les données du Gouvernement du Sénégal (2009), mises à jour par OCHA ROWCA', 'v02, valide au 2024-05-20',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'region'
cross join (values
  ('SN01', null, 'Dakar', '{}', -17.246241, 14.739087),
  ('SN02', null, 'Diourbel', '{}', -16.025897, 14.771106),
  ('SN03', null, 'Fatick', '{}', -16.561473, 14.171649),
  ('SN04', null, 'Kaffrine', '{}', -15.210592, 14.233639),
  ('SN05', null, 'Kaolack', '{}', -16.018155, 14.043799),
  ('SN06', null, 'Kédougou', '{}', -12.285512, 12.885873),
  ('SN07', null, 'Kolda', '{}', -14.416477, 13.128372),
  ('SN08', null, 'Louga', '{}', -15.738628, 15.398999),
  ('SN09', null, 'Matam', '{}', -13.679466, 15.278107),
  ('SN10', null, 'Saint-Louis', '{}', -14.734037, 16.093435),
  ('SN11', null, 'Sédhiou', '{}', -15.553107, 12.909393),
  ('SN12', null, 'Tambacounda', '{}', -13.320872, 13.87063),
  ('SN13', null, 'Thiès', '{}', -16.869495, 14.711095),
  ('SN14', null, 'Ziguinchor', '{}', -16.399803, 12.754642)
) as v (code, parent_code, name, translations, lon, lat)
where c.iso2 = 'SN'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = true;

-- Département : 46 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'COD-AB Sénégal (limites administratives communes, niveaux 0 à 3) — OCHA Field Information Services Section (FISS), d''après les données du Gouvernement du Sénégal (2009), mises à jour par OCHA ROWCA', 'v02, valide au 2024-05-20',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'departement'
cross join (values
  ('SN0101', 'SN01', 'Dakar', '{}', -17.459515, 14.711011),
  ('SN0102', 'SN01', 'Guédiawaye', '{}', -17.397204, 14.770841),
  ('SN0103', 'SN01', 'Pikine', '{}', -17.357832, 14.747572),
  ('SN0104', 'SN01', 'Rufisque', '{}', -17.214942, 14.737226),
  ('SN0105', 'SN01', 'Keur Massar', '{}', -17.325032, 14.785143),
  ('SN0201', 'SN02', 'Bambey', '{}', -16.501799, 14.809433),
  ('SN0202', 'SN02', 'Diourbel', '{}', -16.225816, 14.780981),
  ('SN0203', 'SN02', 'Mbacké', '{}', -15.77061, 14.756222),
  ('SN0301', 'SN03', 'Fatick', '{}', -16.528442, 14.268785),
  ('SN0302', 'SN03', 'Foundiougne', '{}', -16.470951, 13.879134),
  ('SN0303', 'SN03', 'Gossas', '{}', -15.687013, 14.55892),
  ('SN0401', 'SN04', 'Birkelane', '{}', -15.6912, 14.038614),
  ('SN0402', 'SN04', 'Kaffrine', '{}', -15.516473, 14.161306),
  ('SN0403', 'SN04', 'Koungheul', '{}', -14.82695, 14.236516),
  ('SN0404', 'SN04', 'Malem-Hodar', '{}', -15.21514, 14.355546),
  ('SN0501', 'SN05', 'Guinguinéo', '{}', -15.912059, 14.304052),
  ('SN0502', 'SN05', 'Kaolack', '{}', -16.098068, 14.110565),
  ('SN0503', 'SN05', 'Nioro du Rip', '{}', -15.788521, 13.746802),
  ('SN0601', 'SN06', 'Kédougou', '{}', -12.428938, 12.757688),
  ('SN0602', 'SN06', 'Salémata', '{}', -12.797244, 12.605405),
  ('SN0603', 'SN06', 'Saraya', '{}', -11.792057, 12.922947),
  ('SN0701', 'SN07', 'Kolda', '{}', -14.471456, 12.870686),
  ('SN0702', 'SN07', 'Médina-Yorofoula', '{}', -14.860543, 13.233282),
  ('SN0703', 'SN07', 'Vélingara', '{}', -13.947641, 13.102981),
  ('SN0801', 'SN08', 'Kébémer', '{}', -16.080622, 15.310158),
  ('SN0802', 'SN08', 'Linguère', '{}', -15.167678, 15.310831),
  ('SN0803', 'SN08', 'Louga', '{}', -16.062949, 15.775788),
  ('SN0901', 'SN09', 'Kanel', '{}', -13.097641, 15.009993),
  ('SN0902', 'SN09', 'Matam', '{}', -13.674497, 15.720148),
  ('SN0903', 'SN09', 'Ranérou', '{}', -14.087772, 15.107695),
  ('SN1001', 'SN10', 'Dagana', '{}', -15.886237, 16.259465),
  ('SN1002', 'SN10', 'Podor', '{}', -14.58224, 16.0939),
  ('SN1003', 'SN10', 'Saint Louis', '{}', -16.33379, 15.983677),
  ('SN1101', 'SN11', 'Bounkiling', '{}', -15.581116, 13.138899),
  ('SN1102', 'SN11', 'Goudomp', '{}', -15.393662, 12.644701),
  ('SN1103', 'SN11', 'Sédhiou', '{}', -15.759732, 12.794028),
  ('SN1201', 'SN12', 'Bakel', '{}', -12.24957, 14.212323),
  ('SN1202', 'SN12', 'Goudiry', '{}', -13.019247, 13.972827),
  ('SN1203', 'SN12', 'Koumpentoum', '{}', -14.278213, 14.08417),
  ('SN1204', 'SN12', 'Tambacounda', '{}', -13.570335, 13.519827),
  ('SN1301', 'SN13', 'Mbour', '{}', -16.827003, 14.37262),
  ('SN1302', 'SN13', 'Thiès', '{}', -16.868347, 14.730671),
  ('SN1303', 'SN13', 'Tivaouane', '{}', -16.59178, 15.085055),
  ('SN1401', 'SN14', 'Bignona', '{}', -16.369581, 12.860881),
  ('SN1402', 'SN14', 'Oussouye', '{}', -16.617298, 12.493994),
  ('SN1403', 'SN14', 'Ziguinchor', '{}', -16.201641, 12.509313)
) as v (code, parent_code, name, translations, lon, lat)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'region'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'SN'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = true;

-- Arrondissement : 125 unité(s).
insert into public.administrative_regions
  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid)
select c.id, p.id, l.id, v.code, v.name, v.translations::jsonb, 'COD-AB Sénégal (limites administratives communes, niveaux 0 à 3) — OCHA Field Information Services Section (FISS), d''après les données du Gouvernement du Sénégal (2009), mises à jour par OCHA ROWCA', 'v02, valide au 2024-05-20',
  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography
from public.countries as c
join public.country_admin_levels as l on l.country_id = c.id and l.code = 'arrondissement'
cross join (values
  ('SN010101', 'SN0101', 'Almadies', '{}', -17.491789, 14.73231),
  ('SN010102', 'SN0101', 'Grand Dakar', '{}', -17.4469, 14.711739),
  ('SN010103', 'SN0101', 'Parcelles Assainies', '{}', -17.442793, 14.750363),
  ('SN010104', 'SN0101', 'Dakar Plateau', '{}', -17.444157, 14.676847),
  ('SN010201', 'SN0102', 'Guédiawaye', '{}', -17.397204, 14.770841),
  ('SN010302', 'SN0103', 'Thiaroye', '{}', -17.337434, 14.745354),
  ('SN010303', 'SN0103', 'Pikine Dagoudane', '{}', -17.399172, 14.754203),
  ('SN010401', 'SN0104', 'Sangalkam', '{}', -17.218671, 14.810243),
  ('SN010402', 'SN0104', 'Rufisque-Est', '{}', -17.273637, 14.723919),
  ('SN010403', 'SN0104', 'Diamniadio', '{}', -17.15672, 14.692913),
  ('SN010404', 'SN0104', 'N/A', '{}', -17.215483, 14.707583),
  ('SN010501', 'SN0105', 'Jaxaay', '{}', -17.294466, 14.764723),
  ('SN010502', 'SN0105', 'Malika', '{}', -17.320342, 14.793007),
  ('SN010503', 'SN0105', 'Yeumbeul', '{}', -17.352148, 14.781249),
  ('SN020101', 'SN0201', 'Lambaye', '{}', -16.514745, 14.805441),
  ('SN020102', 'SN0201', 'Ngoye', '{}', -16.36713, 14.707601),
  ('SN020103', 'SN0201', 'Baba Garage', '{}', -16.525173, 14.936255),
  ('SN020201', 'SN0202', 'Ndoulo', '{}', -16.205449, 14.670858),
  ('SN020202', 'SN0202', 'Ndindy', '{}', -16.240021, 14.879263),
  ('SN020301', 'SN0203', 'Ndame', '{}', -15.895196, 14.862071),
  ('SN020302', 'SN0203', 'Taïf', '{}', -15.604676, 14.749155),
  ('SN020303', 'SN0203', 'Kaèl', '{}', -15.936144, 14.658582),
  ('SN030101', 'SN0301', 'Ndiob', '{}', -16.273398, 14.356903),
  ('SN030102', 'SN0301', 'Fimla', '{}', -16.611431, 14.144059),
  ('SN030103', 'SN0301', 'Tataguine', '{}', -16.573373, 14.405067),
  ('SN030104', 'SN0301', 'Niakhar', '{}', -16.392767, 14.474511),
  ('SN030201', 'SN0302', 'Djilor', '{}', -16.378878, 14.016963),
  ('SN030202', 'SN0302', 'Toubakouta', '{}', -16.409065, 13.746713),
  ('SN030203', 'SN0302', 'Niodior', '{}', -16.620537, 13.927385),
  ('SN030301', 'SN0303', 'Colobane', '{}', -15.675458, 14.564584),
  ('SN030302', 'SN0303', 'Ouadiour', '{}', -16.051452, 14.456229),
  ('SN040101', 'SN0401', 'Mabo', '{}', -15.604235, 13.95021),
  ('SN040102', 'SN0401', 'Keur Mboucki', '{}', -15.745085, 14.173972),
  ('SN040201', 'SN0402', 'Gnibi', '{}', -15.554916, 14.317303),
  ('SN040202', 'SN0402', 'Katakel', '{}', -15.313933, 13.914145),
  ('SN040301', 'SN0403', 'Missira Wadène', '{}', -14.946092, 14.289193),
  ('SN040302', 'SN0403', 'Ida Mouride', '{}', -14.754964, 13.974176),
  ('SN040303', 'SN0403', 'Lour Escale', '{}', -14.727555, 14.344337),
  ('SN040401', 'SN0404', 'Darou Minam 2', '{}', -15.235138, 14.466551),
  ('SN040402', 'SN0404', 'Sagna', '{}', -15.254334, 14.167022),
  ('SN050101', 'SN0501', 'Mbadakhoune', '{}', -15.975085, 14.223976),
  ('SN050102', 'SN0501', 'Nguélou', '{}', -15.890492, 14.360853),
  ('SN050201', 'SN0502', 'Ngothie', '{}', -16.240067, 14.255112),
  ('SN050202', 'SN0502', 'Koumbal', '{}', -15.91898, 14.029407),
  ('SN050203', 'SN0502', 'Ndiédiéng', '{}', -16.161671, 14.013456),
  ('SN050301', 'SN0503', 'Paoscoto', '{}', -15.818316, 13.749419),
  ('SN050302', 'SN0503', 'Wak Ngouna', '{}', -16.051284, 13.734256),
  ('SN050303', 'SN0503', 'Médina Sabakh', '{}', -15.55507, 13.711856),
  ('SN060101', 'SN0601', 'Bandafassi', '{}', -12.428938, 12.757688),
  ('SN060102', 'SN0601', 'Fongolembi', '{}', -11.977606, 12.542887),
  ('SN060201', 'SN0602', 'Dar Salam', '{}', -12.8947, 12.654542),
  ('SN060202', 'SN0602', 'Dakatéli', '{}', -12.656459, 12.54224),
  ('SN060301', 'SN0603', 'Sabodala', '{}', -12.010194, 13.210552),
  ('SN060302', 'SN0603', 'Bembou', '{}', -11.603816, 12.690845),
  ('SN070101', 'SN0701', 'Mampatim', '{}', -14.515403, 12.867355),
  ('SN070102', 'SN0701', 'Saré Bidji', '{}', -15.035265, 12.925793),
  ('SN070103', 'SN0701', 'Dioulacolon', '{}', -14.975053, 12.798614),
  ('SN070201', 'SN0702', 'Ndorna', '{}', -14.97219, 13.125389),
  ('SN070202', 'SN0702', 'Niaming', '{}', -15.003541, 13.390278),
  ('SN070203', 'SN0702', 'Fafacourou', '{}', -14.505228, 13.139441),
  ('SN070301', 'SN0703', 'Bonconto', '{}', -13.772146, 13.103047),
  ('SN070302', 'SN0703', 'Pakour', '{}', -13.991111, 12.790229),
  ('SN070303', 'SN0703', 'Saré Coly Sallé', '{}', -14.130142, 13.049168),
  ('SN080101', 'SN0801', 'Ndande', '{}', -16.588704, 15.405332),
  ('SN080102', 'SN0801', 'Darou Mousty', '{}', -16.027667, 15.165869),
  ('SN080103', 'SN0801', 'Sagata Geth', '{}', -16.230401, 15.340555),
  ('SN080201', 'SN0802', 'Yang-Yang', '{}', -15.311462, 15.681125),
  ('SN080202', 'SN0802', 'Sagata Diolof', '{}', -15.580523, 15.181177),
  ('SN080203', 'SN0802', 'Barkédji', '{}', -15.097817, 15.024455),
  ('SN080204', 'SN0802', 'Dodji', '{}', -14.938362, 15.578465),
  ('SN080301', 'SN0803', 'Keur Momar Sarr', '{}', -15.825397, 15.817063),
  ('SN080302', 'SN0803', 'Koki', '{}', -15.966007, 15.511031),
  ('SN080303', 'SN0803', 'Mbédiène', '{}', -16.197815, 15.585305),
  ('SN080304', 'SN0803', 'Sakal', '{}', -16.303423, 15.792672),
  ('SN090101', 'SN0901', 'Ouro Sidi', '{}', -13.239452, 15.009993),
  ('SN090102', 'SN0901', 'Orkadiéré', '{}', -12.774806, 15.004287),
  ('SN090201', 'SN0902', 'Ogo', '{}', -13.674351, 15.700888),
  ('SN090202', 'SN0902', 'Agnam Civol', '{}', -13.704031, 15.930159),
  ('SN090301', 'SN0903', 'Vélingara', '{}', -14.087772, 15.107695),
  ('SN100101', 'SN1001', 'Ndiaye Ngènt', '{}', -16.076605, 16.280947),
  ('SN100102', 'SN1001', 'Mbane', '{}', -15.60423, 16.259977),
  ('SN100201', 'SN1002', 'Gamadji Sarré', '{}', -14.682281, 16.315075),
  ('SN100202', 'SN1002', 'Thillé Boubakar', '{}', -15.154794, 16.333368),
  ('SN100203', 'SN1002', 'Saldé', '{}', -14.175957, 15.864858),
  ('SN100204', 'SN1002', 'Cas Cas', '{}', -14.283465, 16.160677),
  ('SN100301', 'SN1003', 'Rao', '{}', -16.33379, 15.983677),
  ('SN110101', 'SN1101', 'Bona', '{}', -15.798119, 13.059587),
  ('SN110102', 'SN1101', 'Bogal', '{}', -15.528662, 13.224767),
  ('SN110103', 'SN1101', 'Diaroumé', '{}', -15.447507, 13.041501),
  ('SN110201', 'SN1102', 'Simbandi Brassou', '{}', -15.400695, 12.637084),
  ('SN110202', 'SN1102', 'Djibanar', '{}', -15.695532, 12.526044),
  ('SN110203', 'SN1102', 'Karantaba', '{}', -15.33757, 12.782882),
  ('SN110301', 'SN1103', 'Diendé', '{}', -15.43598, 12.871522),
  ('SN110302', 'SN1103', 'Djibabouya', '{}', -15.866225, 12.801559),
  ('SN110303', 'SN1103', 'Djirédji', '{}', -15.737418, 12.657197),
  ('SN120101', 'SN1201', 'Kéniéba', '{}', -12.140415, 13.858993),
  ('SN120102', 'SN1201', 'Moudéri', '{}', -12.506568, 14.855259),
  ('SN120103', 'SN1201', 'Bellé', '{}', -12.379232, 14.332106),
  ('SN120201', 'SN1202', 'Dianké Makan', '{}', -12.684816, 13.584523),
  ('SN120202', 'SN1202', 'Koular', '{}', -13.014422, 14.283325),
  ('SN120203', 'SN1202', 'Bala', '{}', -13.162683, 13.747542),
  ('SN120204', 'SN1202', 'Bouinguel Bamba', '{}', -12.599565, 13.912142),
  ('SN120301', 'SN1203', 'Koutiaba Wolof', '{}', -14.278851, 14.167261),
  ('SN120302', 'SN1203', 'Bamba Tialène', '{}', -14.56092, 13.811432),
  ('SN120401', 'SN1204', 'Missira', '{}', -13.040918, 13.241572),
  ('SN120402', 'SN1204', 'Makacoutibantang', '{}', -14.048193, 13.646272),
  ('SN120403', 'SN1204', 'Koussanar', '{}', -13.826769, 14.071321),
  ('SN130101', 'SN1301', 'Séssène', '{}', -16.79246, 14.285517),
  ('SN130102', 'SN1301', 'Sindia', '{}', -16.972154, 14.468351),
  ('SN130103', 'SN1301', 'Fissel', '{}', -16.663183, 14.568569),
  ('SN130201', 'SN1302', 'Keur Moussa', '{}', -16.931894, 14.815468),
  ('SN130202', 'SN1302', 'Thiénaba', '{}', -16.729663, 14.785601),
  ('SN130203', 'SN1302', 'Noto', '{}', -16.866681, 14.640391),
  ('SN130301', 'SN1303', 'Niakhène', '{}', -16.2936, 15.15678),
  ('SN130302', 'SN1303', 'Pambal', '{}', -16.885802, 14.948182),
  ('SN130303', 'SN1303', 'Méouane', '{}', -16.775415, 15.151712),
  ('SN130304', 'SN1303', 'Mérina Dakhar', '{}', -16.48535, 15.116629),
  ('SN140101', 'SN1401', 'Kataba 1', '{}', -16.668713, 12.862722),
  ('SN140102', 'SN1401', 'Tanghori', '{}', -16.164308, 12.761076),
  ('SN140103', 'SN1401', 'Tendouck', '{}', -16.493564, 12.730403),
  ('SN140104', 'SN1401', 'Sindian', '{}', -16.127239, 13.006658),
  ('SN140201', 'SN1402', 'Loudia Wolof', '{}', -16.575235, 12.510058),
  ('SN140202', 'SN1402', 'Cabrousse', '{}', -16.721848, 12.457059),
  ('SN140301', 'SN1403', 'Niaguis', '{}', -16.141994, 12.550059),
  ('SN140302', 'SN1403', 'Niassia', '{}', -16.358261, 12.490731)
) as v (code, parent_code, name, translations, lon, lat)
join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = 'departement'
join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text
where c.iso2 = 'SN'
on conflict (country_id, level_id, code) where code is not null do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  translations = excluded.translations,
  source = excluded.source,
  data_version = excluded.data_version,
  centroid = excluded.centroid,
  is_active = true;
