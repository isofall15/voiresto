-- Restaurants sponsorisés (prompt 22, migration 20261204130000) :
--   - une seule place sponsorisée, la DEUXIÈME ; le plus proche reste premier ; marquage « sponsored » ;
--   - jamais un restaurant non éligible, hors du rayon, ou dont la mise en avant est échue, à venir ou en attente ;
--   - la pagination ne perd ni ne répète aucun restaurant ;
--   - le paiement relit le prix, le webhook est idempotent, le remboursement retire la mise en avant ;
--   - l'expiration est automatique ; l'offre par l'administration exige « ads:manage » et un motif, et laisse une trace.
-- Ce test suppose une base de départ SANS restaurant (état d'après « supabase db reset »).
begin;

select no_plan();

set local session_replication_role = replica;
delete from public.administrative_regions;
delete from public.country_admin_levels;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'super-37@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin-tout-37@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'admin-vide-37@exemple.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'resto-37@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai 37', email from auth.users where email like '%-37@exemple.test';
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'superadmin'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin'),
  ('00000000-0000-0000-0000-0000000000c2', 'admin'),
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur');
insert into public.user_permissions (user_id, permission_code)
  select '00000000-0000-0000-0000-0000000000c1', code from public.permissions where not is_reserved;

insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
values ('restaurant_sponsorship', 'XOF', 5000, 1, '2020-01-01 00:00:00+00', true);

-- ---------------------------------------------------------------------------------------------------------
-- Outils
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.rid(p_n integer) returns uuid language sql immutable as $fn$
  select ('37000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
$fn$;

create function pg_temp.mk(p_n integer, p_lat numeric, p_status text default 'active', p_expires interval default interval '30 days')
returns uuid language plpgsql as $fn$
declare
  v_id uuid := pg_temp.rid(p_n);
begin
  insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
  select v_id, '00000000-0000-0000-0000-0000000000a1', 'sponsor-' || p_n, 'Essai ' || p_n, c.id, 'Plateau', '221',
         '77' || lpad(p_n::text, 7, '0'), p_lat, 10.0
  from public.countries as c where c.iso2 = 'SN';
  update public.subscriptions
  set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '60 days', expires_at = now() + p_expires
  where restaurant_id = v_id;
  update public.restaurants set status = p_status::public.restaurant_status where id = v_id;
  return v_id;
end;
$fn$;

-- Mise en avant posée directement (comme une offre), à des dates et un état voulus.
create function pg_temp.sponsor(
  p_n integer, p_from interval default interval '-1 day', p_to interval default interval '29 days',
  p_status text default 'active', p_priority integer default 0
) returns void language sql as $fn$
  insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at, status, priority, offered_at)
  values (pg_temp.rid(p_n), now() + p_from, now() + p_to, p_status::public.sponsorship_status, p_priority, now());
$fn$;

create function pg_temp.reset_sponsors() returns void language sql as $fn$
  delete from public.sponsored_restaurants;
$fn$;

-- Toutes les pages de la recherche, en visiteur : « 1,5*,2 » (l'astérisque marque le sponsorisé).
create function pg_temp.walk(p_size integer default 10, p_sponsored boolean default true) returns text
language plpgsql as $fn$
declare
  v_out text[] := '{}';
  v_d double precision;
  v_id uuid;
  v_n integer;
  v_pages integer := 0;
  r record;
begin
  set local role anon;
  loop
    v_n := 0;
    if p_sponsored then
      for r in select s.id, s.distance_m, s.sponsored from public.search_nearby_with_sponsored(45.0, 10.0, p_size, v_d, v_id) as s loop
        v_out := v_out || (right(r.id::text, 2)::integer::text || case when r.sponsored then '*' else '' end);
        v_n := v_n + 1; v_d := r.distance_m; v_id := r.id;
      end loop;
    else
      for r in select s.id, s.distance_m from public.search_nearby_restaurants(45.0, 10.0, p_size, v_d, v_id) as s loop
        v_out := v_out || right(r.id::text, 2)::integer::text;
        v_n := v_n + 1; v_d := r.distance_m; v_id := r.id;
      end loop;
    end if;
    v_pages := v_pages + 1;
    exit when v_n < p_size or v_pages > 50;
  end loop;
  reset role;
  return pg_catalog.array_to_string(v_out, ',');
end;
$fn$;

create function pg_temp.first_page(p_size integer default 10) returns text language plpgsql as $fn$
declare
  v_out text;
begin
  set local role anon;
  select pg_catalog.string_agg(right(s.id::text, 2)::integer::text || case when s.sponsored then '*' else '' end, ',' order by s.o)
  into v_out
  from public.search_nearby_with_sponsored(45.0, 10.0, p_size) with ordinality as s (id, slug, name, thumbnail_path, distance_m, phone_country_code, phone_number, sponsored, o);
  reset role;
  return v_out;
end;
$fn$;

-- Du plus proche au plus loin : 1 (111 m) à 4 (1,1 km), 5 (3,3 km), 6 (4,4 km), 7 (11 km), puis 8 à 14.
select pg_temp.mk(1, 45.001);
select pg_temp.mk(2, 45.002);
select pg_temp.mk(3, 45.005);
select pg_temp.mk(4, 45.01);
select pg_temp.mk(5, 45.03);
select pg_temp.mk(6, 45.04);
select pg_temp.mk(7, 45.1);
select pg_temp.mk(g, 45.2 + g * 0.01) from generate_series(8, 14) as g;
-- Non éligibles, tout près : suspendu, et abonnement échu dans le temps.
select pg_temp.mk(20, 45.0001, 'suspended');
select pg_temp.mk(21, 45.0002, 'active', interval '-1 hour');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Classement
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select pg_get_function_result('public.search_nearby_with_sponsored(double precision, double precision, integer, double precision, uuid)'::regprocedure)),
  'TABLE(id uuid, slug text, name text, thumbnail_path text, distance_m double precision, phone_country_code text, phone_number text, sponsored boolean)',
  'colonnes de la recherche : celles de la proximité, plus « sponsored »');

