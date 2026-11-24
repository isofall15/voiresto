-- Traitement des paiements d'abonnement (phase 18, docs/payments.md).
--
-- But : porter DANS LA BASE les opérations qui doivent être atomiques et idempotentes :
--   1. les deux machines d'états (abonnement et paiement), sous forme de tables de transitions : tout ce qui n'y figure pas
--      est interdit ; la copie TypeScript (src/lib/payments/state-machine.ts) est comparée à ce fichier par un test ;
--   2. begin_subscription_payment : crée une tentative de paiement « pending » dont le montant est RELU dans pricing_plans
--      (jamais reçu en paramètre), en verrouillant l'abonnement (aucun double paiement) ;
--   3. process_payment_webhook : applique UN événement de prestataire déjà authentifié par le serveur (signature vérifiée par
--      le code) : idempotence par événement, rapprochement référence + montant, paiement, journal, abonnement, restaurant et
--      audit dans UNE seule transaction.
--
-- Sécurité : les deux fonctions sont SECURITY DEFINER (chemin de recherche vide) et exécutables par « service_role »
-- SEULEMENT (ni anon, ni authenticated, ni PUBLIC) : un client n'a aucun moyen de confirmer un paiement. L'ordre des verrous
-- est partout le même (abonnement, puis paiement) : pas d'interblocage entre un paiement qui démarre et un webhook.

-- =========================================================================================================
-- Machine d'états de l'abonnement
-- =========================================================================================================

-- Événements : payment_succeeded, payment_failed (phase 18) ; period_elapsed (prompt 19), suspend, reinstate et cancel
-- (prompts 20-21). Retourne NULL si la transition est interdite.
create or replace function private.subscription_next_status(
  p_from public.subscription_status,
  p_event text
)
returns public.subscription_status
language sql
immutable
set search_path = ''
as $$
  select t.to_status
  from (
    values
      ('pending'::public.subscription_status, 'payment_succeeded', 'active'::public.subscription_status),
      ('pending'::public.subscription_status, 'payment_failed', 'payment_failed'::public.subscription_status),
      ('payment_failed'::public.subscription_status, 'payment_succeeded', 'active'::public.subscription_status),
      ('payment_failed'::public.subscription_status, 'payment_failed', 'payment_failed'::public.subscription_status),
      ('active'::public.subscription_status, 'payment_succeeded', 'active'::public.subscription_status),
      ('active'::public.subscription_status, 'payment_failed', 'active'::public.subscription_status),
      ('active'::public.subscription_status, 'period_elapsed', 'expired'::public.subscription_status),
      ('active'::public.subscription_status, 'suspend', 'suspended'::public.subscription_status),
      ('active'::public.subscription_status, 'cancel', 'canceled'::public.subscription_status),
      ('expired'::public.subscription_status, 'payment_succeeded', 'active'::public.subscription_status),
      ('expired'::public.subscription_status, 'payment_failed', 'expired'::public.subscription_status),
      ('expired'::public.subscription_status, 'suspend', 'suspended'::public.subscription_status),
      ('expired'::public.subscription_status, 'cancel', 'canceled'::public.subscription_status),
      ('suspended'::public.subscription_status, 'payment_succeeded', 'suspended'::public.subscription_status),
      ('suspended'::public.subscription_status, 'payment_failed', 'suspended'::public.subscription_status),
      ('suspended'::public.subscription_status, 'reinstate', 'active'::public.subscription_status),
      ('suspended'::public.subscription_status, 'cancel', 'canceled'::public.subscription_status),
      ('canceled'::public.subscription_status, 'payment_succeeded', 'active'::public.subscription_status),
      ('canceled'::public.subscription_status, 'payment_failed', 'canceled'::public.subscription_status)
  ) as t (from_status, event, to_status)
  where t.from_status = p_from and t.event = p_event;
$$;

comment on function private.subscription_next_status(public.subscription_status, text) is
  'Machine d''états de l''abonnement : état d''arrivée d''un événement, ou NULL si la transition est interdite.';

