-- Emprises des pays (contrôle de plausibilité des coordonnées GPS : avertissement, jamais un refus de frontière).
--
-- FICHIER GÉNÉRÉ par scripts/geo/build-country-bounds.mjs : ne pas modifier à la main (« npm run geo:bounds »).
-- Source : Natural Earth, Admin 0 – Countries, 1:50m, version v5.1.2 (https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson).
-- Licence : Domaine public (https://www.naturalearthdata.com/about/terms-of-use/). Récupérée le 2026-11-21 ; empreinte SHA-256 : 3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb.
-- Rectangle englobant arrondi vers l'extérieur à 3 décimales. Script idempotent (clé : code ISO alpha-2).

update public.countries as c
set bbox_west = v.west, bbox_south = v.south, bbox_east = v.east, bbox_north = v.north
from (values
  ('SN', -17.536, 12.328, -11.382, 16.679),
  ('CI', -8.604, 4.351, -2.505, 10.725),
  ('BJ', 0.763, 6.216, 3.835, 12.384),
  ('TG', -0.091, 6.089, 1.778, 11.116),
  ('BF', -5.524, 9.424, 2.39, 15.078),
  ('ML', -12.281, 10.143, 4.235, 24.996),
  ('NE', 0.163, 11.696, 15.964, 23.518),
  ('GW', -16.712, 10.94, -13.673, 12.68),
  ('CM', 8.532, 1.676, 16.184, 13.079),
  ('CF', 14.431, 2.27, 27.404, 10.997),
  ('CG', 11.13, -5.005, 18.623, 3.688),
  ('GA', 8.703, -3.917, 14.481, 2.303),
  ('TD', 13.448, 7.475, 23.984, 23.446),
  ('GQ', 8.434, 0.96, 11.336, 3.759),
  ('NG', 2.686, 4.277, 14.628, 13.873),
  ('GH', -3.244, 4.762, 1.188, 11.167),
  ('GN', -15.052, 7.215, -7.681, 12.674),
  ('RW', 28.857, -2.809, 30.877, -1.063),
  ('TZ', 29.323, -11.717, 40.464, -0.994),
  ('KE', 33.9, -4.693, 41.884, 5.493),
  ('UG', 29.561, -1.47, 34.979, 4.221),
  ('ZM', 21.978, -18.042, 33.662, -8.193),
  ('MW', 32.67, -17.132, 35.893, -9.395),
  ('CD', 12.213, -13.454, 31.275, 5.313)
) as v (iso2, west, south, east, north)
where c.iso2 = v.iso2;