select is(pg_temp.walk(10), pg_temp.walk(10, false), 'sans mise en avant : exactement la recherche de proximité');
select is(pg_temp.walk(10, false), '1,2,3,4,5,6,7,8,9,10,11,12,13,14', 'ordre de proximité attendu');

select pg_temp.sponsor(5);
select is(pg_temp.first_page(), '1,5*,2,3,4,6,7,8,9,10', 'le sponsorisé est en deuxième place, dix résultats au plus');
select is(pg_temp.walk(10), '1,5*,2,3,4,6,7,8,9,10,11,12,13,14', 'les pages suivantes ne le répètent pas et n''oublient personne');
select is(pg_temp.walk(4), '1,5*,2,3,4,6,7,8,9,10,11,12,13,14', 'même chose par pages de quatre');
select is(pg_temp.walk(3), '1,5*,2,3,4,6,7,8,9,10,11,12,13,14', 'et par pages de trois');
select is(pg_temp.first_page(2), '1,2', 'sous trois résultats demandés, pas de place sponsorisée');

select pg_temp.reset_sponsors();
select pg_temp.sponsor(1);
select is(pg_temp.walk(5), '1*,2,3,4,5,6,7,8,9,10,11,12,13,14', 'le plus proche, sponsorisé, reste premier');

select pg_temp.reset_sponsors();
select pg_temp.sponsor(7);
select is(pg_temp.walk(10), pg_temp.walk(10, false), 'hors du rayon (11 km pour 5 km) : aucune place sponsorisée');
insert into public.platform_settings (key, value, is_sensitive) values ('sponsored.radius_km', '20', true);
select is(pg_temp.first_page(), '1,7*,2,3,4,5,6,8,9,10', 'le rayon suit le paramètre de la plateforme');
update public.platform_settings set value = '2' where key = 'sponsored.radius_km';
select pg_temp.reset_sponsors();
select pg_temp.sponsor(5);
select is(pg_temp.walk(10), pg_temp.walk(10, false), 'rayon réduit à 2 km : le restaurant à 3,3 km n''apparaît plus en avant');
delete from public.platform_settings where key = 'sponsored.radius_km';

select pg_temp.reset_sponsors();
select pg_temp.sponsor(20);
select pg_temp.sponsor(21);
select is(pg_temp.walk(10), pg_temp.walk(10, false), 'un restaurant non éligible n''apparaît jamais, même sponsorisé');

