-- Expiration automatique des abonnements (prompt 19, migration 20261125100000) :
--   - les fonctions de la tâche ne sont exécutables que par service_role ; le journal des tâches est fermé aux clients ;
--   - FILET DE SÉCURITÉ : un restaurant dont l'échéance est dépassée n'apparaît ni dans les vues publiques ni dans la recherche,
--     même quand la tâche n'est pas encore passée (is_publicly_visible est encore vrai) ;
--   - expire_due_subscriptions : repère les abonnements actifs échus selon l'horloge de la base, les passe à « expired », met le
--     restaurant ACTIF à « inactive » (jamais un restaurant suspendu, archivé ou déjà inactif), recalcule is_publicly_visible,
--     écrit l'audit et crée une notification dans l'application et un e-mail ; idempotente ; traitement par lots ; une ligne en
--     échec ne bloque pas les autres et est reprise ensuite ;
--   - enqueue_expiry_reminders : un seul rappel par abonnement, échéance et seuil (J-7, J-3, J-1), dans la langue du propriétaire,
--     jamais pour un restaurant qui n'est pas actif ;
--   - claim_pending_emails et mark_email_delivery : bail, reprise après échec avec attente, limite de tentatives, messages périmés
--     ignorés ;
--   - renouvellement : un restaurant désactivé par l'expiration se paie, redevient actif et visible à la confirmation du webhook,
--     le propriétaire est prévenu ; un restaurant suspendu n'est pas réactivé ;
--   - journal des tâches : ouverture, clôture, exécution interrompue, purge ;
--   - un utilisateur ne lit que ses notifications et ne modifie que « read_at ».
-- La base de départ peut contenir des données d'autres essais : le test les neutralise (dans la transaction, annulée à la fin).
begin;

select plan(100);

-- ---------------------------------------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------------------------------------
set local session_replication_role = replica;
delete from public.administrative_regions;
delete from public.country_admin_levels;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'expire-a@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'expire-b@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email, preferred_locale) values
  ('00000000-0000-0000-0000-0000000000a1', 'Expire A', 'expire-a@exemple.test', 'fr'),
  ('00000000-0000-0000-0000-0000000000b1', 'Expire B', 'expire-b@exemple.test', 'ar');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000b1', 'restaurateur');

-- Neutralise les données d'autres essais : aucun abonnement actif d'ailleurs n'est échu ni proche de l'échéance, et aucun
-- e-mail d'ailleurs n'attend d'être envoyé.
update public.subscriptions set expires_at = now() + interval '3650 days' where status = 'active';
update public.notifications set sent_at = now() where channel = 'email' and sent_at is null;

create temp table px as
  select currency_code::text as cur, id from public.pricing_plans where plan_code = 'restaurant_base' and is_active;
create temp table st (k text primary key, j jsonb);

