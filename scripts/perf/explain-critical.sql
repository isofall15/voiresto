-- Plans d'exécution des requêtes critiques (prompt 26) : fiche publique, tableaux de bord du restaurateur, administration.
-- Exécuté UNIQUEMENT dans la base locale, par scripts/perf/explain-critical.mjs. Jamais en production.
--
-- Tout se passe dans UNE transaction annulée à la fin : les données synthétiques n'existent que le temps de la mesure, rien
-- n'est à nettoyer et la base locale n'est pas modifiée. Les requêtes sont jouées avec les droits réels (rôle et jeton), donc
-- avec les règles d'accès (RLS), qui pèsent dans les temps.
--
-- Volume : :restaurants restaurants, deux paiements et un abonnement chacun, autant de lignes de journal, :restaurants
-- notifications et un propriétaire pour cinq restaurants.

\set ON_ERROR_STOP on
begin;
set local session_replication_role = replica;
set local statement_timeout = 0;
select set_config('perf.n', :'restaurants', true) \g /dev/null

create temp table perf_ids on commit drop as
select md5('xp-owner')::uuid as owner_id, md5('xp-admin')::uuid as admin_id;

-- Propriétaires : celui que l'on mesure (trois restaurants), un superadministrateur et la foule.
insert into auth.users (id, email)
select md5('xp-user-' || i)::uuid, 'xp-user-' || i || '@exemple.test' from generate_series(1, :restaurants / 5) as i
union all select owner_id, 'xp-owner@exemple.test' from perf_ids
union all select admin_id, 'xp-admin@exemple.test' from perf_ids;

insert into public.profiles (id, full_name, email, created_at)
select u.id, 'Personne synthétique', u.email, now() - (random() * 700) * interval '1 day'
from auth.users as u where u.email like 'xp-%@exemple.test'
on conflict (id) do nothing;

insert into public.user_roles (user_id, role)
select owner_id, 'restaurateur'::public.app_role from perf_ids
union all select admin_id, 'superadmin'::public.app_role from perf_ids
on conflict do nothing;

insert into public.restaurants (
  id, owner_id, slug, name, country_id, region_id, neighborhood, phone_country_code, phone_number, latitude, longitude,
  status, is_publicly_visible, timezone, published_at, created_at
)
select
  md5('xp-restaurant-' || i)::uuid,
  case when i <= 3 then (select owner_id from perf_ids) else md5('xp-user-' || (1 + i % (:restaurants / 5)))::uuid end,
  'xp-' || i,
  'Restaurant synthétique ' || i,
  (select id from public.countries where iso2 = 'SN'),
  (select id from public.administrative_regions where code = 'SN01'),
  'Plateau', '221', '77' || lpad(i::text, 7, '0'),
  14.0 + (i % 997) * 0.001, -17.0 + (i % 991) * 0.001,
  'active', true, 'Africa/Dakar', now() - interval '60 days', now() - (i % 700) * interval '1 day'
from generate_series(1, :restaurants) as i;

insert into public.subscriptions (id, restaurant_id, status, amount_minor, currency_code, started_at, expires_at, last_payment_at)
select md5('xp-subscription-' || i)::uuid, md5('xp-restaurant-' || i)::uuid, 'active', 3000, 'XOF',
  now() - interval '70 days', now() + (i % 60 - 5) * interval '1 day', now() - interval '40 days'
from generate_series(1, :restaurants) as i;

insert into public.payments (
  id, restaurant_id, subscription_id, purpose, amount_minor, currency_code, provider_code, method, internal_reference,
  provider_reference, status, initiated_at, confirmed_at, created_at
)
select md5('xp-payment-' || i || '-' || m)::uuid, md5('xp-restaurant-' || i)::uuid, md5('xp-subscription-' || i)::uuid,
  'subscription', 3000, 'XOF', 'mock', (enum_range(null::public.payment_method))[1], 'XPERF-' || lpad(i::text, 8, '0') || '-' || m,
  'xp-ref-' || i || '-' || m, 'succeeded',
  now() - ((i + m * 31) % 700) * interval '1 day', now() - ((i + m * 31) % 700) * interval '1 day',
  now() - ((i + m * 31) % 700) * interval '1 day'
from generate_series(1, :restaurants) as i, generate_series(1, 2) as m;

insert into public.audit_logs (id, occurred_at, actor_id, actor_role, action, resource_type, resource_id, outcome)
select gen_random_uuid(), now() - (i % 700) * interval '1 day', (select admin_id from perf_ids), 'superadmin',
  'restaurant.update', 'restaurant', md5('xp-restaurant-' || i)::uuid, 'success'
from generate_series(1, :restaurants * 2) as i;