select pg_temp.reset_sponsors();
select pg_temp.sponsor(5, interval '-40 days', interval '-1 minute');
select is(pg_temp.walk(10), pg_temp.walk(10, false), 'une mise en avant échue disparaît sans attendre la tâche planifiée');
select pg_temp.reset_sponsors();
select pg_temp.sponsor(5, interval '1 day', interval '31 days');
select is(pg_temp.walk(10), pg_temp.walk(10, false), 'une mise en avant à venir n''apparaît pas encore');
select pg_temp.reset_sponsors();
select pg_temp.sponsor(5, interval '-1 day', interval '29 days', 'pending');
select is(pg_temp.walk(10), pg_temp.walk(10, false), 'une mise en avant en attente de paiement n''apparaît pas');

select pg_temp.reset_sponsors();
select pg_temp.sponsor(3, p_priority => 1);
select pg_temp.sponsor(5, p_priority => 5);
select pg_temp.sponsor(6);
select is(pg_temp.walk(10), '1,5*,2,3,4,6,7,8,9,10,11,12,13,14', 'plusieurs sponsorisés : un seul, le prioritaire');
select pg_temp.reset_sponsors();

-- ---------------------------------------------------------------------------------------------------------
-- 2. Paiement
-- ---------------------------------------------------------------------------------------------------------
select ok(
  has_function_privilege('service_role', 'public.begin_sponsorship_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.begin_sponsorship_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.begin_sponsorship_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE'),
  'seule la clé de service démarre un paiement de mise en avant');
select ok(
  has_function_privilege('service_role', 'public.expire_due_sponsorships(integer, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.expire_due_sponsorships(integer, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.expire_due_sponsorships(integer, text)', 'EXECUTE'),
  'seule la clé de service lance l''expiration');

create temp table st (k text primary key, j jsonb);
create function pg_temp.put(p_key text, p_json jsonb) returns text language sql as $fn$
  insert into st (k, j) values (p_key, p_json) on conflict (k) do update set j = excluded.j returning coalesce(j ->> 'code', 'cree');
$fn$;
create function pg_temp.ref(p_key text) returns text language sql as $fn$ select j ->> 'internal_reference' from st where k = p_key; $fn$;
create function pg_temp.begin_pay(p_key text, p_n integer, p_plan text default 'restaurant_sponsorship') returns text language sql as $fn$
  select pg_temp.put(p_key, public.begin_sponsorship_payment(pg_temp.rid(p_n), 'mock', 'wave',
    (select id from public.pricing_plans where plan_code = p_plan and currency_code = 'XOF' and is_active), 30, 'req-37'));
$fn$;
create function pg_temp.hook(p_event text, p_type text, p_key text, p_amount bigint default 5000, p_provider_ref text default null)
returns text language sql as $fn$
  select coalesce(j ->> 'outcome', '') || coalesce(':' || (j ->> 'reason'), '')
  from (select public.process_payment_webhook(
    p_provider_code => 'mock', p_event_id => p_event, p_event_type => p_type, p_internal_reference => pg_temp.ref(p_key),
    p_payload => '{}'::jsonb, p_provider_reference => p_provider_ref, p_amount_minor => p_amount, p_currency_code => 'XOF',
    p_failure_code => null, p_request_id => 'req-37') as j) as x;
$fn$;
create function pg_temp.state(p_key text) returns text language sql as $fn$
  select p.status::text || '/' || coalesce(s.status::text, '-')
  from public.payments as p left join public.sponsored_restaurants as s on s.payment_id = p.id
  where p.internal_reference = pg_temp.ref(p_key);
$fn$;

select is(pg_temp.begin_pay('x', 99), 'not_found', 'restaurant inconnu');
select is(pg_temp.begin_pay('x', 20), 'restaurant_not_eligible', 'un restaurant suspendu ne se met pas en avant');
select is(pg_temp.begin_pay('x', 21), 'restaurant_not_eligible', 'ni un restaurant dont l''abonnement est échu');
select is(pg_temp.begin_pay('x', 5, 'restaurant_base'), 'price_changed', 'un autre produit n''est pas un tarif de mise en avant');
select is((select count(*)::int from public.payments), 0, 'aucun paiement créé par les refus');

select is(pg_temp.begin_pay('p1', 5), 'cree', 'paiement créé');
select is(
  (select amount_minor::text || ' ' || currency_code || ' ' || purpose::text || ' ' || coalesce(subscription_id::text, 'sans-abonnement')
   from public.payments where internal_reference = pg_temp.ref('p1')),
  '5000 XOF sponsorship sans-abonnement', 'montant et devise relus dans la base');
