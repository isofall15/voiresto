-- Pays importés (prompt 13) : niveaux déclarés et effectifs par niveau de chaque pays, comparés aux fichiers de données
-- versionnés (scripts/geo/data/<pays>.json).
--
-- FICHIER GÉNÉRÉ par scripts/geo/generate-db-test.mjs : ne pas modifier à la main (« npm run geo:dbtest »).
begin;

select plan(78);

-- Ensemble : chaque pays importé a ses niveaux et ses subdivisions, et seulement eux.
select is(
  (select count(distinct r.country_id)::int from public.administrative_regions as r),
  24, 'tous les pays importés ont des subdivisions'
);
select is(
  (select count(*)::int from public.administrative_regions),
  13906, 'nombre total de subdivisions chargées : somme des fichiers de données'
);
select is(
  (select count(*)::int from public.country_admin_levels),
  64, 'nombre total de niveaux déclarés : somme des fichiers de données'
);
select is(
  (select count(*)::int from public.countries as c
   where c.id in (select country_id from public.administrative_regions) and c.bbox_west is null),
  0, 'chaque pays importé a son emprise (contrôle de plausibilité des coordonnées)'
);

-- Requête de contrôle des bases hébergées (scripts/geo/hosted-check.sql) : jouée ici pour qu'elle ne puisse pas se périmer.
select is(
  (select count(*)::int from (with expected (iso2, levels, units, hidden) as (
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
order by e.iso2) as q),
  24, 'la requête de contrôle hébergée couvre les 24 pays'
);
select is(
  (select count(*)::int from (with expected (iso2, levels, units, hidden) as (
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
order by e.iso2) as q where q.resultat <> 'ok'),
  0, 'la requête de contrôle hébergée ne signale aucun écart sur une base chargée par les données de départ'
);

-- BF
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'BF'),
  'region:region:true,province:department:true,commune:commune:false',
  'BF : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'BF'
         group by l.code, l.depth) as g),
  'region=17,province=47,commune=351',
  'BF : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'BF' and not r.is_active),
  0,
  'BF : unités masquées (nom absent de la source)'
);

-- BJ
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'BJ'),
  'departement:department:true,commune:commune:true',
  'BJ : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'BJ'
         group by l.code, l.depth) as g),
  'departement=12,commune=77',
  'BJ : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'BJ' and not r.is_active),
  0,
  'BJ : unités masquées (nom absent de la source)'
);

-- CD
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'CD'),
  'province:region:true,territoire:department:true',
  'CD : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'CD'
         group by l.code, l.depth) as g),
  'province=26,territoire=164',
  'CD : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'CD' and not r.is_active),
  0,
  'CD : unités masquées (nom absent de la source)'
);

-- CF
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'CF'),
  'prefecture:department:true,sous_prefecture:arrondissement:true',
  'CF : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'CF'
         group by l.code, l.depth) as g),
  'prefecture=20,sous_prefecture=85',
  'CF : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'CF' and not r.is_active),
  0,
  'CF : unités masquées (nom absent de la source)'
);

-- CG
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'CG'),
  'departement:department:true,district:arrondissement:true',
  'CG : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'CG'
         group by l.code, l.depth) as g),
  'departement=12,district=89',
  'CG : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'CG' and not r.is_active),
  0,
  'CG : unités masquées (nom absent de la source)'
);

-- CI
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'CI'),
  'region:region:true,departement:department:true,sous_prefecture:arrondissement:false',
  'CI : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'CI'
         group by l.code, l.depth) as g),
  'region=33,departement=108,sous_prefecture=510',
  'CI : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'CI' and not r.is_active),
  0,
  'CI : unités masquées (nom absent de la source)'
);

-- CM
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'CM'),
  'region:region:true,departement:department:true,arrondissement:arrondissement:false',
  'CM : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'CM'
         group by l.code, l.depth) as g),
  'region=10,departement=58,arrondissement=360',
  'CM : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'CM' and not r.is_active),
  0,
  'CM : unités masquées (nom absent de la source)'
);

-- GA
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'GA'),
  'province:region:true,departement:department:true',
  'GA : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'GA'
         group by l.code, l.depth) as g),
  'province=9,departement=48',
  'GA : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'GA' and not r.is_active),
  0,
  'GA : unités masquées (nom absent de la source)'
);

-- GH
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'GH'),
  'region:region:true,district:department:true',
  'GH : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'GH'
         group by l.code, l.depth) as g),
  'region=16,district=260',
  'GH : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'GH' and not r.is_active),
  0,
  'GH : unités masquées (nom absent de la source)'
);

-- GN
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'GN'),
  'region:region:true,prefecture:department:true,sous_prefecture:arrondissement:false',
  'GN : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'GN'
         group by l.code, l.depth) as g),
  'region=8,prefecture=34,sous_prefecture=340',
  'GN : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'GN' and not r.is_active),
  0,
  'GN : unités masquées (nom absent de la source)'
);

