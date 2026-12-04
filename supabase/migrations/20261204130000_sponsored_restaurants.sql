-- Restaurants sponsorisés (prompt 22, seconde partie) : paiement, offre par l'administration, expiration et recherche.
--
-- Règles (décisions du propriétaire du 04/12/2026, docs/security.md et docs/payments.md) :
--   - une mise en avant dure UN MOIS, payée par le restaurateur (tarif « restaurant_sponsorship » de la devise de son pays)
--     ou offerte par un administrateur « ads:manage », avec un motif ;
--   - dans les résultats « près de moi », UN SEUL restaurant sponsorisé, éligible et à moins du rayon du paramètre
--     « sponsored.radius_km » (5 km par défaut), occupe la DEUXIÈME place : le plus proche reste premier ;
--   - une mise en avant échue disparaît à la lecture suivante, sans attendre la tâche planifiée.
--
-- Un restaurant sponsorisé n'a aucun autre privilège : s'il n'est plus éligible, il n'apparaît pas.

-- =========================================================================================================
-- 1. Mise en avant offerte : qui et quand
-- =========================================================================================================

alter table public.sponsored_restaurants
  add column offered_by uuid references public.profiles (id) on delete set null,
  add column offered_at timestamptz;

comment on column public.sponsored_restaurants.offered_by is 'Administrateur qui a offert la mise en avant ; nul pour une mise en avant payée.';
comment on column public.sponsored_restaurants.offered_at is 'Date de l''offre ; nulle pour une mise en avant payée.';

create index sponsored_restaurants_offered_by_idx on public.sponsored_restaurants (offered_by) where offered_by is not null;

-- Une mise en avant active est payée OU offerte.
alter table public.sponsored_restaurants
  drop constraint sponsored_restaurants_paid_check,
  add constraint sponsored_restaurants_paid_check check (
    status <> 'active' or payment_id is not null or offered_at is not null
  );

-- =========================================================================================================
-- 2. Démarrage d'un paiement de mise en avant
-- =========================================================================================================