select is(pg_temp.state('p1'), 'pending/pending', 'paiement et mise en avant en attente');
select is(pg_temp.begin_pay('x', 5), 'payment_in_progress', 'une seule tentative à la fois');

create temp table sub_before as select status, expires_at, amount_minor from public.subscriptions where restaurant_id = pg_temp.rid(5);
select is(pg_temp.hook('e1', 'payment.succeeded', 'p1', 100, 'pr-1'), 'ignored:amount_mismatch', 'un autre montant n''active rien');
select is(pg_temp.state('p1'), 'pending/pending', 'toujours en attente');
select is(pg_temp.hook('e2', 'payment.succeeded', 'p1', 5000, 'pr-1'), 'confirmed', 'paiement confirmé');
select is(pg_temp.state('p1'), 'succeeded/active', 'mise en avant activée');
select ok(
  (select ends_at between now() + interval '27 days' and now() + interval '32 days' and starts_at <= clock_timestamp()
   from public.sponsored_restaurants where restaurant_id = pg_temp.rid(5)),
  'pour un mois à partir de la confirmation');
select results_eq(
  $$select status, expires_at, amount_minor from public.subscriptions where restaurant_id = pg_temp.rid(5)$$,
  'select status, expires_at, amount_minor from sub_before', 'l''abonnement n''est pas touché');
select is(pg_temp.first_page(), '1,5*,2,3,4,6,7,8,9,10', 'le restaurant payé apparaît en deuxième place');
select is(pg_temp.hook('e2', 'payment.succeeded', 'p1', 5000, 'pr-1'), 'duplicate', 'événement rejoué : sans effet');
select is(pg_temp.hook('e3', 'payment.succeeded', 'p1', 5000, 'pr-1'), 'already_confirmed', 'second succès : sans effet');
select is(pg_temp.hook('e4', 'payment.failed', 'p1', 5000, 'pr-1'), 'ignored:stale_event', 'un échec tardif ne défait rien');
select is((select count(*)::int from public.payment_transactions as t join public.payments as p on p.id = t.payment_id
           where p.internal_reference = pg_temp.ref('p1')), 1, 'une seule opération enregistrée');

select is(pg_temp.begin_pay('p2', 5), 'cree', 'prolongation possible');
select is(pg_temp.hook('e5', 'payment.succeeded', 'p2', 5000, 'pr-2'), 'confirmed', 'prolongation payée');
select is(
  (select count(*)::int from public.sponsored_restaurants as a join public.sponsored_restaurants as b
     on b.starts_at = a.ends_at and b.restaurant_id = a.restaurant_id
   where a.restaurant_id = pg_temp.rid(5) and a.status = 'active' and b.status = 'active'),
  1, 'la nouvelle période commence à la fin de la précédente');

select is(pg_temp.begin_pay('p3', 6), 'cree', 'autre restaurant');
select is(pg_temp.hook('e6', 'payment.failed', 'p3'), 'failed', 'paiement refusé');
select is(pg_temp.state('p3'), 'failed/canceled', 'la mise en avant est abandonnée');

select is(pg_temp.begin_pay('p4', 6), 'cree', 'nouvelle tentative après un échec');
update public.payments set initiated_at = now() - interval '2 hours' where internal_reference = pg_temp.ref('p4');
select is(pg_temp.begin_pay('p5', 6), 'cree', 'une tentative ancienne est remplacée');
select is(pg_temp.state('p4'), 'canceled/canceled', 'l''ancienne est abandonnée');

-- Remboursement total de la seconde période du restaurant 5.
select is(pg_temp.hook('r1', 'refund.succeeded', 'p2', 5000, 'rf-1'), 'refunded', 'remboursement enregistré');
select is(pg_temp.state('p2'), 'refunded/canceled', 'la mise en avant remboursée est retirée');
select is(pg_temp.state('p1'), 'succeeded/active', 'la période payée et non remboursée reste');
select is((select count(*)::int from public.audit_logs where action = 'sponsorship.cancel'), 1, 'retrait journalisé');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Expiration automatique
-- ---------------------------------------------------------------------------------------------------------
update public.sponsored_restaurants set starts_at = now() - interval '31 days', ends_at = now() - interval '1 day'
  where restaurant_id = pg_temp.rid(5) and status = 'active';
