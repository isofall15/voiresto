-- Traitement des paiements d'abonnement (prompt 18, migration 20261124120000) :
--   - les deux fonctions de traitement ne sont exécutables que par service_role ;
--   - les machines d'états (abonnement et paiement) n'autorisent que les transitions de la table ;
--   - begin_subscription_payment relit le prix dans la base (jamais reçu), refuse un restaurant ou un abonnement non payable,
--     ne laisse qu'une tentative en attente, abandonne une tentative ancienne ;
--   - process_payment_webhook est idempotent, rapproche la référence et le montant attendu de la base, active le restaurant
--     au premier paiement, prolonge sans perdre de jour, ne défait jamais un paiement confirmé, enregistre les remboursements ;
--   - aucun client (anon, authenticated) ne confirme un paiement ni n'écrit dans les tables de paiement.
-- Ce test suppose une base de départ SANS restaurant (état d'après « supabase db reset »).
begin;

select plan(120);

-- ---------------------------------------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------------------------------------
set local session_replication_role = replica;
delete from public.administrative_regions;
delete from public.country_admin_levels;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'paiement-a@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'paiement-b@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Paiement A', 'paiement-a@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'Paiement B', 'paiement-b@exemple.test');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000b1', 'restaurateur');

-- Versions de prix en vigueur (une par devise) et deux versions inutilisables : une fermée, une inactive.
create temp table px as
  select currency_code::text as cur, id from public.pricing_plans where plan_code = 'restaurant_base' and is_active;
insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, effective_to, is_active)
  values ('restaurant_base', 'XOF', 2500, 1, '2020-01-01 00:00:00+00', '2021-01-01 00:00:00+00', true);
insert into px select 'XOF_CLOSED', id from public.pricing_plans where amount_minor = 2500 and currency_code = 'XOF';
insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
  values ('restaurant_base', 'XOF', 3500, 1, '2030-01-01 00:00:00+00', false);
insert into px select 'XOF_INACTIVE', id from public.pricing_plans where amount_minor = 3500 and currency_code = 'XOF';

-- Résultats mis de côté pour les vérifications suivantes.
create temp table st (k text primary key, j jsonb);

create function pg_temp.mk(p_n integer, p_status text default 'pending_payment') returns uuid language plpgsql as $$
declare
  v_id uuid := ('60000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
begin
  insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
  select v_id, '00000000-0000-0000-0000-0000000000a1', 'paiement-' || p_n, 'Paiement ' || p_n, c.id, 'Plateau', '221', '77' || lpad(p_n::text, 7, '0'), 14.69, -17.44
  from public.countries as c where c.iso2 = 'SN';
  update public.restaurants set status = p_status::public.restaurant_status where id = v_id;
  return v_id;
end;
$$;

create function pg_temp.begin_pay(p_restaurant uuid, p_plan text default 'XOF', p_ttl integer default 30) returns jsonb language sql as $$
  select public.begin_subscription_payment(p_restaurant, 'mock', 'wave', (select id from px where cur = p_plan), p_ttl, 'req-essai');
$$;

create function pg_temp.put(p_key text, p_json jsonb) returns jsonb language sql as $$
  insert into st (k, j) values (p_key, p_json) on conflict (k) do update set j = excluded.j returning j;
$$;

create function pg_temp.ref(p_key text) returns text language sql as $$
  select j ->> 'internal_reference' from st where k = p_key;
$$;

create function pg_temp.hook(
  p_event text, p_type text, p_ref text, p_provider_ref text default null, p_amount bigint default 3000,
  p_currency text default 'XOF', p_failure text default null, p_provider text default 'mock'
) returns jsonb language sql as $$
  select public.process_payment_webhook(
    p_provider_code => p_provider, p_event_id => p_event, p_event_type => p_type, p_internal_reference => p_ref,
    p_payload => jsonb_build_object('type', p_type), p_provider_reference => p_provider_ref, p_amount_minor => p_amount,
    p_currency_code => p_currency, p_failure_code => p_failure, p_request_id => 'req-essai');
$$;

create function pg_temp.pay_status(p_ref text) returns text language sql as $$
  select status::text from public.payments where internal_reference = p_ref;
$$;

create function pg_temp.sub_status(p_restaurant uuid) returns text language sql as $$
  select status::text from public.subscriptions where restaurant_id = p_restaurant;
$$;

create function pg_temp.rest_state(p_restaurant uuid) returns text language sql as $$
  select status || '/' || is_publicly_visible from public.restaurants where id = p_restaurant;
$$;

create function pg_temp.attempt(p_role text, p_uid uuid, p_sql text) returns text language plpgsql as $fn$
declare
  v_rows bigint;
  v_out text;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_out := 'ok:' || v_rows;
    raise exception 'annulation' using errcode = 'P0001';
  exception when others then
    if sqlerrm <> 'annulation' then
      v_out := 'err:' || sqlstate;
    end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

-- ---------------------------------------------------------------------------------------------------------
-- Privilèges : seule la clé de service exécute les deux fonctions
-- ---------------------------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE'),
  'service_role exécute begin_subscription_payment');
