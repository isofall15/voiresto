-- Lot de restaurants SYNTHÉTIQUES pour mesurer la recherche de proximité (prompt 16).
-- Variables psql : :first et :last (numéros des restaurants à créer, bornes comprises), :cities (nombre de villes).
-- Exécuté UNIQUEMENT dans la base locale, par scripts/perf/generate-restaurants.mjs. Jamais en production.
--
-- Données réalistes pour la mesure, non conformes aux règles métier de la base (les gâchettes sont suspendues) :
--   - positions groupées en villes (semis gaussien autour de centres répartis sur le continent), avec quelques villes très
--     denses et 2 % de positions strictement identiques (pour exercer le départage par identifiant) ;
--   - 94 % de restaurants éligibles ; 3 % d'abonnements échus dans le temps (statut « active » mais date dépassée : la
--     recherche doit les écarter) ; 3 % de restaurants suspendus ;
--   - une photo principale pour 70 % des restaurants (chemins valides, aucun fichier réel).
-- Toutes les valeurs sont déterministes (fonction de hachage du numéro) : rejouable, comparable d'une exécution à l'autre.

set session_replication_role = replica;

create function pg_temp.unit(p_label text, p_seed bigint) returns double precision
language sql immutable as $$
  select ((pg_catalog.hashtextextended(p_label || p_seed::text, 0) & 9223372036854775807)::numeric
          / 9223372036854775807.0)::double precision
$$;

-- Pays et unités administratives réelles de la base locale (identifiants valides), pour les filtres de zone.
create temp table perf_countries as
select row_number() over (order by c.iso2) as rank, c.id
from public.countries as c
where c.is_active;

create temp table perf_units as
select u.country_id, l.hierarchy_level::text as level, array_agg(u.id order by u.id) as ids
from public.administrative_regions as u
join public.country_admin_levels as l on l.id = u.level_id
where l.hierarchy_level in ('region', 'locality')
group by u.country_id, l.hierarchy_level;

with series as (
  select
    i,
    -- Positions identiques deux par deux pour 2 % des restaurants.
    case when i % 100 < 2 then i - (i % 2) else i end as seed
  from generate_series(:first::bigint, :last::bigint) as g (i)
),
placed as (
  select
    s.i,
    s.seed,
    1 + floor(power(pg_temp.unit('city', s.seed), 2) * :cities)::int as city
  from series as s
),
located as (
  select
    p.*,
    (select c.id from perf_countries as c where c.rank = 1 + (p.city % (select count(*) from perf_countries))) as country_id,
    -34 + 71 * pg_temp.unit('lat0', p.city) as lat0,
    -18 + 70 * pg_temp.unit('lon0', p.city) as lon0,
    sqrt(-2 * ln(greatest(pg_temp.unit('u1', p.seed), 1e-9))) as radius,
    2 * pi() * pg_temp.unit('u2', p.seed) as angle
  from placed as p
),
final as (
  select
    l.i,
    l.country_id,
    least(90, greatest(-90, l.lat0 + l.radius * cos(l.angle) * 0.05)) as latitude,
    least(180, greatest(-180, l.lon0 + l.radius * sin(l.angle) * 0.05)) as longitude,
    pg_temp.unit('state', l.i) as state_roll
  from located as l
),
created as (
insert into public.restaurants (
  id, owner_id, slug, name, country_id, region_id, locality_id, neighborhood,
  phone_country_code, phone_number, latitude, longitude,
  status, is_publicly_visible, timezone, published_at
)
select
  md5('perf-restaurant-' || f.i)::uuid,
  '00000000-0000-4000-8000-000000000f16'::uuid,
  'perf-' || f.i,
  (array['Chez', 'Le', 'La', 'Maquis', 'Café', 'Délice', 'Restaurant', 'Grill', 'Chez Tante', 'Au'])[1 + (hashtext('n1' || f.i) & 2147483647) % 10]
    || ' ' ||
    (array['Awa', 'Baobab', 'Téranga', 'Palmier', 'Soleil', 'Étoile', 'Océan', 'Savane', 'Marché', 'Sahel', 'Kora', 'Mangue'])[1 + (hashtext('n2' || f.i) & 2147483647) % 12]
    || ' ' || f.i,
  f.country_id,
  (select u.ids[1 + (hashtext('rg' || f.i) & 2147483647) % cardinality(u.ids)]
   from perf_units as u where u.country_id = f.country_id and u.level = 'region'),
  (select u.ids[1 + (hashtext('lc' || f.i) & 2147483647) % cardinality(u.ids)]
   from perf_units as u where u.country_id = f.country_id and u.level = 'locality'),
  (array['Plateau', 'Médina', 'Centre-ville', 'Marché central', 'Gare', 'Port', 'Université', 'Nouveau quartier'])[1 + (hashtext('nb' || f.i) & 2147483647) % 8],
  '221',
  lpad(((hashtext('ph' || f.i) & 2147483647) % 1000000000)::text, 9, '7'),
  round(f.latitude::numeric, 6),
  round(f.longitude::numeric, 6),
  case when f.state_roll < 0.03 then 'suspended' else 'active' end::public.restaurant_status,
  f.state_roll >= 0.03,
  'Africa/Dakar',
  now() - interval '60 days'
from final as f
returning id, slug
),
subscribed as (
  -- Abonnements : actifs, dont 3 % échus dans le temps (le statut n'a pas encore été recalculé par la tâche planifiée).
  insert into public.subscriptions (restaurant_id, status, amount_minor, currency_code, started_at, expires_at, last_payment_at)
  select
    c.id,
    'active',
    3000,
    'XOF',
    now() - interval '70 days',
    case when pg_temp.unit('expiry', substring(c.slug from 6)::bigint) < 0.03
      then now() - interval '5 days' else now() + interval '25 days' end,
    now() - interval '40 days'
  from created as c
  returning 1
)
-- Photo principale (miniature et photo) pour 70 % des restaurants.
insert into public.restaurant_photos (
  id, restaurant_id, storage_path, thumbnail_path, position, is_primary, alt_text, content_type, width, height, byte_size
)
select
  md5('perf-photo-' || substring(c.slug from 6))::uuid,
  c.id,
  c.id::text || '/' || md5('perf-file-' || substring(c.slug from 6))::uuid::text || '.webp',
  c.id::text || '/' || md5('perf-thumb-' || substring(c.slug from 6))::uuid::text || '.webp',
  0,
  true,
  'Photo synthétique',
  'image/webp',
  1200,
  900,
  150000
from created as c
where pg_temp.unit('photo', substring(c.slug from 6)::bigint) < 0.7;
