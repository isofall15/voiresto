-- Contrôle des données géographiques d'une base HÉBERGÉE (lecture seule : un seul « select », aucune écriture).
--
-- FICHIER GÉNÉRÉ par scripts/geo/generate-hosted-check.mjs : ne pas modifier à la main (« npm run geo:hostedcheck »).
--
-- À lancer, après le chargement des données, dans l'éditeur SQL du projet Supabase ou avec psql.
-- Attendu : une ligne par pays (24), « resultat » = ok partout (géographie conforme aux fichiers ET tarif actif dans la devise du pays : « tarif_actif » vrai). Toute ligne « ECART » arrête la mise en service du pays.
-- « pays_actif » montre l'état du pays : faux avant l'activation, vrai après.
-- Guide : docs/runbooks/geography-rollout.md

with expected (iso2, levels, units, hidden) as (
  values
    ('BF', 3, 415, 0),
    ('BJ', 2, 89, 0),
    ('CD', 2, 190, 0),
    ('CF', 2, 105, 0),
    ('CG', 2, 101, 0),
    ('CI', 3, 651, 0),
    ('CM', 3, 428, 0),
    ('GA', 2, 57, 0),
    ('GH', 2, 276, 0),
    ('GN', 3, 382, 0),
    ('GQ', 2, 39, 0),
    ('GW', 2, 48, 0),
    ('KE', 2, 337, 0),
    ('ML', 2, 180, 0),
    ('MW', 3, 468, 0),
    ('NE', 3, 341, 0),
    ('NG', 2, 811, 0),
    ('RW', 3, 451, 0),
    ('SN', 5, 185, 1),
    ('TD', 2, 93, 0),
    ('TG', 3, 418, 0),
    ('TZ', 3, 3844, 0),
    ('UG', 4, 1862, 0),
    ('ZM', 4, 2135, 0)
),
actual as (
  select c.iso2, c.is_active, c.bbox_west is not null as has_bounds,
    (select count(*) from public.country_admin_levels as l where l.country_id = c.id) as levels,
    (select count(*) from public.administrative_regions as r where r.country_id = c.id) as units,
    (select count(*) from public.administrative_regions as r where r.country_id = c.id and not r.is_active) as hidden,
    exists (select 1 from public.pricing_plans as p
      where p.currency_code = c.currency_code and p.plan_code = 'restaurant_base' and p.is_active) as has_price
  from public.countries as c
)
select e.iso2,
  a.is_active as pays_actif,
  a.levels as niveaux, e.levels as niveaux_attendus,
  a.units as unites, e.units as unites_attendues,
  a.hidden as masquees, e.hidden as masquees_attendues,
  a.has_price as tarif_actif,
  case when a.iso2 is not null and a.has_bounds and a.has_price
    and a.levels = e.levels and a.units = e.units and a.hidden = e.hidden
    then 'ok' else 'ECART' end as resultat
from expected as e left join actual as a on a.iso2 = e.iso2
order by e.iso2;