select ok(has_function_privilege('service_role', 'public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)', 'EXECUTE'),
  'service_role exécute process_payment_webhook');
select ok(not has_function_privilege('anon', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE'),
  'anon et authenticated n''exécutent pas begin_subscription_payment');
select ok(not has_function_privilege('anon', 'public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)', 'EXECUTE'),
  'anon et authenticated n''exécutent pas process_payment_webhook');

-- ---------------------------------------------------------------------------------------------------------
-- Machines d'états : seules les transitions de la table existent
-- ---------------------------------------------------------------------------------------------------------
select is(private.subscription_next_status('pending', 'payment_succeeded')::text, 'active', 'abonnement : pending + paiement réussi = active');
select is(private.subscription_next_status('pending', 'payment_failed')::text, 'payment_failed', 'abonnement : pending + échec = payment_failed');
select is(private.subscription_next_status('payment_failed', 'payment_succeeded')::text, 'active', 'abonnement : payment_failed + paiement réussi = active');
select is(private.subscription_next_status('active', 'payment_failed')::text, 'active', 'abonnement : un renouvellement raté ne coupe pas la période payée');
select is(private.subscription_next_status('active', 'period_elapsed')::text, 'expired', 'abonnement : active + échéance = expired');
select is(private.subscription_next_status('expired', 'payment_succeeded')::text, 'active', 'abonnement : expired + paiement réussi = active');
select is(private.subscription_next_status('suspended', 'payment_succeeded')::text, 'suspended', 'abonnement : un paiement ne lève pas une suspension');
select is(private.subscription_next_status('suspended', 'reinstate')::text, 'active', 'abonnement : suspended + rétablissement = active');
select is(private.subscription_next_status('canceled', 'payment_succeeded')::text, 'active', 'abonnement : canceled + paiement réussi = active (nouvelle souscription)');
select is(private.subscription_next_status('pending', 'period_elapsed')::text, null, 'abonnement : pending + échéance est interdit');
select is(private.subscription_next_status('expired', 'reinstate')::text, null, 'abonnement : expired + rétablissement est interdit');
select is(private.subscription_next_status('active', 'inconnu')::text, null, 'abonnement : un événement inconnu est interdit');
select is(private.payment_next_status('pending', 'succeeded')::text, 'succeeded', 'paiement : pending + succès = succeeded');
select is(private.payment_next_status('canceled', 'succeeded')::text, 'succeeded', 'paiement : un succès tardif sur un abandon est honoré');
select is(private.payment_next_status('succeeded', 'failed')::text, null, 'paiement : un échec ne défait jamais un paiement confirmé');
select is(private.payment_next_status('succeeded', 'refund_full')::text, 'refunded', 'paiement : succeeded + remboursement total = refunded');
select is(private.payment_next_status('refunded', 'refund_partial')::text, null, 'paiement : refunded est terminal');

-- ---------------------------------------------------------------------------------------------------------
-- Démarrage d'un paiement : refus
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(7, 'draft');
select pg_temp.mk(8, 'suspended');
select is(public.begin_subscription_payment('60000000-0000-0000-0000-0000000000ff', 'mock', 'wave', (select id from px where cur = 'XOF'), 30, null) ->> 'code',
  'not_found', 'restaurant inconnu : not_found');
select is(pg_temp.begin_pay('60000000-0000-0000-0000-000000000007') ->> 'code', 'restaurant_not_payable', 'un brouillon ne se paie pas');
select is(pg_temp.begin_pay('60000000-0000-0000-0000-000000000008') ->> 'code', 'restaurant_not_payable', 'un restaurant suspendu ne se paie pas');
select pg_temp.mk(9);
select is(pg_temp.begin_pay('60000000-0000-0000-0000-000000000009', 'GHS') ->> 'code', 'price_changed', 'le prix d''une autre devise est refusé');
select is(pg_temp.begin_pay('60000000-0000-0000-0000-000000000009', 'XOF_CLOSED') ->> 'code', 'price_changed', 'une version de prix fermée est refusée');
select is(pg_temp.begin_pay('60000000-0000-0000-0000-000000000009', 'XOF_INACTIVE') ->> 'code', 'price_changed', 'une version de prix inactive est refusée');
select is(public.begin_subscription_payment('60000000-0000-0000-0000-000000000009', 'mock', 'wave', gen_random_uuid(), 30, null) ->> 'code',
  'price_changed', 'une version de prix inconnue est refusée');
select throws_ok(
  $$select pg_temp.begin_pay('60000000-0000-0000-0000-000000000009', 'XOF', 0)$$, '22023',
  'Durée de validité d''une tentative hors limites (1 à 1440 minutes).', 'une durée de validité nulle est refusée');
select is((select count(*)::int from public.payments where restaurant_id = '60000000-0000-0000-0000-000000000009'), 0,
  'aucun refus ne crée de paiement');

-- ---------------------------------------------------------------------------------------------------------
-- Scénario 1 : premier paiement, doublons, rejets, renouvellement
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(1);
select pg_temp.put('b1', pg_temp.begin_pay('60000000-0000-0000-0000-000000000001'));
select is((select j ->> 'ok' from st where k = 'b1'), 'true', 'premier paiement : tentative créée');
select is((select amount_minor || '/' || currency_code || '/' || status || '/' || provider_code || '/' || method
           from public.payments where internal_reference = pg_temp.ref('b1')),
  '3000/XOF/pending/mock/wave', 'le montant (3000 XOF) vient de la base, pas d''un paramètre');
select ok(pg_temp.ref('b1') ~ '^PAY-[0-9A-F]{20}$', 'la référence interne est générée par la base');
select is(pg_temp.begin_pay('60000000-0000-0000-0000-000000000001') ->> 'code', 'payment_in_progress', 'une seconde tentative récente est refusée');
select is(pg_temp.begin_pay('60000000-0000-0000-0000-000000000001') ->> 'internal_reference', pg_temp.ref('b1'),
  'la réponse désigne la tentative en cours');

select is(pg_temp.hook('evt-inconnu', 'payment.succeeded', 'PAY-INCONNU0000000000AA') ->> 'reason', 'unknown_reference', 'référence inconnue : ignoré');
select is((select processing_status || '/' || last_error from public.webhook_events where provider_event_id = 'evt-inconnu'),
  'ignored/unknown_reference', 'l''événement inconnu est conservé comme ignoré');
select is(pg_temp.hook('evt-montant', 'payment.succeeded', pg_temp.ref('b1'), 'prov-x', 1) ->> 'reason', 'amount_mismatch', 'montant différent : ignoré');
select is(pg_temp.hook('evt-devise', 'payment.succeeded', pg_temp.ref('b1'), 'prov-x', 3000, 'EUR') ->> 'reason', 'currency_mismatch', 'devise différente : ignoré');
select is(pg_temp.hook('evt-autre', 'payment.succeeded', pg_temp.ref('b1'), 'prov-x', 3000, 'XOF', null, 'autre') ->> 'reason', 'provider_mismatch', 'autre prestataire : ignoré');
select is(pg_temp.pay_status(pg_temp.ref('b1')) || '/' || pg_temp.sub_status('60000000-0000-0000-0000-000000000001') || '/' || pg_temp.rest_state('60000000-0000-0000-0000-000000000001'),
  'pending/pending/pending_payment/false', 'aucun rejet n''active ni le paiement, ni l''abonnement, ni le restaurant');
select is((select count(*)::int from public.audit_logs where action = 'payment.reject' and request_id = 'req-essai'), 4, 'chaque rejet est consigné dans l''audit');

select pg_temp.put('c1', pg_temp.hook('evt-s1', 'payment.succeeded', pg_temp.ref('b1'), 'prov-s1'));
select is((select j ->> 'outcome' from st where k = 'c1'), 'confirmed', 'le webhook signé et rapproché confirme le paiement');
select is((select j ->> 'restaurant_activated' from st where k = 'c1'), 'true', 'le premier paiement active le restaurant');
select is((select status || '/' || provider_reference || '/' || (confirmed_at is not null) from public.payments where internal_reference = pg_temp.ref('b1')),
  'succeeded/prov-s1/true', 'paiement : confirmé, référence du prestataire et date de confirmation');
select ok((select status = 'active' and amount_minor = 3000 and currency_code = 'XOF' and started_at is not null
             and last_payment_at is not null and payment_status = 'succeeded' and transaction_reference = 'prov-s1'
             and expires_at > now() + interval '27 days' and expires_at < now() + interval '32 days'
           from public.subscriptions where restaurant_id = '60000000-0000-0000-0000-000000000001'),
  'abonnement : actif, un mois à partir de la confirmation');
select is(pg_temp.rest_state('60000000-0000-0000-0000-000000000001'), 'active/true', 'restaurant : actif et visible');
select ok((select published_at is not null from public.restaurants where id = '60000000-0000-0000-0000-000000000001'), 'restaurant : date de première publication posée');
select is((select count(*)::int from public.payment_transactions where payment_id = (select id from public.payments where internal_reference = pg_temp.ref('b1'))
             and type = 'charge' and status = 'succeeded' and provider_transaction_ref = 'prov-s1' and webhook_event_id is not null), 1,
  'une opération « charge » réussie est journalisée, reliée à l''événement');
select is((select string_agg(action, ',' order by action) from public.audit_logs
           where request_id = 'req-essai' and resource_id in (select id from public.payments where internal_reference = pg_temp.ref('b1'))
              or (request_id = 'req-essai' and resource_id = '60000000-0000-0000-0000-000000000001' and action = 'restaurant.activate')
              or (request_id = 'req-essai' and action = 'subscription.activate' and resource_id = (select id from public.subscriptions where restaurant_id = '60000000-0000-0000-0000-000000000001'))),
  'payment.confirm,restaurant.activate,subscription.activate', 'la confirmation, l''activation de l''abonnement et du restaurant sont auditées');

-- Idempotence : même événement, puis un second événement de succès pour le même paiement.
select pg_temp.put('exp1', jsonb_build_object('v', (select expires_at from public.subscriptions where restaurant_id = '60000000-0000-0000-0000-000000000001')));
select is(pg_temp.hook('evt-s1', 'payment.succeeded', pg_temp.ref('b1'), 'prov-s1') ->> 'outcome', 'duplicate', 'le même événement rejoué n''a aucun effet');
select is(pg_temp.hook('evt-s1b', 'payment.succeeded', pg_temp.ref('b1'), 'prov-s1') ->> 'outcome', 'already_confirmed', 'un second événement de succès n''a aucun effet');
select is((select expires_at from public.subscriptions where restaurant_id = '60000000-0000-0000-0000-000000000001'),
  (select (j ->> 'v')::timestamptz from st where k = 'exp1'), 'l''échéance n''a pas bougé');
select is((select count(*)::int from public.payment_transactions where payment_id = (select id from public.payments where internal_reference = pg_temp.ref('b1'))), 1,
  'aucune opération en double');
select is(pg_temp.hook('evt-f-tardif', 'payment.failed', pg_temp.ref('b1'), null, 3000, 'XOF', 'timeout') ->> 'reason', 'stale_event', 'un échec tardif sur un paiement confirmé est ignoré');
select is(pg_temp.pay_status(pg_temp.ref('b1')), 'succeeded', 'le paiement confirmé reste confirmé');
select is((select count(*)::int from public.webhook_events where not signature_verified), 0, 'tout événement conservé a une signature vérifiée');

-- Renouvellement avant l'échéance : la période commence à l'échéance (aucun jour perdu).
select pg_temp.put('b1r', pg_temp.begin_pay('60000000-0000-0000-0000-000000000001'));
select is((select j ->> 'ok' from st where k = 'b1r'), 'true', 'renouvellement : tentative créée pour un abonnement actif');
select is((select (j ->> 'covers_from')::timestamptz from st where k = 'b1r'), (select (j ->> 'v')::timestamptz from st where k = 'exp1'),
  'renouvellement : la période indicative commence à l''échéance');
select is(pg_temp.hook('evt-s2', 'payment.succeeded', pg_temp.ref('b1r'), 'prov-s2') ->> 'outcome', 'confirmed', 'renouvellement : confirmé');
select is((select expires_at from public.subscriptions where restaurant_id = '60000000-0000-0000-0000-000000000001'),
  ((select (j ->> 'v')::timestamptz from st where k = 'exp1') at time zone 'UTC' + interval '1 month') at time zone 'UTC',
  'renouvellement : un mois de plus, à partir de l''ancienne échéance');
select is((select count(*)::int from public.audit_logs where action = 'subscription.extend' and request_id = 'req-essai'), 1, 'le renouvellement est audité');
select is(pg_temp.sub_status('60000000-0000-0000-0000-000000000001'), 'active', 'l''abonnement reste actif');

-- ---------------------------------------------------------------------------------------------------------
-- Scénario 2 : échec, puis nouvel essai réussi
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(2);
select pg_temp.put('b2', pg_temp.begin_pay('60000000-0000-0000-0000-000000000002'));
select is(pg_temp.hook('evt-f2', 'payment.failed', pg_temp.ref('b2'), null, 3000, 'XOF', 'insufficient_funds') ->> 'outcome', 'failed', 'échec : enregistré');
select is((select status || '/' || failure_code from public.payments where internal_reference = pg_temp.ref('b2')), 'failed/insufficient_funds',
  'le paiement échoué porte le code d''échec');
select is(pg_temp.sub_status('60000000-0000-0000-0000-000000000002'), 'payment_failed', 'un premier paiement échoué : abonnement en échec de paiement');
select is(pg_temp.rest_state('60000000-0000-0000-0000-000000000002'), 'pending_payment/false', 'le restaurant reste en attente de paiement, invisible');
select is((select count(*)::int from public.payment_transactions where payment_id = (select id from public.payments where internal_reference = pg_temp.ref('b2'))
             and status = 'failed' and provider_transaction_ref is null), 1, 'l''opération échouée est journalisée');
select pg_temp.put('b2b', pg_temp.begin_pay('60000000-0000-0000-0000-000000000002'));
select is((select j ->> 'ok' from st where k = 'b2b'), 'true', 'après un échec, un nouvel essai est possible');
select is(pg_temp.hook('evt-s2b', 'payment.succeeded', pg_temp.ref('b2b'), 'prov-s2b') ->> 'outcome', 'confirmed', 'le nouvel essai est confirmé');
select is(pg_temp.sub_status('60000000-0000-0000-0000-000000000002') || '/' || pg_temp.rest_state('60000000-0000-0000-0000-000000000002'),
  'active/active/true', 'payment_failed + succès : abonnement actif, restaurant visible');

-- ---------------------------------------------------------------------------------------------------------
-- Scénario 3 : annulation chez le prestataire, abandon, succès tardif
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(4);
select pg_temp.put('b4', pg_temp.begin_pay('60000000-0000-0000-0000-000000000004'));
select is(pg_temp.hook('evt-c4', 'payment.canceled', pg_temp.ref('b4')) ->> 'outcome', 'canceled', 'annulation chez le prestataire : enregistrée');
select is(pg_temp.pay_status(pg_temp.ref('b4')) || '/' || pg_temp.sub_status('60000000-0000-0000-0000-000000000004'), 'canceled/pending',
  'une annulation ne change pas le statut de l''abonnement');

select pg_temp.mk(3);
select pg_temp.put('b3a', pg_temp.begin_pay('60000000-0000-0000-0000-000000000003'));
update public.payments set initiated_at = now() - interval '45 minutes' where internal_reference = pg_temp.ref('b3a');
select pg_temp.put('b3b', pg_temp.begin_pay('60000000-0000-0000-0000-000000000003'));
select is((select j ->> 'ok' from st where k = 'b3b'), 'true', 'une tentative ancienne n''empêche pas la suivante');
select is((select status || '/' || failure_code from public.payments where internal_reference = pg_temp.ref('b3a')), 'canceled/abandoned',
  'la tentative ancienne est abandonnée');
select ok(pg_temp.ref('b3a') <> pg_temp.ref('b3b'), 'la nouvelle tentative a une autre référence');
select is((select count(*)::int from public.audit_logs where action = 'payment.abandon'), 1, 'l''abandon est audité');
select is(pg_temp.hook('evt-late', 'payment.succeeded', pg_temp.ref('b3a'), 'prov-late') ->> 'outcome', 'confirmed',
  'un succès tardif sur une tentative abandonnée est honoré (l''argent est reçu)');
select is(pg_temp.pay_status(pg_temp.ref('b3a')) || '/' || pg_temp.rest_state('60000000-0000-0000-0000-000000000003'), 'succeeded/active/true',
  'le paiement abandonné devient confirmé, le restaurant est visible');

-- ---------------------------------------------------------------------------------------------------------
-- Scénario 4 : abonnement expiré (le restaurant reste actif mais invisible)
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(5, 'active');
update public.subscriptions set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '90 days',
  expires_at = now() - interval '30 days' where restaurant_id = '60000000-0000-0000-0000-000000000005';
update public.subscriptions set status = 'expired' where restaurant_id = '60000000-0000-0000-0000-000000000005';
select is(pg_temp.rest_state('60000000-0000-0000-0000-000000000005'), 'active/false', 'départ : restaurant actif mais invisible (abonnement expiré)');
select pg_temp.put('b5', pg_temp.begin_pay('60000000-0000-0000-0000-000000000005'));
select ok((select abs(extract(epoch from ((j ->> 'covers_from')::timestamptz - now()))) < 30 from st where k = 'b5'),
  'abonnement expiré : la période démarre à la date de confirmation, pas à l''ancienne échéance');
select is(pg_temp.hook('evt-s5', 'payment.succeeded', pg_temp.ref('b5'), 'prov-s5') ->> 'outcome', 'confirmed', 'paiement après expiration : confirmé');
select is(pg_temp.sub_status('60000000-0000-0000-0000-000000000005') || '/' || pg_temp.rest_state('60000000-0000-0000-0000-000000000005'), 'active/active/true',
  'le restaurant redevient visible');
select ok((select expires_at > now() + interval '27 days' and expires_at < now() + interval '32 days' from public.subscriptions
           where restaurant_id = '60000000-0000-0000-0000-000000000005'), 'un mois à partir de la confirmation');

-- ---------------------------------------------------------------------------------------------------------
-- Scénario 5 : abonnement suspendu entre-temps
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(6, 'active');
update public.subscriptions set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '10 days',
  expires_at = now() + interval '20 days' where restaurant_id = '60000000-0000-0000-0000-000000000006';
select pg_temp.put('b6', pg_temp.begin_pay('60000000-0000-0000-0000-000000000006'));
update public.subscriptions set status = 'suspended' where restaurant_id = '60000000-0000-0000-0000-000000000006';
select pg_temp.put('exp6', jsonb_build_object('v', (select expires_at from public.subscriptions where restaurant_id = '60000000-0000-0000-0000-000000000006')));
select is(pg_temp.hook('evt-s6', 'payment.succeeded', pg_temp.ref('b6'), 'prov-s6') ->> 'outcome', 'confirmed', 'paiement reçu pendant une suspension : enregistré');
select is(pg_temp.sub_status('60000000-0000-0000-0000-000000000006') || '/' || pg_temp.rest_state('60000000-0000-0000-0000-000000000006'), 'suspended/active/false',
  'l''abonnement reste suspendu, le restaurant invisible');
select ok((select expires_at > (select (j ->> 'v')::timestamptz from st where k = 'exp6') from public.subscriptions where restaurant_id = '60000000-0000-0000-0000-000000000006'),
  'la période payée est ajoutée à l''échéance');
select is((select after_state ->> 'needs_review' from public.audit_logs where action = 'subscription.extend' and resource_id =
  (select id from public.subscriptions where restaurant_id = '60000000-0000-0000-0000-000000000006')), 'true', 'l''audit signale un contrôle humain');
select is(pg_temp.begin_pay('60000000-0000-0000-0000-000000000006') ->> 'code', 'subscription_not_payable', 'un abonnement suspendu ne se paie pas');

-- ---------------------------------------------------------------------------------------------------------
-- Remboursements (sur le paiement b1, 3000 XOF, confirmé)
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.hook('evt-rf1', 'refund.succeeded', pg_temp.ref('b1'), 'rf-1', 1000) ->> 'outcome', 'refunded', 'remboursement partiel : enregistré');
select is(pg_temp.pay_status(pg_temp.ref('b1')), 'partially_refunded', 'paiement : partiellement remboursé');
select is((select count(*)::int || '/' || min(amount_minor) from public.refunds where payment_id = (select id from public.payments where internal_reference = pg_temp.ref('b1'))),
  '1/1000', 'le remboursement est enregistré avec son montant');