-- Crée un restaurant avec son abonnement : statut du restaurant, statut de l'abonnement et échéance RELATIVE à maintenant.
create function pg_temp.mk(
  p_n integer, p_status text default 'active', p_expires interval default interval '-1 day',
  p_sub text default 'active', p_owner uuid default '00000000-0000-0000-0000-0000000000a1'
) returns uuid language plpgsql as $$
declare
  v_id uuid := ('61000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
begin
  insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
  select v_id, p_owner, 'expire-' || p_n, 'Expire ' || p_n, c.id, 'Plateau', '221', '77' || lpad(p_n::text, 7, '0'), 14.69, -17.44
  from public.countries as c where c.iso2 = 'SN';
  update public.subscriptions
    set status = p_sub::public.subscription_status, amount_minor = 3000, currency_code = 'XOF',
        started_at = now() - interval '400 days', expires_at = now() + p_expires
    where restaurant_id = v_id;
  update public.restaurants set status = p_status::public.restaurant_status where id = v_id;
  return v_id;
end;
$$;

create function pg_temp.rid(p_n integer) returns uuid language sql as $$
  select ('61000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;

create function pg_temp.state(p_n integer) returns text language sql as $$
  select r.status || '/' || r.is_publicly_visible || '/' || s.status
  from public.restaurants r join public.subscriptions s on s.restaurant_id = r.id where r.id = pg_temp.rid(p_n);
$$;

create function pg_temp.notif(p_n integer, p_type text) returns text language sql as $$
  select coalesce(string_agg(channel::text, ',' order by channel::text), '-')
  from public.notifications where restaurant_id = pg_temp.rid(p_n) and type = p_type::public.notification_type;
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

create function pg_temp.hook(p_event text, p_ref text, p_amount bigint default 3000) returns jsonb language sql as $$
  select public.process_payment_webhook(
    p_provider_code => 'mock', p_event_id => p_event, p_event_type => 'payment.succeeded', p_internal_reference => p_ref,
    p_payload => jsonb_build_object('type', 'payment.succeeded'), p_provider_reference => 'prov-' || p_event,
    p_amount_minor => p_amount, p_currency_code => 'XOF', p_failure_code => null, p_request_id => 'req-essai');
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------------------------------------
select ok(
  has_function_privilege('service_role', 'public.start_scheduled_job_run(text, text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.finish_scheduled_job_run(uuid, text, integer, integer, jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.expire_due_subscriptions(integer, uuid[], text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.enqueue_expiry_reminders(integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.claim_pending_emails(integer, integer, integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.mark_email_delivery(uuid, boolean, text)', 'EXECUTE'),
  'service_role exécute les six fonctions de la tâche planifiée');
select ok(
  not has_function_privilege('anon', 'public.expire_due_subscriptions(integer, uuid[], text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.expire_due_subscriptions(integer, uuid[], text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.enqueue_expiry_reminders(integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.enqueue_expiry_reminders(integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.claim_pending_emails(integer, integer, integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.claim_pending_emails(integer, integer, integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.mark_email_delivery(uuid, boolean, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.mark_email_delivery(uuid, boolean, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.start_scheduled_job_run(text, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.finish_scheduled_job_run(uuid, text, integer, integer, jsonb)', 'EXECUTE'),
  'ni anon ni authenticated n''exécutent une fonction de la tâche planifiée');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$select public.expire_due_subscriptions(10)$$), 'err:42501', 'un utilisateur connecté ne lance pas l''expiration');