-- Même principe que begin_subscription_payment : montant et devise RELUS dans pricing_plans, jamais reçus ; verrou de
-- l'abonnement (même ordre partout) ; une seule tentative récente à la fois.
--
-- Retourne { ok: true, payment_id, internal_reference, amount_minor, currency_code, covers_from, covers_to } ou
-- { ok: false, code } avec code parmi : not_found, restaurant_not_eligible, price_changed, payment_in_progress.
create or replace function public.begin_sponsorship_payment(
  p_restaurant_id uuid,
  p_provider_code text,
  p_method public.payment_method,
  p_pricing_plan_id uuid,
  p_pending_ttl_minutes integer default 30,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_currency char(3);
  v_plan record;
  v_pending record;
  v_from timestamptz;
  v_to timestamptz;
  v_payment record;
begin
  if p_pending_ttl_minutes is null or p_pending_ttl_minutes not between 1 and 1440 then
    raise exception 'Durée de validité d''une tentative hors limites (1 à 1440 minutes).' using errcode = '22023';
  end if;

  perform 1 from public.subscriptions as s where s.restaurant_id = p_restaurant_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- Seul un restaurant visible du public (actif, abonnement en cours) se met en avant.
  if not private.is_restaurant_eligible(p_restaurant_id) then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'restaurant_not_eligible');
  end if;

  select c.currency_code into v_currency
  from public.restaurants as r
  join public.countries as c on c.id = r.country_id
  where r.id = p_restaurant_id;

  select pp.id, pp.plan_code, pp.currency_code, pp.amount_minor, pp.period_months, pp.is_active,
         pp.effective_from, pp.effective_to
  into v_plan
  from public.pricing_plans as pp
  where pp.id = p_pricing_plan_id;
  if not found
     or not v_plan.is_active
     or v_plan.plan_code <> 'restaurant_sponsorship'
     or v_plan.currency_code <> v_currency
     or v_plan.effective_from > v_now
     or (v_plan.effective_to is not null and v_plan.effective_to <= v_now) then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'price_changed');
  end if;

  select p.id, p.internal_reference, p.initiated_at into v_pending
  from public.payments as p
  where p.restaurant_id = p_restaurant_id and p.purpose = 'sponsorship' and p.status = 'pending'
  order by p.initiated_at desc
  limit 1
  for update;
  if found then
    if v_pending.initiated_at > v_now - pg_catalog.make_interval(mins => p_pending_ttl_minutes) then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'payment_in_progress',
                                           'internal_reference', v_pending.internal_reference);
    end if;
    update public.payments
    set status = private.payment_next_status(status, 'canceled'), failure_code = 'abandoned', failed_at = v_now
    where id = v_pending.id;
    update public.sponsored_restaurants set status = 'canceled' where payment_id = v_pending.id and status = 'pending';
    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, after_state)
    values ('payment.abandon', 'payment', v_pending.id, 'success', p_request_id,
            pg_catalog.jsonb_build_object('status', 'canceled', 'failure_code', 'abandoned'));
  end if;

  -- Période indicative, à la suite d'une mise en avant en cours (la période exacte est fixée à la confirmation).
  select greatest(v_now, coalesce(pg_catalog.max(s.ends_at), v_now)) into v_from
  from public.sponsored_restaurants as s
  where s.restaurant_id = p_restaurant_id and s.status in ('pending', 'active');
  v_to := (v_from at time zone 'UTC' + pg_catalog.make_interval(months => v_plan.period_months)) at time zone 'UTC';

  insert into public.payments (
    restaurant_id, subscription_id, purpose, pricing_plan_id, amount_minor, currency_code, provider_code, method,
    status, covers_from, covers_to, initiated_at
  )
  values (
    p_restaurant_id, null, 'sponsorship', v_plan.id, v_plan.amount_minor, v_plan.currency_code,
    p_provider_code, p_method, 'pending', v_from, v_to, v_now
  )
  returning id, internal_reference, amount_minor, currency_code, covers_from, covers_to into v_payment;

  insert into public.sponsored_restaurants (restaurant_id, payment_id, starts_at, ends_at, status)
  values (p_restaurant_id, v_payment.id, v_from, v_to, 'pending');

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'payment_id', v_payment.id,
    'internal_reference', v_payment.internal_reference,
    'amount_minor', v_payment.amount_minor,
    'currency_code', v_payment.currency_code,
    'covers_from', v_payment.covers_from,
    'covers_to', v_payment.covers_to
  );
end;
$$;

comment on function public.begin_sponsorship_payment(uuid, text, public.payment_method, uuid, integer, text) is
  'Crée une tentative de paiement de mise en avant ; le montant est relu dans pricing_plans. Réservée à service_role.';

revoke all on function public.begin_sponsorship_payment(uuid, text, public.payment_method, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.begin_sponsorship_payment(uuid, text, public.payment_method, uuid, integer, text) to service_role;

-- =========================================================================================================
-- 3. Événements du prestataire : les abonnements gardent leur traitement, les mises en avant ont le leur
-- =========================================================================================================

-- La fonction de la phase 18 est déplacée telle quelle dans « private » ; la nouvelle fonction publique aiguille.
alter function public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)
  set schema private;
alter function private.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)
  rename to process_subscription_webhook;
revoke all on function private.process_subscription_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)
  from public, anon, authenticated, service_role;