update public.payments set initiated_at = now() - interval '25 hours' where internal_reference = pg_temp.ref('p5');
select is(public.expire_due_sponsorships(500, 'req-37'), '{"ended": 1, "canceled": 1}'::jsonb,
  'la mise en avant échue se termine ; la tentative d''un jour est abandonnée');
select is(pg_temp.state('p1'), 'succeeded/ended', 'terminée, paiement conservé');
select is(pg_temp.state('p5'), 'canceled/canceled', 'tentative abandonnée');
select is(public.expire_due_sponsorships(500, 'req-37'), '{"ended": 0, "canceled": 0}'::jsonb, 'idempotente');
select is((select count(*)::int from public.audit_logs where action = 'sponsorship.expire'), 1, 'expiration journalisée une fois');
select is(pg_temp.walk(10), pg_temp.walk(10, false), 'plus aucune place sponsorisée');
select throws_ok('select public.expire_due_sponsorships(0)', '22023', null, 'taille de lot contrôlée');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Offre et arrêt par l'administration
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.admin(p_user text, p_call text) returns text language plpgsql as $fn$
declare
  v_out text;
begin
  if p_user is null then
    set local role anon;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user,
      'role', 'authenticated', 'aal', 'aal2', 'iss', 'https://essai.supabase.co/auth/v1')::text, true);
    set local role authenticated;
  end if;
  begin
    execute 'select (' || p_call || ')::text' into v_out;
    v_out := case when (v_out::jsonb ->> 'ok')::boolean then 'ok' else v_out::jsonb ->> 'code' end;
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

create function pg_temp.grant_to(p_user text, p_n integer, p_reason text default 'Geste commercial') returns text language sql as $fn$
  select pg_temp.admin(p_user, format('public.admin_grant_sponsorship(%L, %L)', pg_temp.rid(p_n), p_reason));
$fn$;

select is(pg_temp.grant_to(null, 3), 'err:42501', 'un visiteur n''offre rien');
select is(pg_temp.grant_to('a1', 3), 'err:42501', 'un restaurateur ne s''offre pas de mise en avant');
select is(pg_temp.grant_to('c2', 3), 'err:42501', 'un administrateur sans « ads:manage » non plus');
select is(pg_temp.grant_to('c1', 3, 'ok'), 'err:22023', 'motif obligatoire');
select is(pg_temp.grant_to('c1', 20), 'not_eligible', 'restaurant non éligible refusé');
select is(pg_temp.grant_to('c1', 99), 'not_found', 'restaurant inconnu');
select is(pg_temp.grant_to('c1', 3), 'ok', 'offre accordée');
select is(
  (select status::text || '|' || offered_by::text || '|' || coalesce(payment_id::text, 'sans-paiement')
   from public.sponsored_restaurants where restaurant_id = pg_temp.rid(3)),
  'active|00000000-0000-0000-0000-0000000000c1|sans-paiement', 'active, avec son auteur, sans paiement');
select is(
  (select actor_id::text || '|' || (after_state ->> 'reason') from public.audit_logs where action = 'sponsorship.grant'),
  '00000000-0000-0000-0000-0000000000c1|Geste commercial', 'le motif est au journal');
select is(pg_temp.first_page(), '1,3*,2,4,5,6,7,8,9,10', 'l''offre apparaît dans la recherche');
select is(pg_temp.grant_to('c1', 3), 'ok', 'seconde offre');
select is(
  (select count(*)::int from public.sponsored_restaurants as a join public.sponsored_restaurants as b
     on b.starts_at = a.ends_at and b.restaurant_id = a.restaurant_id where a.restaurant_id = pg_temp.rid(3)),
  1, 'à la suite de la première');

-- Liste de l'administration : réservée à « ads:manage », qui n'a pas besoin de pouvoir lire les fiches.
create function pg_temp.listed(p_user text) returns text language plpgsql as $fn$
declare
  v_out text;
  -- Calculé AVANT de changer de rôle : le schéma temporaire n'est pas ouvert aux rôles de l'API.
  v_restaurant uuid := pg_temp.rid(3);