select is(pg_temp.attempt('anon', null, $$select public.claim_pending_emails(10)$$), 'err:42501', 'un visiteur ne réserve pas d''e-mail');
select ok(has_function_privilege('service_role', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE'),
  'le démarrage d''un paiement reste réservé à service_role');

-- ---------------------------------------------------------------------------------------------------------
-- Filet de sécurité : une échéance dépassée suffit à retirer le restaurant du public, tâche ou non
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(1, 'active', interval '-2 days');
select pg_temp.mk(2, 'active', interval '-1 hour');
select pg_temp.mk(3, 'active', interval '10 days');
select pg_temp.mk(4, 'suspended', interval '-3 days');
select pg_temp.mk(5, 'archived', interval '-3 days');
select pg_temp.mk(6, 'inactive', interval '-3 days');
select pg_temp.mk(7, 'active', interval '-1 minute', 'active', '00000000-0000-0000-0000-0000000000b1');

select is(pg_temp.state(1), 'active/true/active', 'avant la tâche, le restaurant échu est encore marqué visible (le retard est réel)');
select is(pg_temp.state(3), 'active/true/active', 'un restaurant à jour est visible');
select is((select count(*)::int from private.searchable_restaurants where id in (pg_temp.rid(1), pg_temp.rid(2), pg_temp.rid(7))), 0,
  'la recherche exclut un restaurant échu même sans passage de la tâche');
select is((select count(*)::int from private.visible_restaurants where id in (pg_temp.rid(1), pg_temp.rid(2), pg_temp.rid(7))), 0,
  'les pages publiques excluent un restaurant échu même sans passage de la tâche');
select is((select count(*)::int from private.searchable_restaurants where id = pg_temp.rid(3)), 1, 'le restaurant à jour est dans la recherche');
select is((select count(*)::int from private.visible_restaurants where id = pg_temp.rid(3)), 1, 'le restaurant à jour est dans les pages publiques');
select is(pg_temp.attempt('anon', null, $q$select 1 from public.public_restaurants where slug in ('expire-1', 'expire-2')$q$), 'ok:0',
  'un visiteur ne lit pas un restaurant échu dans la vue publique');
select is(pg_temp.attempt('anon', null, $q$select 1 from public.public_restaurants where slug = 'expire-3'$q$), 'ok:1',
  'un visiteur lit le restaurant à jour');

-- ---------------------------------------------------------------------------------------------------------
-- Expiration
-- ---------------------------------------------------------------------------------------------------------
insert into st select 'x1', public.expire_due_subscriptions(100, '{}', 'req-expire');

select is((select (j ->> 'scanned')::int || '/' || (j ->> 'processed')::int || '/' || (j ->> 'failed')::int from st where k = 'x1'),
  '6/6/0', 'six abonnements actifs échus sont traités (les cinq de a1 et celui de b1), aucun échec');
select is((select jsonb_array_length(j -> 'slugs') from st where k = 'x1'), 3, 'trois restaurants actifs sont désactivés (leurs pages sont à invalider)');
select is(pg_temp.state(1), 'inactive/false/expired', 'restaurant 1 : inactif, invisible, abonnement expiré (is_publicly_visible recalculé)');
select is(pg_temp.state(2), 'inactive/false/expired', 'restaurant 2 : inactif, invisible, abonnement expiré');
select is(pg_temp.state(7), 'inactive/false/expired', 'restaurant du second propriétaire : de même');
select is(pg_temp.state(3), 'active/true/active', 'un abonnement non échu n''est pas touché');
select is(pg_temp.state(4), 'suspended/false/expired', 'un restaurant suspendu reste suspendu (l''abonnement expire)');
select is(pg_temp.state(5), 'archived/false/expired', 'un restaurant archivé reste archivé (l''abonnement expire)');
select is(pg_temp.state(6), 'inactive/false/expired', 'un restaurant déjà inactif le reste (l''abonnement expire)');

select is((select count(*)::int from public.audit_logs where action = 'subscription.expire' and request_id = 'req-expire'), 6,
  'chaque expiration est consignée dans l''audit (acteur : le système)');
select is((select count(*)::int from public.audit_logs where action = 'restaurant.deactivate' and request_id = 'req-expire'
             and actor_id is null and after_state ->> 'reason' = 'subscription_expired'), 3,
  'chaque désactivation est consignée, avec son motif');
select is(pg_temp.notif(1, 'subscription_expired'), 'email,in_app', 'une notification dans l''application ET un e-mail à l''expiration');
select is(pg_temp.notif(4, 'subscription_expired') || '/' || pg_temp.notif(5, 'subscription_expired') || '/' || pg_temp.notif(6, 'subscription_expired'),
  '-/-/-', 'aucune notification pour un restaurant suspendu, archivé ou déjà inactif');
select is((select string_agg(locale, ',') from public.notifications where restaurant_id = pg_temp.rid(7) and type = 'subscription_expired'),
  'ar,ar', 'la notification est écrite dans la langue du propriétaire');
select is((select count(*)::int from public.notifications
           where restaurant_id = pg_temp.rid(1) and type = 'subscription_expired' and payload ? 'expires_at' and read_at is null),
  2, 'le message ne porte que l''échéance, et il n''est pas lu');

-- Idempotence : rejouer la tâche ne change rien de plus.
insert into st select 'x2', public.expire_due_subscriptions(100, '{}', 'req-expire-2');
select is((select (j ->> 'scanned')::int || '/' || (j ->> 'processed')::int from st where k = 'x2'), '0/0', 'rejouée, la tâche ne trouve plus rien à traiter');
select is((select count(*)::int from public.audit_logs where request_id = 'req-expire-2'), 0, 'rejouée, la tâche n''écrit aucun audit');
select is((select count(*)::int from public.notifications where type = 'subscription_expired' and restaurant_id in (pg_temp.rid(1), pg_temp.rid(2), pg_temp.rid(7))),
  6, 'rejouée, la tâche ne crée aucune notification en double');

select throws_ok($$select public.expire_due_subscriptions(0)$$, '22023', 'Taille de lot hors limites (1 à 1000).', 'une taille de lot nulle est refusée');
select throws_ok($$select public.expire_due_subscriptions(1001)$$, '22023', 'Taille de lot hors limites (1 à 1000).', 'une taille de lot excessive est refusée');

-- Lots : cinq restaurants échus, traités deux par deux.
select pg_temp.mk(n, 'active', interval '-5 hours') from generate_series(11, 15) as n;
insert into st select 'l1', public.expire_due_subscriptions(2);
insert into st select 'l2', public.expire_due_subscriptions(2);
insert into st select 'l3', public.expire_due_subscriptions(2);
insert into st select 'l4', public.expire_due_subscriptions(2);
select is((select string_agg((j ->> 'scanned') || '/' || (j ->> 'processed'), ' ' order by k) from st where k in ('l1', 'l2', 'l3', 'l4')),
  '2/2 2/2 1/1 0/0', 'par lots de deux : 2, 2 puis 1 abonnement, puis plus rien (progression sans doublon)');
select is((select count(*)::int from public.subscriptions where status = 'expired' and restaurant_id in (select pg_temp.rid(n) from generate_series(11, 15) n)),
  5, 'les cinq abonnements du lot sont expirés');

-- Exclusion : un identifiant passé en exclusion n'est pas repris dans cette exécution.
select pg_temp.mk(21, 'active', interval '-5 hours');
select pg_temp.mk(22, 'active', interval '-4 hours');
insert into st select 'e1', public.expire_due_subscriptions(10, array[(select id from public.subscriptions where restaurant_id = pg_temp.rid(21))]);
select is((select (j ->> 'processed') from st where k = 'e1') || '/' || pg_temp.state(21) || '/' || pg_temp.state(22),
  '1/active/true/active/inactive/false/expired', 'un abonnement exclu n''est pas traité, les autres le sont');
insert into st select 'e2', public.expire_due_subscriptions(10);
select is((select (j ->> 'processed') from st where k = 'e2') || '/' || pg_temp.state(21), '1/inactive/false/expired', 'sans exclusion, il est traité à l''exécution suivante');

-- Défaillance en milieu de lot : la ligne en échec est isolée, les autres sont traitées, elle est reprise ensuite.
select pg_temp.mk(31, 'active', interval '-6 hours');
select pg_temp.mk(32, 'active', interval '-5 hours');
select pg_temp.mk(33, 'active', interval '-4 hours');
create function public.zz_fail_on_restaurant_32() returns trigger language plpgsql as $$
begin
  if new.slug = 'expire-32' and new.status = 'inactive' then
    raise exception 'panne simulée' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger zz_fail_on_restaurant_32 before update on public.restaurants
  for each row execute function public.zz_fail_on_restaurant_32();
insert into st select 'f1', public.expire_due_subscriptions(10, '{}', 'req-panne');
select is((select (j ->> 'scanned') || '/' || (j ->> 'processed') || '/' || (j ->> 'failed') from st where k = 'f1'), '3/2/1',
  'trois lignes lues, deux traitées, une en échec');
select is((select j -> 'error_codes' ->> 0 from st where k = 'f1'), 'P0001', 'seul le code d''erreur est rapporté');
select is((select (j -> 'failed_ids' ->> 0)::uuid from st where k = 'f1'), (select id from public.subscriptions where restaurant_id = pg_temp.rid(32)),
  'l''abonnement en échec est désigné');
select is(pg_temp.state(31) || ' ' || pg_temp.state(32) || ' ' || pg_temp.state(33),
  'inactive/false/expired active/true/active inactive/false/expired', 'les écritures de la ligne en échec sont annulées, les autres lignes sont traitées');
select is((select count(*)::int from public.audit_logs where request_id = 'req-panne' and resource_id = (select id from public.subscriptions where restaurant_id = pg_temp.rid(32))),
  0, 'la ligne en échec n''a laissé aucun audit');
select is(pg_temp.notif(32, 'subscription_expired'), '-', 'la ligne en échec n''a laissé aucune notification');
drop trigger zz_fail_on_restaurant_32 on public.restaurants;
drop function public.zz_fail_on_restaurant_32();
insert into st select 'f2', public.expire_due_subscriptions(10);
select is((select (j ->> 'processed') from st where k = 'f2') || '/' || pg_temp.state(32), '1/inactive/false/expired',
  'la panne passée, l''exécution suivante reprend la ligne en échec');

-- ---------------------------------------------------------------------------------------------------------
-- Rappels J-7, J-3 et J-1
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(41, 'active', interval '23 hours');
select pg_temp.mk(42, 'active', interval '25 hours');
select pg_temp.mk(43, 'active', interval '71 hours');
select pg_temp.mk(44, 'active', interval '73 hours');
select pg_temp.mk(45, 'active', interval '6 days');
select pg_temp.mk(46, 'active', interval '8 days');
select pg_temp.mk(47, 'suspended', interval '2 days');
select pg_temp.mk(48, 'active', interval '2 days', 'active', '00000000-0000-0000-0000-0000000000b1');

insert into st select 'r1', public.enqueue_expiry_reminders(100);
select is((select (j ->> 'candidates') || '/' || (j ->> 'created') from st where k = 'r1'), '6/12', 'six abonnements proches de l''échéance, douze notifications (application et e-mail)');
select is((select string_agg((n.payload ->> 'days'), ',' order by r.slug) from public.notifications n join public.restaurants r on r.id = n.restaurant_id
           where n.type = 'subscription_expiring' and n.channel = 'in_app' and r.slug between 'expire-41' and 'expire-48'),
  '1,3,3,7,7,3', 'seuils : 23 h = J-1, 25 h et 71 h = J-3, 73 h et 6 jours = J-7, 2 jours = J-3, hors 7 jours = aucun');
select is(pg_temp.notif(46, 'subscription_expiring'), '-', 'à 8 jours, aucun rappel');
select is(pg_temp.notif(47, 'subscription_expiring'), '-', 'aucun rappel pour un restaurant suspendu');
select is(pg_temp.notif(41, 'subscription_expiring'), 'email,in_app', 'un rappel dans l''application et un e-mail');
select is((select locale from public.notifications where restaurant_id = pg_temp.rid(48) and type = 'subscription_expiring' and channel = 'in_app'), 'ar',
  'le rappel est écrit dans la langue du propriétaire');
select is((select count(*)::int from public.notifications where type = 'subscription_expiring' and dedupe_key ~ '^expiring:[0-9a-f-]{36}:[0-9]+:d[137]:(in_app|email)$'),
  12, 'la clé d''unicité porte l''abonnement, l''échéance, le seuil et le canal');

-- Rejouée : aucun doublon.
insert into st select 'r2', public.enqueue_expiry_reminders(100);
select is((select (j ->> 'candidates') || '/' || (j ->> 'created') from st where k = 'r2'), '0/0', 'rejouée, la tâche ne crée aucun rappel en double');
select throws_ok($$insert into public.notifications (user_id, restaurant_id, type, channel, dedupe_key)
  select user_id, restaurant_id, type, channel, dedupe_key from public.notifications where type = 'subscription_expiring' limit 1$$,
  '23505', null, 'la base refuse tout doublon de clé d''unicité');
-- Lots : une limite de 2 ne traite que deux abonnements à la fois ; ils sont repris à l'appel suivant.
select pg_temp.mk(51, 'active', interval '30 hours');
select pg_temp.mk(52, 'active', interval '31 hours');
select pg_temp.mk(53, 'active', interval '32 hours');
insert into st select 'r3', public.enqueue_expiry_reminders(2);
insert into st select 'r4', public.enqueue_expiry_reminders(2);
insert into st select 'r5', public.enqueue_expiry_reminders(2);
select is((select string_agg((j ->> 'candidates') || '/' || (j ->> 'created'), ' ' order by k) from st where k in ('r3', 'r4', 'r5')),
  '2/4 1/2 0/0', 'par lots de deux : quatre notifications, puis deux, puis plus rien');
select throws_ok($$select public.enqueue_expiry_reminders(0)$$, '22023', 'Taille de lot hors limites (1 à 5000).', 'une taille de lot nulle est refusée');

-- Un renouvellement avant l'échéance change l'échéance : les rappels du nouveau cycle sont de nouveaux rappels.
update public.subscriptions set expires_at = now() + interval '20 hours' where restaurant_id = pg_temp.rid(44);
insert into st select 'r6', public.enqueue_expiry_reminders(100);
select is((select (j ->> 'created') from st where k = 'r6'), '2', 'une nouvelle échéance reçoit son propre rappel');

-- ---------------------------------------------------------------------------------------------------------
-- File d'envoi des e-mails
-- ---------------------------------------------------------------------------------------------------------
update public.notifications set sent_at = now() where channel = 'email' and sent_at is null;   -- repart d'une file vide
select pg_temp.mk(61, 'active', interval '-2 hours');
select pg_temp.mk(62, 'active', interval '-2 hours');
select pg_temp.mk(63, 'active', interval '-2 hours');
select public.expire_due_subscriptions(10);

insert into st select 'c1', public.claim_pending_emails(2, 15, 5);
select is((select jsonb_array_length(j) from st where k = 'c1'), 2, 'la réservation rend au plus la taille du lot');
select ok((select (j -> 0 ->> 'email') ~ '^expire-[ab]@exemple\.test$' and (j -> 0 ->> 'restaurant_name') like 'Expire %' and (j -> 0 ->> 'type') = 'subscription_expired'
             and (j -> 0 ->> 'locale') in ('fr', 'ar') and (j -> 0 -> 'payload') ? 'expires_at'
           from st where k = 'c1'), 'chaque message porte son type, sa langue, son destinataire et le nom du restaurant');
select is((select count(*)::int from public.notifications where channel = 'email' and delivery_attempts = 1 and next_attempt_at > now() + interval '14 minutes'), 2,
  'la réservation compte une tentative et pose un bail de 15 minutes');
insert into st select 'c2', public.claim_pending_emails(10, 15, 5);
select is((select jsonb_array_length(j) from st where k = 'c2'), 1, 'pendant le bail, les messages réservés ne sont pas redonnés : seul le troisième l''est');
insert into st select 'c3', public.claim_pending_emails(10, 15, 5);
select is((select jsonb_array_length(j) from st where k = 'c3'), 0, 'tout est réservé : rien de plus à donner');

select public.mark_email_delivery((select (j -> 0 ->> 'id')::uuid from st where k = 'c1'), true);
select ok((select sent_at is not null and next_attempt_at is null and delivery_error is null from public.notifications where id = (select (j -> 0 ->> 'id')::uuid from st where k = 'c1')),
  'un envoi réussi consigne la date d''envoi');
select public.mark_email_delivery((select (j -> 1 ->> 'id')::uuid from st where k = 'c1'), false, 'smtp_refused');
select ok((select sent_at is null and delivery_error = 'smtp_refused' and next_attempt_at > now() + interval '29 minutes'
           from public.notifications where id = (select (j -> 1 ->> 'id')::uuid from st where k = 'c1')),
  'un échec consigne son code et impose une attente avant la prochaine tentative');
select public.mark_email_delivery((select (j -> 1 ->> 'id')::uuid from st where k = 'c1'), false, 'Message libre avec des espaces');
select is((select delivery_error from public.notifications where id = (select (j -> 1 ->> 'id')::uuid from st where k = 'c1')), 'unknown',
  'un message libre n''est jamais conservé : seul un code est accepté');

-- Reprise après échec : l'attente passée, le message est redonné ; après le nombre maximal de tentatives, il ne l'est plus.
update public.notifications set next_attempt_at = now() - interval '1 minute' where id = (select (j -> 1 ->> 'id')::uuid from st where k = 'c1');
insert into st select 'c4', public.claim_pending_emails(10, 15, 5);
select is((select jsonb_array_length(j) from st where k = 'c4'), 1, 'l''attente passée, le message en échec est repris');
select is((select delivery_attempts::int from public.notifications where id = (select (j -> 0 ->> 'id')::uuid from st where k = 'c4')), 2, 'la reprise compte une deuxième tentative');
update public.notifications set next_attempt_at = now() - interval '1 minute' where id = (select (j -> 0 ->> 'id')::uuid from st where k = 'c4');
insert into st select 'c5', public.claim_pending_emails(10, 15, 2);
select is((select jsonb_array_length(j) from st where k = 'c5'), 0, 'au nombre maximal de tentatives, le message n''est plus redonné');

-- Un message périmé (plus de trois jours) n'est jamais envoyé.
update public.notifications set created_at = now() - interval '4 days', next_attempt_at = null, delivery_attempts = 0 where id = (select (j -> 0 ->> 'id')::uuid from st where k = 'c4');
insert into st select 'c6', public.claim_pending_emails(10, 15, 5);
select is((select jsonb_array_length(j) from st where k = 'c6'), 0, 'un message de plus de trois jours est ignoré (un rappel périmé serait trompeur)');

-- Une notification de l'application n'est jamais dans la file d'envoi.
select lives_ok($$select public.mark_email_delivery((select id from public.notifications where channel = 'in_app' limit 1), true)$$, 'marquer une ligne de l''application est sans effet');
select is((select count(*)::int from public.notifications where channel = 'in_app' and sent_at is not null), 0, 'une notification de l''application n''a jamais de date d''envoi');
select throws_ok($$update public.notifications set sent_at = now() where channel = 'in_app' and id = (select id from public.notifications where channel = 'in_app' limit 1)$$,
  '23514', null, 'la base refuse une date d''envoi sur une notification de l''application');

-- ---------------------------------------------------------------------------------------------------------
-- Renouvellement : le restaurant désactivé par l'expiration se paie et redevient visible
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.state(1), 'inactive/false/expired', 'avant le paiement : inactif, invisible, expiré');
insert into st select 'p1', public.begin_subscription_payment(pg_temp.rid(1), 'mock', 'wave', (select id from px where cur = 'XOF'), 30, 'req-essai');
select is((select j ->> 'ok' from st where k = 'p1'), 'true', 'un restaurant désactivé par l''expiration peut payer son renouvellement');
select is(pg_temp.state(1), 'inactive/false/expired', 'la tentative de paiement ne change rien tant que le webhook n''a rien confirmé');
select is((select pg_temp.hook('evt-renew-1', j ->> 'internal_reference') ->> 'outcome' from st where k = 'p1'), 'confirmed', 'le webhook signé confirme le paiement');
select is(pg_temp.state(1), 'active/true/active', 'après la confirmation : restaurant actif ET visible, abonnement actif');
select is((select count(*)::int from private.searchable_restaurants where id = pg_temp.rid(1)), 1, 'le restaurant renouvelé réapparaît dans la recherche');
select is(pg_temp.notif(1, 'restaurant_reactivated'), 'in_app', 'le propriétaire est prévenu dans l''application que son restaurant est de nouveau visible');
select is((select count(*)::int from public.audit_logs where action = 'restaurant.activate' and resource_id = pg_temp.rid(1) and after_state ->> 'reason' = 'subscription_renewed'), 1,
  'la réactivation est consignée dans l''audit');