-- Événements « payment.* » d'une mise en avant : mêmes contrôles que pour un abonnement (idempotence par événement,
-- prestataire, devise, montant, référence), dans UNE transaction.
create or replace function private.process_sponsorship_webhook(
  p_provider_code text,
  p_event_id text,
  p_event_type text,
  p_payment_id uuid,
  p_payload jsonb,
  p_provider_reference text,
  p_amount_minor bigint,
  p_currency_code text,
  p_failure_code text,
  p_request_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_payload jsonb := case when pg_catalog.jsonb_typeof(p_payload) = 'object' then p_payload else '{}'::jsonb end;
  v_failure_code text := case when p_failure_code is null then null when p_failure_code ~ '^[a-z0-9_.-]{1,64}$' then p_failure_code else 'unknown' end;
  v_reference text := pg_catalog.left(p_provider_reference, 120);
  v_event_id uuid;
  v_event record;
  v_payment record;
  v_next public.payment_status;
  v_months smallint;
  v_from timestamptz;
  v_to timestamptz;
  v_reason text;
begin
  insert into public.webhook_events (provider_code, provider_event_id, signature_verified, processing_status, attempts, payload)
  values (p_provider_code, p_event_id, true, 'processing', 1, v_payload)
  on conflict (provider_code, provider_event_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select e.id, e.processing_status into v_event
    from public.webhook_events as e
    where e.provider_code = p_provider_code and e.provider_event_id = p_event_id
    for update;
    if v_event.processing_status in ('processed', 'ignored') then
      return pg_catalog.jsonb_build_object('outcome', 'duplicate');
    end if;
    update public.webhook_events
    set processing_status = 'processing', attempts = least(attempts + 1, 100), signature_verified = true, last_error = null
    where id = v_event.id;
    v_event_id := v_event.id;
  end if;

  -- Ordre des verrous : abonnement du restaurant, puis paiement (le même que partout).
  perform 1 from public.subscriptions as s
  where s.restaurant_id = (select p.restaurant_id from public.payments as p where p.id = p_payment_id)
  for update;
  select p.id, p.restaurant_id, p.pricing_plan_id, p.amount_minor, p.currency_code, p.provider_code,
         p.provider_reference, p.status
  into v_payment
  from public.payments as p
  where p.id = p_payment_id
  for update;

  if v_payment.provider_code <> p_provider_code then
    v_reason := 'provider_mismatch';
  elsif p_event_type = 'payment.succeeded' and p_currency_code is distinct from v_payment.currency_code then
    v_reason := 'currency_mismatch';
  elsif p_event_type = 'payment.succeeded' and p_amount_minor is distinct from v_payment.amount_minor then
    v_reason := 'amount_mismatch';
  elsif v_reference is not null and v_payment.provider_reference is not null and v_reference <> v_payment.provider_reference then
    v_reason := 'reference_mismatch';
  elsif p_event_type = 'payment.succeeded' and v_reference is not null and exists (
          select 1 from public.payments as other
          where other.provider_code = p_provider_code and other.provider_reference = v_reference and other.id <> v_payment.id
        ) then
    v_reason := 'reference_conflict';
  end if;

  if v_reason is not null then
    update public.webhook_events set processing_status = 'ignored', last_error = v_reason where id = v_event_id;
    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, after_state)
    values ('payment.reject', 'webhook_event', v_event_id, 'denied', p_request_id,
            pg_catalog.jsonb_build_object('reason', v_reason, 'provider', p_provider_code, 'event_type', p_event_type));
    return pg_catalog.jsonb_build_object('outcome', 'ignored', 'reason', v_reason);
  end if;

  if p_event_type = 'payment.pending' then
    update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
    return pg_catalog.jsonb_build_object('outcome', 'noted', 'payment_id', v_payment.id);

  elsif p_event_type = 'payment.succeeded' then
    v_next := private.payment_next_status(v_payment.status, 'succeeded');
    if v_next is null then
      update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
      return pg_catalog.jsonb_build_object('outcome', 'already_confirmed', 'payment_id', v_payment.id,
                                           'restaurant_id', v_payment.restaurant_id);
    end if;

    select pp.period_months into v_months from public.pricing_plans as pp where pp.id = v_payment.pricing_plan_id;
    v_months := coalesce(v_months, 1);
    -- Une autre tentative encore « en attente » est abandonnée : ses dates ne doivent pas gêner celle qui est payée (si elle
    -- était payée à son tour, elle serait placée à la suite).
    update public.sponsored_restaurants
    set status = 'canceled'
    where restaurant_id = v_payment.restaurant_id and status = 'pending' and payment_id is distinct from v_payment.id;
    -- La mise en avant commence à l'heure de la transaction, celle que lit aussi la recherche (« now() »), ou à la suite de la
    -- période en cours.
    select greatest(pg_catalog.now(), coalesce(pg_catalog.max(s.ends_at), pg_catalog.now())) into v_from
    from public.sponsored_restaurants as s
    where s.restaurant_id = v_payment.restaurant_id and s.status = 'active';
    v_to := (v_from at time zone 'UTC' + pg_catalog.make_interval(months => v_months)) at time zone 'UTC';

    update public.payments
    set status = v_next,
        provider_reference = coalesce(provider_reference, v_reference),
        confirmed_at = v_now,
        covers_from = v_from,
        covers_to = v_to,
        failure_code = null
    where id = v_payment.id;

    insert into public.payment_transactions (
      payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref, webhook_event_id,
      payload, occurred_at
    )
    values (v_payment.id, 'charge', 'succeeded', v_payment.amount_minor, v_payment.currency_code, p_provider_code,
            v_reference, v_event_id, v_payload, v_now);

    update public.sponsored_restaurants
    set status = 'active', starts_at = v_from, ends_at = v_to
    where payment_id = v_payment.id;

    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
    values
      ('payment.confirm', 'payment', v_payment.id, 'success', p_request_id,
       pg_catalog.jsonb_build_object('status', v_payment.status),
       pg_catalog.jsonb_build_object('status', v_next, 'amount_minor', v_payment.amount_minor,
                                     'currency_code', v_payment.currency_code, 'provider', p_provider_code)),
      ('sponsorship.activate', 'restaurant', v_payment.restaurant_id, 'success', p_request_id, null,
       pg_catalog.jsonb_build_object('starts_at', v_from, 'ends_at', v_to));

    update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
    return pg_catalog.jsonb_build_object('outcome', 'confirmed', 'payment_id', v_payment.id,
                                         'restaurant_id', v_payment.restaurant_id);

  else
    -- payment.failed ou payment.canceled
    v_next := private.payment_next_status(v_payment.status, case when p_event_type = 'payment.failed' then 'failed' else 'canceled' end);
    if v_next is null then
      update public.webhook_events set processing_status = 'ignored', last_error = 'stale_event' where id = v_event_id;
      return pg_catalog.jsonb_build_object('outcome', 'ignored', 'reason', 'stale_event', 'payment_id', v_payment.id);
    end if;

    update public.payments
    set status = v_next,
        failure_code = case when p_event_type = 'payment.canceled' then coalesce(v_failure_code, 'canceled_by_payer') else coalesce(v_failure_code, 'unknown') end,
        failed_at = v_now
    where id = v_payment.id;
    insert into public.payment_transactions (
      payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref, webhook_event_id,
      payload, occurred_at
    )
    values (v_payment.id, 'charge', 'failed', v_payment.amount_minor, v_payment.currency_code, p_provider_code,
            null, v_event_id, v_payload, v_now);
    update public.sponsored_restaurants set status = 'canceled' where payment_id = v_payment.id and status = 'pending';

    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
    values (case when p_event_type = 'payment.failed' then 'payment.fail' else 'payment.cancel' end,
            'payment', v_payment.id, 'success', p_request_id,
            pg_catalog.jsonb_build_object('status', v_payment.status),
            pg_catalog.jsonb_build_object('status', v_next, 'provider', p_provider_code));

    update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
    return pg_catalog.jsonb_build_object('outcome', case when p_event_type = 'payment.failed' then 'failed' else 'canceled' end,
                                         'payment_id', v_payment.id, 'restaurant_id', v_payment.restaurant_id);
  end if;
end;
$$;

revoke all on function private.process_sponsorship_webhook(text, text, text, uuid, jsonb, text, bigint, text, text, text) from public;

create function public.process_payment_webhook(
  p_provider_code text,
  p_event_id text,
  p_event_type text,
  p_internal_reference text,
  p_payload jsonb,
  p_provider_reference text default null,
  p_amount_minor bigint default null,
  p_currency_code text default null,
  p_failure_code text default null,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sponsorship uuid;
begin
  if p_event_type in ('payment.succeeded', 'payment.failed', 'payment.canceled', 'payment.pending') then
    select p.id into v_sponsorship
    from public.payments as p
    where p.internal_reference = p_internal_reference and p.purpose = 'sponsorship';
  end if;

  if v_sponsorship is not null then
    return private.process_sponsorship_webhook(
      p_provider_code, p_event_id, p_event_type, v_sponsorship, p_payload, p_provider_reference, p_amount_minor,
      p_currency_code, p_failure_code, p_request_id
    );
  end if;

  return private.process_subscription_webhook(
    p_provider_code, p_event_id, p_event_type, p_internal_reference, p_payload, p_provider_reference, p_amount_minor,
    p_currency_code, p_failure_code, p_request_id
  );
end;
$$;

comment on function public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text) is
  'Applique un événement de prestataire déjà authentifié (abonnement ou mise en avant). Réservée à service_role.';

revoke all on function public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)
  from public, anon, authenticated;