-- =========================================================================================================
-- Machine d'états du paiement
-- =========================================================================================================

-- Événements : succeeded, failed, canceled, refund_partial, refund_full. Retourne NULL si la transition est interdite
-- (par exemple un échec tardif sur un paiement déjà confirmé : il est ignoré, jamais appliqué).
create or replace function private.payment_next_status(
  p_from public.payment_status,
  p_event text
)
returns public.payment_status
language sql
immutable
set search_path = ''
as $$
  select t.to_status
  from (
    values
      ('pending'::public.payment_status, 'succeeded', 'succeeded'::public.payment_status),
      ('pending'::public.payment_status, 'failed', 'failed'::public.payment_status),
      ('pending'::public.payment_status, 'canceled', 'canceled'::public.payment_status),
      ('failed'::public.payment_status, 'succeeded', 'succeeded'::public.payment_status),
      ('canceled'::public.payment_status, 'succeeded', 'succeeded'::public.payment_status),
      ('succeeded'::public.payment_status, 'refund_partial', 'partially_refunded'::public.payment_status),
      ('succeeded'::public.payment_status, 'refund_full', 'refunded'::public.payment_status),
      ('partially_refunded'::public.payment_status, 'refund_partial', 'partially_refunded'::public.payment_status),
      ('partially_refunded'::public.payment_status, 'refund_full', 'refunded'::public.payment_status)
  ) as t (from_status, event, to_status)
  where t.from_status = p_from and t.event = p_event;
$$;

comment on function private.payment_next_status(public.payment_status, text) is
  'Machine d''états du paiement : état d''arrivée d''un événement, ou NULL si la transition est interdite.';

revoke all on function private.subscription_next_status(public.subscription_status, text) from public;
revoke all on function private.payment_next_status(public.payment_status, text) from public;

-- =========================================================================================================
-- Démarrage d'un paiement d'abonnement
-- =========================================================================================================