select is((select pg_temp.hook('evt-renew-1', j ->> 'internal_reference') ->> 'outcome' from st where k = 'p1'), 'duplicate', 'rejouer le webhook ne change rien');
select is((select count(*)::int from public.notifications where restaurant_id = pg_temp.rid(1) and type = 'restaurant_reactivated'), 1, 'et ne crée pas une seconde notification');

-- Un restaurant suspendu n'est jamais réactivé par un paiement ; un restaurant désactivé volontairement (abonnement actif) ne se paie pas.
update public.subscriptions set status = 'active', expires_at = now() + interval '30 days' where restaurant_id = pg_temp.rid(4);
select is(pg_temp.state(4), 'suspended/false/active', 'un restaurant suspendu le reste, même si son abonnement redevient actif');
select pg_temp.mk(71, 'inactive', interval '30 days');
select is(public.begin_subscription_payment(pg_temp.rid(71), 'mock', 'wave', (select id from px where cur = 'XOF'), 30, null) ->> 'code', 'restaurant_not_payable',
  'un restaurant désactivé volontairement (abonnement actif) ne se paie pas');
select is(public.begin_subscription_payment(pg_temp.rid(5), 'mock', 'wave', (select id from px where cur = 'XOF'), 30, null) ->> 'code', 'restaurant_not_payable',
  'un restaurant archivé ne se paie pas');