-- GQ
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'GQ'),
  'provincia:region:true,subdivision:department:true',
  'GQ : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'GQ'
         group by l.code, l.depth) as g),
  'provincia=7,subdivision=32',
  'GQ : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'GQ' and not r.is_active),
  0,
  'GQ : unités masquées (nom absent de la source)'
);

-- GW
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'GW'),
  'regiao:region:true,setor:department:true',
  'GW : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'GW'
         group by l.code, l.depth) as g),
  'regiao=9,setor=39',
  'GW : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'GW' and not r.is_active),
  0,
  'GW : unités masquées (nom absent de la source)'
);

-- KE
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'KE'),
  'county:region:true,constituency:department:true',
  'KE : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'KE'
         group by l.code, l.depth) as g),
  'county=47,constituency=290',
  'KE : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'KE' and not r.is_active),
  0,
  'KE : unités masquées (nom absent de la source)'
);

-- ML
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'ML'),
  'region:region:true,cercle:department:true',
  'ML : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'ML'
         group by l.code, l.depth) as g),
  'region=20,cercle=160',
  'ML : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'ML' and not r.is_active),
  0,
  'ML : unités masquées (nom absent de la source)'
);

-- MW
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'MW'),
  'region:region:true,district:department:true,traditional_authority:arrondissement:false',
  'MW : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'MW'
         group by l.code, l.depth) as g),
  'region=3,district=32,traditional_authority=433',
  'MW : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'MW' and not r.is_active),
  0,
  'MW : unités masquées (nom absent de la source)'
);

-- NE
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'NE'),
  'region:region:true,departement:department:true,commune:commune:false',
  'NE : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'NE'
         group by l.code, l.depth) as g),
  'region=8,departement=67,commune=266',
  'NE : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'NE' and not r.is_active),
  0,
  'NE : unités masquées (nom absent de la source)'
);

-- NG
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'NG'),
  'state:region:true,lga:department:true',
  'NG : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'NG'
         group by l.code, l.depth) as g),
  'state=37,lga=774',
  'NG : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'NG' and not r.is_active),
  0,
  'NG : unités masquées (nom absent de la source)'
);

-- RW
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'RW'),
  'province:region:true,district:department:true,sector:commune:false',
  'RW : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'RW'
         group by l.code, l.depth) as g),
  'province=5,district=30,sector=416',
  'RW : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'RW' and not r.is_active),
  0,
  'RW : unités masquées (nom absent de la source)'
);

-- SN
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'SN'),
  'region:region:true,departement:department:true,arrondissement:arrondissement:false,commune:commune:false,localite:locality:false',
  'SN : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'SN'
         group by l.code, l.depth) as g),
  'region=14,departement=46,arrondissement=125',
  'SN : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'SN' and not r.is_active),
  1,
  'SN : unités masquées (nom absent de la source)'
);

-- TD
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'TD'),
  'province:region:true,departement:department:true',
  'TD : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'TD'
         group by l.code, l.depth) as g),
  'province=23,departement=70',
  'TD : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'TD' and not r.is_active),
  0,
  'TD : unités masquées (nom absent de la source)'
);

-- TG
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'TG'),
  'region:region:true,prefecture:department:true,subdivision:arrondissement:false',
  'TG : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'TG'
         group by l.code, l.depth) as g),
  'region=5,prefecture=40,subdivision=373',
  'TG : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'TG' and not r.is_active),
  0,
  'TG : unités masquées (nom absent de la source)'
);

-- TZ
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'TZ'),
  'region:region:true,district:department:true,ward:commune:false',
  'TZ : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'TZ'
         group by l.code, l.depth) as g),
  'region=31,district=170,ward=3643',
  'TZ : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'TZ' and not r.is_active),
  0,
  'TZ : unités masquées (nom absent de la source)'
);

-- UG
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'UG'),
  'region:region:true,district:department:true,county:arrondissement:false,subcounty:commune:false',
  'UG : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'UG'
         group by l.code, l.depth) as g),
  'region=4,district=135,county=203,subcounty=1520',
  'UG : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'UG' and not r.is_active),
  0,
  'UG : unités masquées (nom absent de la source)'
);

-- ZM
select is(
  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)
   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = 'ZM'),
  'province:region:true,district:department:true,constituency:arrondissement:false,ward:commune:false',
  'ZM : niveaux locaux, correspondance avec le cahier et caractère obligatoire'
);
select is(
  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)
   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r
         join public.country_admin_levels as l on l.id = r.level_id
         join public.countries as c on c.id = r.country_id where c.iso2 = 'ZM'
         group by l.code, l.depth) as g),
  'province=10,district=116,constituency=156,ward=1853',
  'ZM : effectifs par niveau (fichier de données)'
);
select is(
  (select count(*)::int from public.administrative_regions as r
   join public.countries as c on c.id = r.country_id where c.iso2 = 'ZM' and not r.is_active),
  0,
  'ZM : unités masquées (nom absent de la source)'
);

select * from finish();

rollback;