select is((select count(*)::int from public.payment_transactions where type = 'refund' and status = 'succeeded' and provider_transaction_ref = 'rf-1'), 1,
  'une opération « refund » est journalisée');
select is(pg_temp.hook('evt-rf1', 'refund.succeeded', pg_temp.ref('b1'), 'rf-1', 1000) ->> 'outcome', 'duplicate', 'le même événement de remboursement rejoué : aucun effet');
select is(pg_temp.hook('evt-rf1b', 'refund.succeeded', pg_temp.ref('b1'), 'rf-1', 1000) ->> 'outcome', 'refunded', 'un autre événement pour le même remboursement : aucun effet');
select is((select count(*)::int from public.refunds where payment_id = (select id from public.payments where internal_reference = pg_temp.ref('b1'))), 1,
  'toujours un seul remboursement');
select is(pg_temp.hook('evt-rf2', 'refund.succeeded', pg_temp.ref('b1'), 'rf-2', 2000) ->> 'outcome', 'refunded', 'second remboursement : enregistré');
select is(pg_temp.pay_status(pg_temp.ref('b1')), 'refunded', 'paiement : remboursé en totalité');
select is(pg_temp.hook('evt-rf3', 'refund.succeeded', pg_temp.ref('b1'), 'rf-3', 500) ->> 'reason', 'refund_exceeds_payment', 'un remboursement au-delà du montant payé est refusé');
select is(pg_temp.hook('evt-rf4', 'refund.failed', pg_temp.ref('b1'), 'rf-inconnu', 500) ->> 'reason', 'unknown_refund', 'échec d''un remboursement inconnu : ignoré');
select is(pg_temp.hook('evt-rf5', 'refund.succeeded', pg_temp.ref('b2'), 'rf-5', 500) ->> 'reason', 'payment_not_refundable', 'un paiement échoué ne se rembourse pas');
select is(pg_temp.hook('evt-rf8', 'refund.succeeded', pg_temp.ref('b2b'), 'rf-1', 500) ->> 'reason', 'reference_conflict', 'une référence de remboursement déjà employée par un autre paiement est ignorée, sans erreur');
select is(pg_temp.hook('evt-rf6', 'refund.succeeded', pg_temp.ref('b2b'), 'rf-6', 500, 'EUR') ->> 'reason', 'currency_mismatch', 'remboursement dans une autre devise : refusé');
select is(pg_temp.hook('evt-rf7', 'refund.succeeded', pg_temp.ref('b2b'), null, 500) ->> 'reason', 'missing_refund_reference', 'remboursement sans référence : refusé');
select is(pg_temp.hook('evt-pend', 'payment.pending', pg_temp.ref('b2b')) ->> 'outcome', 'noted', 'un événement « en attente » est noté sans effet');
select throws_ok($$select pg_temp.hook('evt-mauvais', 'payment.inconnu', 'PAY-X')$$, '22023', 'Type d''événement inconnu.',
  'un type d''événement inconnu est refusé');