-- ---------------------------------------------------------------------------------------------------------
-- Journal des tâches
-- ---------------------------------------------------------------------------------------------------------
insert into st select 'j1', to_jsonb(public.start_scheduled_job_run('essai-expiration', 'req-journal'));
select is((select status || '/' || (finished_at is null) from public.scheduled_job_runs where id = (select (j #>> '{}')::uuid from st where k = 'j1')),
  'running/true', 'une exécution ouverte est « en cours », sans date de fin');
select public.finish_scheduled_job_run((select (j #>> '{}')::uuid from st where k = 'j1'), 'succeeded', 7, 1, '{"expired": 7}');
select is((select status || '/' || processed_count || '/' || error_count || '/' || (finished_at is not null) from public.scheduled_job_runs where id = (select (j #>> '{}')::uuid from st where k = 'j1')),
  'succeeded/7/1/true', 'la clôture consigne le statut, les compteurs et la date de fin');
select public.finish_scheduled_job_run((select (j #>> '{}')::uuid from st where k = 'j1'), 'failed', 0, 0, '{}');
select is((select status from public.scheduled_job_runs where id = (select (j #>> '{}')::uuid from st where k = 'j1')), 'succeeded', 'une exécution close n''est plus modifiée');
select throws_ok($$select public.finish_scheduled_job_run(gen_random_uuid(), 'bizarre', 0, 0)$$, '22023', 'Statut de fin d''exécution invalide.', 'un statut de fin inconnu est refusé');

-- Une exécution restée « en cours » depuis plus d'une heure est marquée interrompue ; les lignes de plus de 90 jours sont purgées.
insert into public.scheduled_job_runs (id, job_name, status, started_at) values
  ('62000000-0000-0000-0000-000000000001', 'essai-expiration', 'running', now() - interval '2 hours');
insert into public.scheduled_job_runs (id, job_name, status, started_at, finished_at) values
  ('62000000-0000-0000-0000-000000000002', 'essai-expiration', 'succeeded', now() - interval '100 days', now() - interval '100 days');
select public.start_scheduled_job_run('essai-expiration', null);
select is((select status || '/' || (details ->> 'interrupted') from public.scheduled_job_runs where id = '62000000-0000-0000-0000-000000000001'),
  'failed/true', 'une exécution interrompue est marquée « failed » (reprise par la suivante)');
select is((select count(*)::int from public.scheduled_job_runs where id = '62000000-0000-0000-0000-000000000002'), 0, 'une ligne de plus de 90 jours est purgée');

-- ---------------------------------------------------------------------------------------------------------
-- Les clients : journal fermé, notifications limitées aux leurs
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.attempt('anon', null, $$select 1 from public.scheduled_job_runs$$), 'err:42501', 'un visiteur ne lit pas le journal des tâches');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1', $$select 1 from public.scheduled_job_runs$$), 'ok:0',
  'un restaurateur ne voit aucune ligne du journal des tâches (audit:read exigé)');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $$insert into public.scheduled_job_runs (job_name) values ('piratage')$$), 'err:42501', 'un client n''écrit pas dans le journal des tâches');

select ok((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a1') > 0, 'le propriétaire a des notifications');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000b1', $$select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a1'$$), 'ok:0',
  'un utilisateur ne lit pas les notifications d''un autre');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000b1', $$update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-0000000000a1'$$), 'ok:0',
  'ni ne les marque comme lues');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1', $$update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-0000000000a1' and channel = 'in_app'$$)::text ~ '^ok:[1-9]', true,
  'un utilisateur marque ses propres notifications comme lues');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1', $$update public.notifications set sent_at = now() where user_id = '00000000-0000-0000-0000-0000000000a1'$$), 'err:42501',
  'un utilisateur ne modifie pas la date d''envoi');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1', $$update public.notifications set delivery_error = 'x' where user_id = '00000000-0000-0000-0000-0000000000a1'$$), 'err:42501',
  'ni le code d''erreur d''envoi');
select is(pg_temp.attempt('authenticated', '00000000-0000-0000-0000-0000000000a1', $$delete from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a1'$$), 'err:42501',
  'ni ne les supprime');

select * from finish();
rollback;