grant execute on function public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)
  to service_role;

-- Un remboursement TOTAL retire la mise en avant qu'il finançait.
create or replace function private.cancel_refunded_sponsorship()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.sponsored_restaurants set status = 'canceled'
  where payment_id = new.id and status in ('pending', 'active');
  if found then
    insert into public.audit_logs (action, resource_type, resource_id, outcome, after_state)
    values ('sponsorship.cancel', 'restaurant', new.restaurant_id, 'success',
            pg_catalog.jsonb_build_object('reason', 'refunded', 'payment_id', new.id));
  end if;
  return null;
end;
$$;

revoke all on function private.cancel_refunded_sponsorship() from public;

create trigger payments_z_cancel_refunded_sponsorship
  after update of status on public.payments
  for each row when (new.purpose = 'sponsorship' and new.status = 'refunded' and old.status is distinct from new.status)
  execute function private.cancel_refunded_sponsorship();

-- =========================================================================================================
-- 4. Expiration (tâche planifiée du prompt 19)
-- =========================================================================================================

-- Termine les mises en avant échues et abandonne les tentatives de plus d'un jour. Idempotente ; deux exécutions
-- simultanées ne traitent jamais la même ligne. La recherche, elle, n'attend pas : elle lit les dates.
create or replace function public.expire_due_sponsorships(p_limit integer default 500, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_ended integer := 0;
  v_canceled integer := 0;
  v_row record;
begin
  if p_limit is null or p_limit not between 1 and 5000 then
    raise exception 'Taille de lot hors limites (1 à 5000).' using errcode = '22023';
  end if;

  for v_row in
    select s.id, s.restaurant_id from public.sponsored_restaurants as s
    where s.status = 'active' and s.ends_at <= v_now
    order by s.ends_at, s.id
    limit p_limit
    for update skip locked
  loop
    update public.sponsored_restaurants set status = 'ended' where id = v_row.id;
    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
    values ('sponsorship.expire', 'restaurant', v_row.restaurant_id, 'success', p_request_id,
            pg_catalog.jsonb_build_object('status', 'active'), pg_catalog.jsonb_build_object('status', 'ended'));
    v_ended := v_ended + 1;
  end loop;

  for v_row in
    select s.id, p.id as payment_id
    from public.sponsored_restaurants as s
    join public.payments as p on p.id = s.payment_id
    where s.status = 'pending' and p.status = 'pending' and p.initiated_at <= v_now - interval '24 hours'
    order by p.initiated_at, s.id
    limit p_limit
    for update of s, p skip locked
  loop
    update public.payments
    set status = private.payment_next_status(status, 'canceled'), failure_code = 'abandoned', failed_at = v_now
    where id = v_row.payment_id;
    update public.sponsored_restaurants set status = 'canceled' where id = v_row.id;
    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, after_state)
    values ('payment.abandon', 'payment', v_row.payment_id, 'success', p_request_id,
            pg_catalog.jsonb_build_object('status', 'canceled', 'failure_code', 'abandoned'));
    v_canceled := v_canceled + 1;
  end loop;

  return pg_catalog.jsonb_build_object('ended', v_ended, 'canceled', v_canceled);