-- Crée la tentative de paiement « pending » d'un restaurant. Le MONTANT et la DEVISE viennent de la version de prix
-- demandée, relue ici dans pricing_plans : elle doit être exactement la version en vigueur pour la devise du pays du
-- restaurant (sinon « price_changed »). Aucun montant n'est accepté en paramètre.
--
-- Retourne un objet JSON : { ok: true, payment_id, internal_reference, amount_minor, currency_code, covers_from, covers_to }
-- ou { ok: false, code } avec code parmi : not_found, restaurant_not_payable, subscription_not_payable, price_changed,
-- payment_in_progress (et alors internal_reference de la tentative en cours).
create or replace function public.begin_subscription_payment(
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
  v_restaurant record;
  v_subscription record;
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

  select r.id, r.status, r.country_id into v_restaurant
  from public.restaurants as r
  where r.id = p_restaurant_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- Verrou de l'abonnement : deux démarrages simultanés se suivent, le second voit la tentative du premier.
  select s.id, s.status, s.expires_at into v_subscription
  from public.subscriptions as s
  where s.restaurant_id = p_restaurant_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- Seuls un restaurant en attente de paiement ou actif se paie ; jamais un abonnement suspendu (levée par l'administration).
  if v_restaurant.status not in ('pending_payment', 'active') then
    return jsonb_build_object('ok', false, 'code', 'restaurant_not_payable');
  end if;
  if private.subscription_next_status(v_subscription.status, 'payment_succeeded') is null
     or v_subscription.status = 'suspended' then
    return jsonb_build_object('ok', false, 'code', 'subscription_not_payable');
  end if;

  select c.currency_code into v_currency
  from public.countries as c
  where c.id = v_restaurant.country_id;

  -- La version de prix demandée doit être exactement celle en vigueur : active, du produit d'abonnement, dans la devise du
  -- pays, valide à cet instant.
  select pp.id, pp.plan_code, pp.currency_code, pp.amount_minor, pp.period_months, pp.is_active,
         pp.effective_from, pp.effective_to
  into v_plan
  from public.pricing_plans as pp
  where pp.id = p_pricing_plan_id;
  if not found
     or not v_plan.is_active
     or v_plan.plan_code <> 'restaurant_base'
     or v_plan.currency_code <> v_currency
     or v_plan.effective_from > v_now
     or (v_plan.effective_to is not null and v_plan.effective_to <= v_now) then
    return jsonb_build_object('ok', false, 'code', 'price_changed');
  end if;

  -- Une tentative en attente récente bloque la suivante ; une tentative ancienne est abandonnée.
  select p.id, p.internal_reference, p.initiated_at into v_pending
  from public.payments as p
  where p.subscription_id = v_subscription.id and p.purpose = 'subscription' and p.status = 'pending'
  for update;
  if found then
    if v_pending.initiated_at > v_now - pg_catalog.make_interval(mins => p_pending_ttl_minutes) then
      return jsonb_build_object('ok', false, 'code', 'payment_in_progress',
                                'internal_reference', v_pending.internal_reference);
    end if;
    update public.payments
    set status = private.payment_next_status(status, 'canceled'), failure_code = 'abandoned', failed_at = v_now
    where id = v_pending.id;
    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, after_state)
    values ('payment.abandon', 'payment', v_pending.id, 'success', p_request_id,
            pg_catalog.jsonb_build_object('status', 'canceled', 'failure_code', 'abandoned'));
  end if;

  -- Période indicative (la période exacte est fixée à la confirmation, sous verrou).
  v_from := case
    when v_subscription.status = 'active' and v_subscription.expires_at > v_now then v_subscription.expires_at
    else v_now
  end;
  v_to := (v_from at time zone 'UTC' + pg_catalog.make_interval(months => v_plan.period_months)) at time zone 'UTC';

  insert into public.payments (
    restaurant_id, subscription_id, purpose, pricing_plan_id, amount_minor, currency_code, provider_code, method,
    status, covers_from, covers_to, initiated_at
  )
  values (
    p_restaurant_id, v_subscription.id, 'subscription', v_plan.id, v_plan.amount_minor, v_plan.currency_code,
    p_provider_code, p_method, 'pending', v_from, v_to, v_now
  )
  returning id, internal_reference, amount_minor, currency_code, covers_from, covers_to into v_payment;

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

comment on function public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text) is
  'Crée une tentative de paiement d''abonnement ; le montant est relu dans pricing_plans, jamais reçu. Réservée à service_role.';

-- =========================================================================================================
-- Traitement d'un événement de prestataire
-- =========================================================================================================