-- ---------------------------------------------------------------------------------------------------------
-- Aucun client ne confirme ni n'écrit
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$select public.process_payment_webhook('mock', 'evt-client', 'payment.succeeded', 'PAY-X', '{}')$$),
  'err:42501', 'un restaurateur ne peut pas appeler le traitement du webhook');
select is(pg_temp.attempt('anon', null,
  $$select public.process_payment_webhook('mock', 'evt-anon', 'payment.succeeded', 'PAY-X', '{}')$$),
  'err:42501', 'un visiteur ne peut pas appeler le traitement du webhook');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$select public.begin_subscription_payment('60000000-0000-0000-0000-000000000001', 'mock', 'wave', gen_random_uuid(), 30, null)$$),
  'err:42501', 'un restaurateur ne peut pas créer un paiement directement');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$update public.subscriptions set status = 'active', expires_at = now() + interval '1 year' where restaurant_id = '60000000-0000-0000-0000-000000000009'$$),
  'ok:0', 'un restaurateur ne peut pas activer son abonnement (aucune ligne modifiable : pas de permission de gestion)');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$update public.payments set status = 'succeeded' where restaurant_id = '60000000-0000-0000-0000-000000000009'$$),
  'err:42501', 'un restaurateur ne peut pas confirmer un paiement');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose) values ('60000000-0000-0000-0000-000000000009', 1, 'XOF', 'mock', 'sponsorship')$$),
  'err:42501', 'un restaurateur ne peut pas créer un paiement');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$insert into public.webhook_events (provider_code, provider_event_id, signature_verified) values ('mock', 'evt-faux', true)$$),
  'err:42501', 'un restaurateur ne peut pas fabriquer un événement de prestataire');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$insert into public.payment_transactions (payment_id, type, status, amount_minor, currency_code, provider_code) select id, 'charge', 'succeeded', 1, 'XOF', 'mock' from public.payments limit 1$$),
  'err:42501', 'un restaurateur ne peut pas écrire dans le journal des opérations');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1', 'select payload from public.payment_transactions'),
  'err:42501', 'la charge utile brute des opérations n''est pas lisible par un restaurateur');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1', 'select 1 from public.payments'),
  'ok:' || (select count(*) from public.payments), 'un restaurateur lit les paiements de SES restaurants');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000b1', 'select 1 from public.payments'),
  'ok:0', 'un autre restaurateur ne lit aucun de ces paiements');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000b1', 'select 1 from public.payment_transactions'),
  'ok:0', 'ni leurs opérations');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1', 'select 1 from public.webhook_events'),
  'ok:0', 'les événements bruts des prestataires ne sont lisibles par aucun restaurateur');
select is(pg_temp.attempt('anon', null, 'select 1 from public.payments'), 'err:42501', 'un visiteur ne lit aucun paiement');

select * from finish();

rollback;