insert into public.notifications (id, user_id, restaurant_id, type, channel, payload, locale, dedupe_key, created_at)
select gen_random_uuid(),
  case when i <= 20 then (select owner_id from perf_ids) else md5('xp-user-' || (1 + i % (:restaurants / 5)))::uuid end,
  md5('xp-restaurant-' || (case when i <= 20 then 1 else i end))::uuid,
  'payment_succeeded', 'in_app', '{}'::jsonb, 'fr', 'xp-' || i, now() - (i % 300) * interval '1 day'
from generate_series(1, :restaurants) as i;

analyze auth.users;
analyze public.profiles;
analyze public.user_roles;
analyze public.restaurants;
analyze public.subscriptions;
analyze public.payments;
analyze public.audit_logs;
analyze public.notifications;

-- Identifiants lus AVANT de changer de rôle.
select owner_id as owner, admin_id as admin from perf_ids \gset
select md5('xp-restaurant-1')::uuid as restaurant, md5('xp-restaurant-2')::uuid as restaurant2,
  md5('xp-restaurant-3')::uuid as restaurant3 \gset
set local session_replication_role = origin;

-- ─── Visiteur : fiche publique ─────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true) \g /dev/null
\echo '=== fiche : restaurant'
explain (analyze, costs off, timing off) select id, slug, name from public.public_restaurants where slug = 'xp-1';
\echo '=== fiche : photos'
explain (analyze, costs off, timing off) select id from public.public_restaurant_photos where restaurant_id = :'restaurant' order by position limit 5;
\echo '=== fiche : menus'
explain (analyze, costs off, timing off) select id from public.public_restaurant_menus where restaurant_id = :'restaurant' order by position limit 60;
\echo '=== plan du site'
explain (analyze, costs off, timing off) select * from public.public_sitemap_restaurants(0, 1000);
reset role;

-- ─── Restaurateur ──────────────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'owner', 'role', 'authenticated', 'aal', 'aal1')::text, true) \g /dev/null
\echo '=== restaurateur : ses restaurants'
explain (analyze, costs off, timing off)
  select r.id, r.name, r.status, r.created_at, s.status
  from public.restaurants as r left join public.subscriptions as s on s.restaurant_id = r.id
  where r.owner_id = :'owner';
\echo '=== restaurateur : historique des paiements (filtré par la seule règle d''accès)'
explain (analyze, costs off, timing off) select id from public.payments order by initiated_at desc limit 30;
\echo '=== restaurateur : historique des paiements (filtré sur ses restaurants)'
explain (analyze, costs off, timing off)
  select id from public.payments where restaurant_id in (:'restaurant', :'restaurant2', :'restaurant3')
  order by initiated_at desc limit 30;
\echo '=== restaurateur : notifications'
explain (analyze, costs off, timing off)
  select id from public.notifications where user_id = :'owner' and channel = 'in_app' order by created_at desc, id desc limit 50;
\echo '=== restaurateur : non lues'
explain (analyze, costs off, timing off)
  select count(*) from public.notifications where user_id = :'owner' and channel = 'in_app' and read_at is null;
reset role;

-- ─── Administration (superadministrateur, double authentification) ─────────
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'admin', 'role', 'authenticated', 'aal', 'aal2')::text, true) \g /dev/null
\echo '=== admin : restaurants, page 1'
explain (analyze, costs off, timing off) select id, name from public.restaurants order by created_at desc, id limit 20;
\echo '=== admin : restaurants, comptage'
explain (analyze, costs off, timing off) select count(*) from public.restaurants;
\echo '=== admin : utilisateurs, page 1'
explain (analyze, costs off, timing off) select id from public.profiles order by created_at desc, id limit 20;
\echo '=== admin : paiements, page 1'
explain (analyze, costs off, timing off) select id from public.payments order by initiated_at desc, id limit 20;
\echo '=== admin : paiements, comptage'
explain (analyze, costs off, timing off) select count(*) from public.payments;
\echo '=== admin : abonnements, page 1'
explain (analyze, costs off, timing off) select id from public.subscriptions order by expires_at asc nulls last, id limit 20;
\echo '=== admin : abonnements, comptage'
explain (analyze, costs off, timing off) select count(*) from public.subscriptions;
\echo '=== admin : journal, page 1'
explain (analyze, costs off, timing off) select id from public.audit_logs order by occurred_at desc, id limit 30;
\echo '=== admin : journal, comptage'
explain (analyze, costs off, timing off) select count(*) from public.audit_logs;
\echo '=== admin : modération (restaurants à examiner)'
explain (analyze, costs off, timing off)
  select id from public.restaurants where reviewed_at is null and status in ('pending_payment', 'active')
  order by created_at, id limit 20;
\echo '=== admin : statistiques'
explain (analyze, costs off, timing off) select public.admin_statistics(current_date - 365, current_date);
reset role;

rollback;