end;
$$;

comment on function public.expire_due_sponsorships(integer, text) is
  'Termine les mises en avant échues et abandonne les paiements en attente depuis un jour. Réservée à service_role.';

revoke all on function public.expire_due_sponsorships(integer, text) from public, anon, authenticated;
grant execute on function public.expire_due_sponsorships(integer, text) to service_role;

-- =========================================================================================================
-- 5. Administration : offrir ou arrêter une mise en avant (« ads:manage », motif obligatoire)
-- =========================================================================================================

create or replace function private.admin_grant_sponsorship(p_restaurant_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  -- Heure de la transaction : celle que lit la recherche.
  v_now timestamptz := pg_catalog.now();
  v_from timestamptz;
  v_to timestamptz;
  v_id uuid;
begin
  perform private.require_permission('ads:manage');
  v_reason := private.require_reason(p_reason);

  perform 1 from public.subscriptions as s where s.restaurant_id = p_restaurant_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not private.is_restaurant_eligible(p_restaurant_id) then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_eligible');
  end if;

  -- À la suite d'une mise en avant en cours (ou en attente de paiement) : aucun jour perdu, aucun chevauchement.
  select greatest(v_now, coalesce(pg_catalog.max(s.ends_at), v_now)) into v_from
  from public.sponsored_restaurants as s
  where s.restaurant_id = p_restaurant_id and s.status in ('pending', 'active');
  v_to := (v_from at time zone 'UTC' + interval '1 month') at time zone 'UTC';

  insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at, status, offered_by, offered_at)
  values (p_restaurant_id, v_from, v_to, 'active', (select auth.uid()), v_now)
  returning id into v_id;

  perform private.audit_admin_action(
    'sponsorship.grant', 'restaurant', p_restaurant_id, null,
    pg_catalog.jsonb_build_object('sponsorship_id', v_id, 'starts_at', v_from, 'ends_at', v_to, 'reason', v_reason)
  );

  return pg_catalog.jsonb_build_object('ok', true, 'sponsorship_id', v_id, 'restaurant_id', p_restaurant_id);