begin
  if p_user is null then
    set local role anon;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user,
      'role', 'authenticated', 'aal', 'aal2', 'iss', 'https://essai.supabase.co/auth/v1')::text, true);
    set local role authenticated;
  end if;
  begin
    execute 'select string_agg(restaurant_name || '':'' || offered::text || '':'' || total_count::text, '','') '
      || 'from public.admin_list_sponsorships(100, 0) where restaurant_id = $1' into v_out using v_restaurant;
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;
select is(pg_temp.listed(null), 'err:42501', 'un visiteur ne liste rien');
select is(pg_temp.listed('a1'), 'err:42501', 'un restaurateur ne liste pas les mises en avant des autres');
select is(pg_temp.listed('c2'), 'err:42501', 'sans « ads:manage », aucune liste');
select matches(pg_temp.listed('c1'), '^Essai 3:true:[0-9]+,Essai 3:true:[0-9]+$',
  'avec « ads:manage » : le nom, l''origine offerte et le total');

-- Recherche d'un restaurant par son nom, dans toute la plateforme (la recherche publique exige une zone ou une position).
create function pg_temp.found(p_user text, p_query text) returns text language plpgsql as $fn$
declare
  v_out text;
begin
  if p_user is null then
    set local role anon;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user,
      'role', 'authenticated', 'aal', 'aal2', 'iss', 'https://essai.supabase.co/auth/v1')::text, true);
    set local role authenticated;
  end if;
  begin
    execute 'select coalesce(string_agg(name, '','' order by name), '''') from public.admin_find_sponsorship_candidates($1, 20)'
      into v_out using p_query;
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;
select is(pg_temp.found(null, 'Essai'), 'err:42501', 'un visiteur ne cherche pas ici');
select is(pg_temp.found('a1', 'Essai'), 'err:42501', 'un restaurateur non plus');
select is(pg_temp.found('c2', 'Essai'), 'err:42501', 'sans « ads:manage », aucune recherche');
select is(pg_temp.found('c1', 'essai 3'), 'Essai 3', 'avec « ads:manage » : par le nom seul, sans zone ni position, casse ignorée');
select is(pg_temp.found('c1', 'es'), 'err:22023', 'moins de trois caractères : refusé');
select is(pg_temp.found('c1', '%%%'), '', 'les caractères spéciaux ne servent pas de joker');
update public.restaurants set status = 'suspended' where id = pg_temp.rid(3);
select is(pg_temp.found('c1', 'Essai 3'), '', 'un restaurant qui n’est plus visible n’est pas proposé');
update public.restaurants set status = 'active' where id = pg_temp.rid(3);

create function pg_temp.end_all(p_user text, p_n integer) returns text language sql as $fn$
  select string_agg(pg_temp.admin(p_user, format('public.admin_end_sponsorship(%L, %L)', s.id, 'Demande du restaurant')), ',' order by s.starts_at)
  from public.sponsored_restaurants as s where s.restaurant_id = pg_temp.rid(p_n);
$fn$;
select is(pg_temp.end_all('c2', 3), 'err:42501,err:42501', 'arrêt réservé à « ads:manage »');
select is(pg_temp.end_all('c1', 3), 'ok,ok', 'arrêt par un administrateur autorisé');
select is(pg_temp.end_all('c1', 3), 'invalid_status,invalid_status', 'déjà arrêtée');
select is(pg_temp.walk(10), pg_temp.walk(10, false), 'disparue de la recherche');
select is((select count(*)::int from public.audit_logs where action = 'sponsorship.end'), 2, 'arrêts journalisés');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Écritures
-- ---------------------------------------------------------------------------------------------------------
select throws_ok(
  $$insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at, status)
    values (pg_temp.rid(2), now(), now() + interval '1 month', 'active')$$,
  '23514', null, 'jamais de mise en avant active sans paiement ni offre');

create function pg_temp.insert_as(p_user text) returns text language plpgsql as $fn$
declare
  v_out text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user,
    'role', 'authenticated', 'aal', 'aal2', 'iss', 'https://essai.supabase.co/auth/v1')::text, true);
  set local role authenticated;
  begin
    insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at, status)
    values (pg_temp.rid(2), now(), now() + interval '1 month', 'pending');
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;
grant execute on function pg_temp.rid(integer) to authenticated;
select is(pg_temp.insert_as('a1'), 'err:42501', 'un restaurateur n''écrit pas dans les mises en avant');
select is(pg_temp.insert_as('d1'), 'err:42501', 'ni même le superadministrateur, en dehors des fonctions');

select * from finish();
rollback;
