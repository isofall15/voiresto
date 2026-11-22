-- Emprises des pays (contrôle de plausibilité des coordonnées GPS : avertissement, jamais un refus de frontière).
--
-- FICHIER GÉNÉRÉ par scripts/geo/build-country-bounds.mjs : ne pas modifier à la main (« npm run geo:bounds »).
-- Source : Natural Earth, Admin 0 – Countries, 1:10m, version v5.1.2 (https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson).
-- Licence : Domaine public (https://www.naturalearthdata.com/about/terms-of-use/). Récupérée le 2026-11-22 ; empreinte SHA-256 : 239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255.
-- Rectangle englobant arrondi vers l'extérieur à 3 décimales. Script idempotent (clé : code ISO alpha-2).

update public.countries as c
set bbox_west = v.west, bbox_south = v.south, bbox_east = v.east, bbox_north = v.north
from (values
  ('SN', -17.537, 12.305, -11.377, 16.692),
  ('CI', -8.619, 4.344, -2.506, 10.727),
  ('BJ', 0.759, 6.213, 3.838, 12.4),
  ('TG', -0.167, 6.1, 1.783, 11.135),
  ('BF', -5.523, 9.391, 2.391, 15.08),
  ('ML', -12.265, 10.14, 4.236, 24.996),
  ('NE', 0.152, 11.695, 15.971, 23.518),
  ('GW', -16.729, 10.927, -13.66, 12.68),
  ('CM', 8.505, 1.654, 16.208, 13.082),
  ('CF', 14.387, 2.236, 27.442, 11.001),
  ('CG', 11.114, -5.02, 18.643, 3.709),
  ('GA', 8.695, -3.937, 14.499, 2.323),
  ('TD', 13.449, 7.455, 23.985, 23.445),
  ('GQ', 5.611, -1.476, 11.337, 3.773),
  ('NG', 2.671, 4.272, 14.67, 13.881),
  ('GH', -3.263, 4.737, 1.188, 11.163),
  ('GN', -15.082, 7.19, -7.662, 12.674),
  ('RW', 28.857, -2.827, 30.888, -1.058),
  ('TZ', 29.321, -11.732, 40.45, -0.985),
  ('KE', 33.89, -4.678, 41.886, 5.031),
  ('UG', 29.548, -1.476, 35.007, 4.22),
  ('ZM', 21.979, -18.07, 33.675, -8.194),
  ('MW', 32.663, -17.136, 35.905, -9.381),
  ('CD', 12.21, -13.459, 31.281, 5.376)
) as v (iso2, west, south, east, north)
where c.iso2 = v.iso2;