end;
$$;

create or replace function private.admin_end_sponsorship(p_sponsorship_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_row record;
begin
  perform private.require_permission('ads:manage');
  v_reason := private.require_reason(p_reason);

  select s.id, s.restaurant_id, s.status, s.ends_at into v_row
  from public.sponsored_restaurants as s
  where s.id = p_sponsorship_id
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_row.status not in ('pending', 'active') then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_status');
  end if;

  update public.sponsored_restaurants set status = 'canceled' where id = v_row.id;

  perform private.audit_admin_action(
    'sponsorship.end', 'restaurant', v_row.restaurant_id,
    pg_catalog.jsonb_build_object('sponsorship_id', v_row.id, 'status', v_row.status, 'ends_at', v_row.ends_at),
    pg_catalog.jsonb_build_object('status', 'canceled', 'reason', v_reason)
  );

  return pg_catalog.jsonb_build_object('ok', true, 'restaurant_id', v_row.restaurant_id);
end;
$$;

-- Liste pour l'administration. « ads:manage » ne donne pas le droit de lire les fiches des restaurants : seuls le nom,
-- l'identifiant d'adresse et les dates sont rendus. Les mises en avant en cours ou à venir viennent en premier.
create or replace function private.admin_list_sponsorships(p_limit integer, p_offset integer)
returns table (
  id uuid,
  restaurant_id uuid,
  restaurant_name text,
  restaurant_slug text,
  status public.sponsorship_status,
  starts_at timestamptz,
  ends_at timestamptz,
  offered boolean,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_permission('ads:manage');
  return query
  select s.id, s.restaurant_id, r.name, r.slug, s.status, s.starts_at, s.ends_at, s.offered_at is not null,
         pg_catalog.count(*) over ()
  from public.sponsored_restaurants as s
  join public.restaurants as r on r.id = s.restaurant_id
  order by (s.status in ('pending', 'active') and s.ends_at > pg_catalog.now()) desc, s.starts_at desc, s.id
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.admin_list_sponsorships(p_limit integer default 20, p_offset integer default 0)
returns table (
  id uuid,
  restaurant_id uuid,
  restaurant_name text,
  restaurant_slug text,
  status public.sponsorship_status,
  starts_at timestamptz,
  ends_at timestamptz,
  offered boolean,
  total_count bigint
)
language sql stable security invoker set search_path = ''
as $$ select * from private.admin_list_sponsorships(p_limit, p_offset); $$;

-- Restaurants auxquels offrir une mise en avant, cherchés par leur nom dans TOUTE la plateforme (la recherche publique exige
-- une zone ou une position). Seuls les restaurants visibles du public, donc éligibles, avec leurs seules données publiques.
create or replace function private.admin_find_sponsorship_candidates(p_query text, p_limit integer)
returns table (id uuid, slug text, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_query text := nullif(pg_catalog.btrim(coalesce(p_query, '')), '');
  v_pattern text;
begin
  perform private.require_permission('ads:manage');
  if v_query is null or pg_catalog.char_length(v_query) < 3 or pg_catalog.char_length(v_query) > 100 then
    raise exception 'Nom de recherche invalide.' using errcode = '22023';
  end if;
  -- Motif « contient » : les caractères spéciaux de LIKE sont neutralisés (même règle que la recherche publique).
  v_pattern := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
    private.search_normalize(v_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
  select r.id, r.slug, r.name
  from private.searchable_restaurants as r
  where r.name_search like v_pattern
  order by r.name, r.id
  limit least(greatest(coalesce(p_limit, 10), 1), 20);
end;
$$;

create or replace function public.admin_find_sponsorship_candidates(p_query text, p_limit integer default 10)
returns table (id uuid, slug text, name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.admin_find_sponsorship_candidates(p_query, p_limit); $$;

create or replace function public.admin_grant_sponsorship(p_restaurant_id uuid, p_reason text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_grant_sponsorship(p_restaurant_id, p_reason); $$;

create or replace function public.admin_end_sponsorship(p_sponsorship_id uuid, p_reason text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_end_sponsorship(p_sponsorship_id, p_reason); $$;

revoke all on function
  public.admin_grant_sponsorship(uuid, text),
  public.admin_end_sponsorship(uuid, text),
  private.admin_grant_sponsorship(uuid, text),
  private.admin_end_sponsorship(uuid, text),
  public.admin_list_sponsorships(integer, integer),
  private.admin_list_sponsorships(integer, integer),
  public.admin_find_sponsorship_candidates(text, integer),
  private.admin_find_sponsorship_candidates(text, integer)
from public, anon;

grant execute on function
  public.admin_grant_sponsorship(uuid, text),
  public.admin_end_sponsorship(uuid, text),
  private.admin_grant_sponsorship(uuid, text),
  private.admin_end_sponsorship(uuid, text),
  public.admin_list_sponsorships(integer, integer),
  private.admin_list_sponsorships(integer, integer),
  public.admin_find_sponsorship_candidates(text, integer),
  private.admin_find_sponsorship_candidates(text, integer)
to authenticated;

-- =========================================================================================================
-- 6. Recherche « près de moi » avec la place sponsorisée
-- =========================================================================================================

-- Mises en avant EN COURS de restaurants éligibles, avec le rayon du paramètre. Aucune donnée privée.
create view private.sponsored_candidates as
select
  r.id, r.slug, r.name, r.location, r.phone_country_code, r.phone_number, sp.priority,
  coalesce(
    (select (s.value #>> '{}')::double precision from public.platform_settings as s where s.key = 'sponsored.radius_km'),
    5
  ) * 1000 as radius_m
from private.searchable_restaurants as r
join public.sponsored_restaurants as sp on sp.restaurant_id = r.id
where sp.status = 'active' and sp.starts_at <= now() and sp.ends_at > now();

grant select on private.sponsored_candidates to anon, authenticated;

-- Même classement que search_nearby_restaurants (distance, identifiant), plus UNE place réservée :
--   - le sponsorisé retenu (priorité la plus haute, puis le plus proche) est éligible et dans le rayon ;
--   - il occupe la deuxième place ; s'il est lui-même le plus proche, il reste premier ;
--   - il n'apparaît qu'UNE fois : les pages suivantes ne le répètent pas ;
--   - la page compte toujours dix restaurants au plus, sponsorisé compris. Sous trois résultats demandés, pas de place
--     sponsorisée (le curseur doit toujours désigner un restaurant du classement par distance).
create or replace function public.search_nearby_with_sponsored(
  p_latitude double precision,
  p_longitude double precision,
  p_limit integer default 10,
  p_after_distance double precision default null,
  p_after_id uuid default null
)
returns table (
  id uuid,
  slug text,
  name text,
  thumbnail_path text,
  distance_m double precision,
  phone_country_code text,
  phone_number text,
  sponsored boolean
)
language plpgsql
stable
security invoker
rows 10
set search_path = ''
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 10);
  v_origin extensions.geography;
  v_sponsor uuid;
  v_after_distance double precision := p_after_distance;
  v_exact double precision;
begin
  if p_latitude is null or p_longitude is null
     or not (p_latitude between -90 and 90) or not (p_longitude between -180 and 180) then
    raise exception 'Coordonnées invalides.' using errcode = '22023';
  end if;
  if (p_after_distance is null) <> (p_after_id is null)
     or p_after_distance < 0 or p_after_distance >= 'Infinity'::double precision or p_after_distance = 'NaN'::double precision then
    raise exception 'Curseur invalide.' using errcode = '22023';
  end if;

  v_origin := extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography;

  if v_limit >= 3 then
    select c.id into v_sponsor
    from private.sponsored_candidates as c
    where extensions.st_dwithin(c.location, v_origin, c.radius_m)
    order by c.priority desc, (c.location operator(extensions.<->) v_origin), c.id
    limit 1;
  end if;

  if v_sponsor is null then
    return query
    select n.id, n.slug, n.name, n.thumbnail_path, n.distance_m, n.phone_country_code, n.phone_number, false
    from public.search_nearby_restaurants(p_latitude, p_longitude, v_limit, p_after_distance, p_after_id) as n;
    return;
  end if;

  -- Distance exacte de la dernière ligne vue (voir search_nearby_restaurants).
  if p_after_id is not null then
    select (r.location operator(extensions.<->) v_origin) into v_exact
    from private.searchable_restaurants as r where r.id = p_after_id;
    v_after_distance := coalesce(v_exact, p_after_distance);
  end if;

  return query
  with natural_rows as (
    select r.id, r.slug, r.name, r.phone_country_code, r.phone_number,
           (r.location operator(extensions.<->) v_origin) as distance
    from private.searchable_restaurants as r
    where r.id <> v_sponsor
      and (p_after_id is null or ((r.location operator(extensions.<->) v_origin), r.id) > (v_after_distance, p_after_id))
    order by (r.location operator(extensions.<->) v_origin), r.id
    -- La première page réserve une place au sponsorisé.
    limit case when p_after_id is null then v_limit - 1 else v_limit end
  ),
  ranked as (
    select n.*, pg_catalog.row_number() over (order by n.distance, n.id) as rank from natural_rows as n
  ),
  sponsor as (
    select r.id, r.slug, r.name, r.phone_country_code, r.phone_number,
           (r.location operator(extensions.<->) v_origin) as distance
    from private.searchable_restaurants as r
    where p_after_id is null and r.id = v_sponsor
  ),
  page as (
    -- Places : 1 (le plus proche), 2 (le sponsorisé), 3 et suivantes.
    select k.id, k.slug, k.name, k.phone_country_code, k.phone_number, k.distance, false as sponsored,
           case when k.rank = 1 then 1 else k.rank + 1 end as place
    from ranked as k
    union all
    select s.id, s.slug, s.name, s.phone_country_code, s.phone_number, s.distance, true,
           case when exists (select 1 from ranked as k where (k.distance, k.id) < (s.distance, s.id)) then 2 else 0 end
    from sponsor as s
  )
  select pg.id, pg.slug, pg.name, ph.thumbnail_path, pg.distance, pg.phone_country_code, pg.phone_number, pg.sponsored
  from page as pg
  left join private.searchable_primary_photos as ph on ph.restaurant_id = pg.id
  order by pg.place;
end;
$$;

comment on function public.search_nearby_with_sponsored(double precision, double precision, integer, double precision, uuid) is
  'Recherche « près de moi » avec une place sponsorisée (la deuxième) : mêmes colonnes que search_nearby_restaurants, plus « sponsored ».';

revoke all on function public.search_nearby_with_sponsored(double precision, double precision, integer, double precision, uuid) from public;
grant execute on function public.search_nearby_with_sponsored(double precision, double precision, integer, double precision, uuid) to anon, authenticated;