-- Applique UN événement déjà authentifié (signature vérifiée par le serveur avant l'appel). Types : payment.succeeded,
-- payment.failed, payment.canceled, payment.pending, refund.succeeded, refund.failed.
--
-- p_provider_reference : référence du paiement chez le prestataire (événements de paiement) ou du remboursement (événements
-- de remboursement). p_payload : charge utile EXPURGÉE par l'adaptateur (aucune donnée personnelle).
--
-- Retourne { outcome, reason?, restaurant_id?, payment_id?, subscription_status? } avec outcome parmi : confirmed,
-- already_confirmed, failed, canceled, noted, refunded, refund_failed, duplicate, ignored (et alors reason).
create or replace function public.process_payment_webhook(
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
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_payload jsonb := case when pg_catalog.jsonb_typeof(p_payload) = 'object' then p_payload else '{}'::jsonb end;
  -- Code d'échec : celui du prestataire s'il a la forme attendue par la base, « unknown » sinon, nul s'il est absent.
  v_failure_code text := case when p_failure_code is null then null when p_failure_code ~ '^[a-z0-9_.-]{1,64}$' then p_failure_code else 'unknown' end;
  v_reference text := pg_catalog.left(p_provider_reference, 120);
  v_event_id uuid;
  v_event record;
  v_found record;
  v_payment record;
  v_subscription record;
  v_refund record;
  v_restaurant_status public.restaurant_status;
  v_next_payment public.payment_status;
  v_next_subscription public.subscription_status;
  v_months smallint;
  v_from timestamptz;
  v_to timestamptz;
  v_total_refunded bigint;
  v_reason text;
begin
  if p_event_type is null
     or p_event_type not in ('payment.succeeded', 'payment.failed', 'payment.canceled', 'payment.pending',
                             'refund.succeeded', 'refund.failed') then
    raise exception 'Type d''événement inconnu.' using errcode = '22023';
  end if;

  -- 1. Idempotence : un événement (prestataire, identifiant) n'est traité qu'une fois.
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
      return jsonb_build_object('outcome', 'duplicate');
    end if;
    -- Reprise d'un événement resté « failed » ou « received » : même traitement, une tentative de plus.
    update public.webhook_events
    set processing_status = 'processing', attempts = least(attempts + 1, 100), signature_verified = true, last_error = null
    where id = v_event.id;
    v_event_id := v_event.id;
  end if;

  -- 2. Le paiement est retrouvé par sa référence INTERNE (jamais par une valeur que seul le prestataire connaît).
  select p.id, p.subscription_id into v_found
  from public.payments as p
  where p.internal_reference = p_internal_reference;
  if not found then
    v_reason := 'unknown_reference';
  else
    -- Ordre des verrous : abonnement, puis paiement (le même que begin_subscription_payment).
    if v_found.subscription_id is not null then
      select s.id, s.status, s.expires_at, s.started_at into v_subscription
      from public.subscriptions as s
      where s.id = v_found.subscription_id
      for update;
    end if;
    select p.id, p.restaurant_id, p.subscription_id, p.pricing_plan_id, p.amount_minor, p.currency_code, p.provider_code,
           p.provider_reference, p.status
    into v_payment
    from public.payments as p
    where p.id = v_found.id
    for update;

    if v_payment.provider_code <> p_provider_code then
      v_reason := 'provider_mismatch';
    elsif p_event_type in ('payment.succeeded', 'refund.succeeded', 'refund.failed')
          and p_currency_code is distinct from v_payment.currency_code then
      v_reason := 'currency_mismatch';
    elsif p_event_type = 'payment.succeeded' and p_amount_minor is distinct from v_payment.amount_minor then
      -- Le montant attendu est celui de la base : un événement qui en annonce un autre n'active rien.
      v_reason := 'amount_mismatch';
    elsif p_event_type like 'payment.%' and v_payment.subscription_id is null then
      -- Paiement de sponsorisation : traité par le prompt 21, pas ici.
      v_reason := 'unsupported_purpose';
    elsif p_event_type like 'payment.%' and v_reference is not null and v_payment.provider_reference is not null
          and v_reference <> v_payment.provider_reference then
      v_reason := 'reference_mismatch';
    elsif p_event_type = 'payment.succeeded' and v_reference is not null and exists (
            select 1 from public.payments as other
            where other.provider_code = p_provider_code and other.provider_reference = v_reference and other.id <> v_payment.id
          ) then
      v_reason := 'reference_conflict';
    end if;
  end if;

  if v_reason is not null then
    update public.webhook_events set processing_status = 'ignored', last_error = v_reason where id = v_event_id;
    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, after_state)
    values ('payment.reject', 'webhook_event', v_event_id, 'denied', p_request_id,
            pg_catalog.jsonb_build_object('reason', v_reason, 'provider', p_provider_code, 'event_type', p_event_type));
    return jsonb_build_object('outcome', 'ignored', 'reason', v_reason);
  end if;

  -- 3. Application de l'événement.
  if p_event_type = 'payment.pending' then
    update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
    return jsonb_build_object('outcome', 'noted', 'payment_id', v_payment.id);

  elsif p_event_type = 'payment.succeeded' then
    v_next_payment := private.payment_next_status(v_payment.status, 'succeeded');
    if v_next_payment is null then
      -- Déjà confirmé (ou remboursé ensuite) : un second événement de succès n'a AUCUN effet.
      update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
      return jsonb_build_object('outcome', 'already_confirmed', 'payment_id', v_payment.id,
                                'restaurant_id', v_payment.restaurant_id);
    end if;

    select pp.period_months into v_months from public.pricing_plans as pp where pp.id = v_payment.pricing_plan_id;
    v_months := coalesce(v_months, 1);
    -- Renouvellement avant l'échéance : la période commence à l'échéance (aucun jour perdu) ; sinon, à la confirmation.
    v_from := case
      when v_subscription.status in ('active', 'suspended') and v_subscription.expires_at > v_now then v_subscription.expires_at
      else v_now
    end;
    v_to := (v_from at time zone 'UTC' + pg_catalog.make_interval(months => v_months)) at time zone 'UTC';

    update public.payments
    set status = v_next_payment,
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

    v_next_subscription := private.subscription_next_status(v_subscription.status, 'payment_succeeded');
    -- Un abonnement « suspended » garde son statut (la table le dit) : la période est prolongée, l'administration décide.
    update public.subscriptions
    set status = v_next_subscription,
        pricing_plan_id = v_payment.pricing_plan_id,
        amount_minor = v_payment.amount_minor,
        currency_code = v_payment.currency_code,
        started_at = coalesce(started_at, v_now),
        expires_at = v_to,
        last_payment_at = v_now,
        payment_status = 'succeeded',
        transaction_reference = v_reference
    where id = v_subscription.id;

    -- Premier paiement : le restaurant devient actif (la visibilité est recalculée par les déclencheurs de la phase 7).
    select r.status into v_restaurant_status from public.restaurants as r where r.id = v_payment.restaurant_id;
    if v_restaurant_status = 'pending_payment' then
      update public.restaurants set status = 'active' where id = v_payment.restaurant_id;
    end if;

    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
    values
      ('payment.confirm', 'payment', v_payment.id, 'success', p_request_id,
       pg_catalog.jsonb_build_object('status', v_payment.status),
       pg_catalog.jsonb_build_object('status', v_next_payment, 'amount_minor', v_payment.amount_minor,
                                     'currency_code', v_payment.currency_code, 'provider', p_provider_code)),
      (case when v_subscription.status in ('active', 'suspended') then 'subscription.extend' else 'subscription.activate' end,
       'subscription', v_subscription.id, 'success', p_request_id,
       pg_catalog.jsonb_build_object('status', v_subscription.status, 'expires_at', v_subscription.expires_at),
       pg_catalog.jsonb_build_object('status', v_next_subscription, 'expires_at', v_to,
                                     'needs_review', v_subscription.status = 'suspended'));
    if v_restaurant_status = 'pending_payment' then
      insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
      values ('restaurant.activate', 'restaurant', v_payment.restaurant_id, 'success', p_request_id,
              pg_catalog.jsonb_build_object('status', 'pending_payment'), pg_catalog.jsonb_build_object('status', 'active'));
    end if;

    update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
    return pg_catalog.jsonb_build_object(
      'outcome', 'confirmed',
      'payment_id', v_payment.id,
      'restaurant_id', v_payment.restaurant_id,
      'subscription_status', v_next_subscription,
      'restaurant_activated', v_restaurant_status = 'pending_payment'
    );

  elsif p_event_type in ('payment.failed', 'payment.canceled') then
    v_next_payment := private.payment_next_status(v_payment.status, case when p_event_type = 'payment.failed' then 'failed' else 'canceled' end);
    if v_next_payment is null then
      -- Un échec tardif sur un paiement déjà confirmé, ou déjà terminé : ignoré (jamais appliqué).
      update public.webhook_events set processing_status = 'ignored', last_error = 'stale_event' where id = v_event_id;
      return jsonb_build_object('outcome', 'ignored', 'reason', 'stale_event', 'payment_id', v_payment.id);
    end if;

    update public.payments
    set status = v_next_payment,
        failure_code = case when p_event_type = 'payment.canceled' then coalesce(v_failure_code, 'canceled_by_payer') else coalesce(v_failure_code, 'unknown') end,
        failed_at = v_now
    where id = v_payment.id;
    -- Le montant d'une opération échouée est celui du paiement (la base, pas l'événement) ; aucune référence de transaction.
    insert into public.payment_transactions (
      payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref, webhook_event_id,
      payload, occurred_at
    )
    values (v_payment.id, 'charge', 'failed', v_payment.amount_minor, v_payment.currency_code, p_provider_code,
            null, v_event_id, v_payload, v_now);

    -- Un échec fait passer un premier paiement (« pending ») à « payment_failed » ; un abonnement actif ou expiré ne change
    -- pas (la table des transitions le dit). Une annulation par le payeur ne change jamais le statut de l'abonnement.
    if p_event_type = 'payment.failed' then
      v_next_subscription := private.subscription_next_status(v_subscription.status, 'payment_failed');
    else
      v_next_subscription := v_subscription.status;
    end if;
    update public.subscriptions
    set status = coalesce(v_next_subscription, status),
        payment_status = case when p_event_type = 'payment.failed' then 'failed'::public.payment_status else 'canceled'::public.payment_status end
    where id = v_subscription.id;

    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
    values (case when p_event_type = 'payment.failed' then 'payment.fail' else 'payment.cancel' end,
            'payment', v_payment.id, 'success', p_request_id,
            pg_catalog.jsonb_build_object('status', v_payment.status),
            pg_catalog.jsonb_build_object('status', v_next_payment, 'provider', p_provider_code));

    update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
    return pg_catalog.jsonb_build_object(
      'outcome', case when p_event_type = 'payment.failed' then 'failed' else 'canceled' end,
      'payment_id', v_payment.id,
      'restaurant_id', v_payment.restaurant_id,
      'subscription_status', coalesce(v_next_subscription, v_subscription.status)
    );

  else
    -- Remboursements : refund.succeeded ou refund.failed. La référence du remboursement chez le prestataire est obligatoire.
    if v_reference is null then
      update public.webhook_events set processing_status = 'ignored', last_error = 'missing_refund_reference' where id = v_event_id;
      return jsonb_build_object('outcome', 'ignored', 'reason', 'missing_refund_reference');
    end if;
    if v_payment.status not in ('succeeded', 'partially_refunded', 'refunded') then
      update public.webhook_events set processing_status = 'ignored', last_error = 'payment_not_refundable' where id = v_event_id;
      return jsonb_build_object('outcome', 'ignored', 'reason', 'payment_not_refundable');
    end if;

    select rf.id, rf.status, rf.amount_minor into v_refund
    from public.refunds as rf
    where rf.payment_id = v_payment.id and rf.provider_refund_reference = v_reference
    for update;

    if p_event_type = 'refund.failed' then
      if not found then
        update public.webhook_events set processing_status = 'ignored', last_error = 'unknown_refund' where id = v_event_id;
        return jsonb_build_object('outcome', 'ignored', 'reason', 'unknown_refund');
      end if;
      if v_refund.status <> 'succeeded' then
        update public.refunds set status = 'failed' where id = v_refund.id;
        insert into public.payment_transactions (
          payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref, webhook_event_id,
          payload, occurred_at
        )
        values (v_payment.id, 'refund', 'failed', v_refund.amount_minor, v_payment.currency_code, p_provider_code,
                null, v_event_id, v_payload, v_now);
        insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, after_state)
        values ('refund.fail', 'payment', v_payment.id, 'success', p_request_id,
                pg_catalog.jsonb_build_object('refund_id', v_refund.id, 'provider', p_provider_code));
      end if;
      update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
      return jsonb_build_object('outcome', 'refund_failed', 'payment_id', v_payment.id, 'restaurant_id', v_payment.restaurant_id);
    end if;

    -- refund.succeeded
    if p_amount_minor is null or p_amount_minor <= 0 then
      update public.webhook_events set processing_status = 'ignored', last_error = 'missing_amount' where id = v_event_id;
      return jsonb_build_object('outcome', 'ignored', 'reason', 'missing_amount');
    end if;

    if found and v_refund.amount_minor <> p_amount_minor then
      update public.webhook_events set processing_status = 'ignored', last_error = 'refund_amount_mismatch' where id = v_event_id;
      return jsonb_build_object('outcome', 'ignored', 'reason', 'refund_amount_mismatch');
    end if;

    if found and v_refund.status = 'succeeded' then
      -- Déjà enregistré : aucun effet.
      update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
      return jsonb_build_object('outcome', 'refunded', 'payment_id', v_payment.id, 'restaurant_id', v_payment.restaurant_id);
    end if;

    -- La référence du remboursement ne peut pas être celle d'une opération d'un AUTRE paiement (unicité par prestataire) :
    -- l'événement est ignoré (200) plutôt que de faire échouer la transaction (500 et réessais sans fin du prestataire).
    if exists (
      select 1 from public.payment_transactions as t
      where t.provider_code = p_provider_code and t.provider_transaction_ref = v_reference and t.payment_id <> v_payment.id
    ) then
      update public.webhook_events set processing_status = 'ignored', last_error = 'reference_conflict' where id = v_event_id;
      return jsonb_build_object('outcome', 'ignored', 'reason', 'reference_conflict');
    end if;

    select coalesce(pg_catalog.sum(rf.amount_minor), 0) into v_total_refunded
    from public.refunds as rf
    where rf.payment_id = v_payment.id and rf.status <> 'failed' and (v_refund.id is null or rf.id <> v_refund.id);
    if v_total_refunded + p_amount_minor > v_payment.amount_minor then
      update public.webhook_events set processing_status = 'ignored', last_error = 'refund_exceeds_payment' where id = v_event_id;
      insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, after_state)
      values ('payment.reject', 'webhook_event', v_event_id, 'denied', p_request_id,
              pg_catalog.jsonb_build_object('reason', 'refund_exceeds_payment', 'provider', p_provider_code));
      return jsonb_build_object('outcome', 'ignored', 'reason', 'refund_exceeds_payment');
    end if;

    if v_refund.id is not null then
      update public.refunds set status = 'succeeded' where id = v_refund.id;
    else
      -- Remboursement déclenché depuis le tableau de bord du prestataire : il est enregistré ici.
      insert into public.refunds (payment_id, amount_minor, currency_code, status, provider_refund_reference)
      values (v_payment.id, p_amount_minor, v_payment.currency_code, 'succeeded', v_reference);
    end if;
    insert into public.payment_transactions (
      payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref, webhook_event_id,
      payload, occurred_at
    )
    values (v_payment.id, 'refund', 'succeeded', p_amount_minor, v_payment.currency_code, p_provider_code,
            v_reference, v_event_id, v_payload, v_now);

    v_total_refunded := v_total_refunded + p_amount_minor;
    v_next_payment := private.payment_next_status(
      v_payment.status,
      case when v_total_refunded >= v_payment.amount_minor then 'refund_full' else 'refund_partial' end
    );
    if v_next_payment is not null and v_next_payment <> v_payment.status then
      update public.payments set status = v_next_payment where id = v_payment.id;
    end if;

    insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
    values ('refund.confirm', 'payment', v_payment.id, 'success', p_request_id,
            pg_catalog.jsonb_build_object('status', v_payment.status),
            pg_catalog.jsonb_build_object('status', coalesce(v_next_payment, v_payment.status), 'refunded_minor', v_total_refunded,
                                          'provider', p_provider_code));

    update public.webhook_events set processing_status = 'processed', processed_at = v_now, last_error = null where id = v_event_id;
    return jsonb_build_object('outcome', 'refunded', 'payment_id', v_payment.id, 'restaurant_id', v_payment.restaurant_id);
  end if;
end;
$$;

comment on function public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text) is
  'Applique un événement de prestataire déjà authentifié : idempotent, rapproché de la base, transactionnel. Réservée à service_role.';

-- Aucun client n'exécute ces fonctions : ni PUBLIC, ni anon, ni authenticated. Seule la clé de service (webhook signé,
-- action serveur après contrôle d'identité) les appelle.
revoke all on function public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)
  from public, anon, authenticated;
grant execute on function public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)
  to service_role;

revoke all on function public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)
  from public, anon, authenticated;
grant execute on function public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)
  to service_role;
