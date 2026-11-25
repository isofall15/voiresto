-- Expiration automatique des abonnements (phase 19, cahier des charges partie 6.3, docs/runbooks/cron.md).
--
-- But : porter DANS LA BASE les opérations qui doivent être atomiques, idempotentes et reprenables :
--   1. scheduled_job_runs : journal d'exécution des tâches planifiées (début, fin, nombre de lignes, erreurs expurgées) ;
--   2. expire_due_subscriptions : repère les abonnements actifs dont l'échéance est dépassée SELON L'HORLOGE DE LA BASE (jamais une
--      valeur envoyée par un navigateur), les passe à « expired », met le restaurant actif à « inactive » (le recalcul de
--      is_publicly_visible est fait par les déclencheurs de la phase 7), écrit l'audit et crée les notifications. Traitement par
--      lots avec verrouillage « FOR UPDATE SKIP LOCKED » (deux exécutions simultanées ne traitent jamais la même ligne) ; chaque
--      ligne est isolée par un point de sauvegarde (une ligne en échec ne bloque ni ne défait les autres, et elle est reprise à
--      l'exécution suivante puisque son statut n'a pas changé) ; rejouer la fonction ne change rien de plus (idempotence) ;
--   3. enqueue_expiry_reminders : rappels à J-7, J-3 et J-1, un seul par abonnement, échéance et seuil (clé d'unicité) ;
--   4. claim_pending_emails et mark_email_delivery : file d'envoi des e-mails (la ligne « notifications » du canal « email » EST
--      la file ; un bail temporaire évite l'envoi simultané par deux exécutions ; reprise après échec avec attente croissante) ;
--   5. un déclencheur : le renouvellement d'un abonnement expiré (« expired » vers « active », par un webhook de paiement signé)
--      remet le restaurant « inactive » à « active » ; le restaurant redevient visible, le propriétaire est prévenu ;
--   6. begin_subscription_payment : un restaurant « inactive » dont l'abonnement est « expired » peut se payer (« le propriétaire
--      conserve l'accès à son espace et peut renouveler à tout moment », cahier 6.3, points 4 et 5).
--
-- Sécurité : toutes les fonctions sont SECURITY DEFINER (chemin de recherche vide) et exécutables par « service_role » SEULEMENT.
-- La clé de service n'est utilisée par l'application qu'après vérification du secret de la tâche (CRON_SECRET).

-- =========================================================================================================
-- 1. Journal d'exécution des tâches planifiées
-- =========================================================================================================

create table public.scheduled_job_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  -- Identifiant de requête (corrélation avec les journaux du serveur).
  request_id text,
  status text not null default 'running',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  -- Lignes traitées (abonnements expirés, rappels créés, e-mails envoyés...) et erreurs rencontrées pendant l'exécution.
  processed_count integer not null default 0,
  error_count integer not null default 0,
  -- Détail par étape : compteurs et CODES d'erreur seulement, jamais de message libre ni de donnée personnelle.
  details jsonb not null default '{}'::jsonb,

  constraint scheduled_job_runs_job_name_check check (job_name ~ '^[a-z][a-z0-9_-]{1,59}$'),
  constraint scheduled_job_runs_status_check check (status in ('running', 'succeeded', 'partial', 'failed')),
  constraint scheduled_job_runs_request_id_check check (
    request_id is null or (char_length(request_id) between 1 and 100 and request_id !~ '[\x01-\x1f\x7f]')
  ),
  constraint scheduled_job_runs_counts_check check (processed_count >= 0 and error_count >= 0),
  constraint scheduled_job_runs_details_check check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 8192),
  -- Une exécution terminée a une date de fin ; une exécution en cours n'en a pas.
  constraint scheduled_job_runs_finished_check check ((status = 'running') = (finished_at is null))
);

comment on table public.scheduled_job_runs is 'Journal d''exécution des tâches planifiées (début, fin, compteurs, codes d''erreur). Écrit par le serveur seulement ; lu par audit:read.';
comment on column public.scheduled_job_runs.details is 'Compteurs et codes d''erreur par étape, sans donnée personnelle.';

create index scheduled_job_runs_job_started_idx on public.scheduled_job_runs (job_name, started_at desc);

create trigger scheduled_job_runs_a_forbid_client_writes
  before insert or update or delete on public.scheduled_job_runs
  for each row execute function private.forbid_client_writes();

alter table public.scheduled_job_runs enable row level security;
alter table public.scheduled_job_runs force row level security;

-- Lecture réservée aux administrateurs qui détiennent « audit:read » (docs/roles-permissions.md, section 5.5).
grant select on public.scheduled_job_runs to authenticated;
create policy scheduled_job_runs_select_auditor on public.scheduled_job_runs
  for select to authenticated
  using ((select private.has_permission('audit:read')));

-- Ouvre une ligne de journal. Une exécution restée « running » depuis plus d'une heure (fonction arrêtée en route) est
-- marquée « failed » : la trace dit qu'elle a été interrompue, et ses lots non traités sont repris par celle-ci. Les lignes de
-- plus de 90 jours sont supprimées (journal d'exploitation, pas journal d'audit).
create or replace function public.start_scheduled_job_run(p_job_name text, p_request_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_id uuid;
begin
  update public.scheduled_job_runs
  set status = 'failed', finished_at = v_now,
      details = pg_catalog.jsonb_build_object('interrupted', true)
  where job_name = p_job_name and status = 'running' and started_at < v_now - interval '1 hour';

  delete from public.scheduled_job_runs where started_at < v_now - interval '90 days';

  insert into public.scheduled_job_runs (job_name, request_id, started_at)
  values (p_job_name, p_request_id, v_now)
  returning id into v_id;
  return v_id;
end;
$$;

comment on function public.start_scheduled_job_run(text, text) is
  'Ouvre une ligne du journal des tâches planifiées. Réservée à service_role.';

-- Clôt une ligne de journal avec le résultat. Idempotente : une exécution déjà close n'est pas modifiée.
create or replace function public.finish_scheduled_job_run(
  p_run_id uuid,
  p_status text,
  p_processed integer,
  p_errors integer,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('succeeded', 'partial', 'failed') then
    raise exception 'Statut de fin d''exécution invalide.' using errcode = '22023';
  end if;
  update public.scheduled_job_runs
  set status = p_status,
      finished_at = pg_catalog.clock_timestamp(),
      processed_count = greatest(coalesce(p_processed, 0), 0),
      error_count = greatest(coalesce(p_errors, 0), 0),
      details = coalesce(p_details, '{}'::jsonb)
  where id = p_run_id and status = 'running';
end;
$$;

comment on function public.finish_scheduled_job_run(uuid, text, integer, integer, jsonb) is
  'Clôt une ligne du journal des tâches planifiées. Réservée à service_role.';

-- =========================================================================================================
-- 2. Notifications : suivi de l'envoi par e-mail
-- =========================================================================================================

-- Pour le canal « email », la ligne de « notifications » est la file d'envoi : « sent_at » dit si le message est parti,
-- « delivery_attempts » combien de fois on a essayé, « next_attempt_at » quand le réessayer (bail ou attente), « delivery_error »
-- le CODE de la dernière erreur (jamais un message libre). Ces colonnes restent nulles pour le canal « in_app ».
alter table public.notifications
  add column sent_at timestamptz,
  add column delivery_attempts smallint not null default 0,
  add column next_attempt_at timestamptz,
  add column delivery_error text;

alter table public.notifications
  add constraint notifications_delivery_attempts_check check (delivery_attempts between 0 and 20),
  add constraint notifications_delivery_error_check check (delivery_error is null or delivery_error ~ '^[a-z0-9_]{1,60}$'),
  add constraint notifications_delivery_channel_check check (
    channel = 'email'
    or (sent_at is null and delivery_attempts = 0 and next_attempt_at is null and delivery_error is null)
  );

comment on column public.notifications.sent_at is 'Date d''envoi du message (canal email) ; nulle tant qu''il n''est pas parti.';
comment on column public.notifications.delivery_attempts is 'Nombre de tentatives d''envoi (canal email).';
comment on column public.notifications.next_attempt_at is 'Prochaine tentative d''envoi permise : bail pendant l''envoi, attente après un échec (canal email).';
comment on column public.notifications.delivery_error is 'Code de la dernière erreur d''envoi (sans message libre ni donnée personnelle).';

-- File d'envoi : e-mails non envoyés, du plus ancien au plus récent.
create index notifications_email_pending_idx on public.notifications (created_at, id)
  where channel = 'email' and sent_at is null;

-- Le client ne marque qu'une notification comme lue : les colonnes d'envoi lui sont fermées comme les autres (le GRANT de
-- colonne de la phase 8 les refusait déjà ; le déclencheur est la seconde barrière).
drop trigger notifications_b_guard_update on public.notifications;
create trigger notifications_b_guard_update
  before update on public.notifications
  for each row execute function private.guard_server_columns(
    'id', 'user_id', 'restaurant_id', 'type', 'channel', 'payload', 'locale', 'dedupe_key', 'created_at',
    'sent_at', 'delivery_attempts', 'next_attempt_at', 'delivery_error'
  );

-- =========================================================================================================
-- 3. Expiration des abonnements échus
-- =========================================================================================================

-- Traite UN lot d'abonnements échus (au plus p_batch_size). L'appelant boucle tant que « scanned » vaut p_batch_size, en passant
-- dans p_exclude les identifiants déjà en échec dans cette exécution (une ligne qui échoue toujours ne bloque pas les suivantes).
--
-- Retourne { scanned, processed, failed, failed_ids, error_codes, slugs } : « slugs » est la liste des identifiants d'URL des
-- restaurants désactivés (information publique), pour invalider leurs pages publiques.
create or replace function public.expire_due_subscriptions(
  p_batch_size integer default 100,
  p_exclude uuid[] default '{}',
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_row record;
  v_restaurant record;
  v_next public.subscription_status;
  v_was_active boolean;
  v_scanned integer := 0;
  v_processed integer := 0;
  v_failed uuid[] := '{}'::uuid[];
  v_codes text[] := '{}'::text[];
  v_slugs text[] := '{}'::text[];
begin
  if p_batch_size is null or p_batch_size not between 1 and 1000 then
    raise exception 'Taille de lot hors limites (1 à 1000).' using errcode = '22023';
  end if;

  for v_row in
    select s.id, s.restaurant_id, s.expires_at, s.status
    from public.subscriptions as s
    where s.status = 'active'
      and s.expires_at <= v_now
      and s.id <> all (coalesce(p_exclude, '{}'::uuid[]))
    order by s.expires_at, s.id
    limit p_batch_size
    for update of s skip locked
  loop
    v_scanned := v_scanned + 1;
    begin
      v_next := private.subscription_next_status(v_row.status, 'period_elapsed');
      if v_next is null then
        continue;
      end if;

      update public.subscriptions set status = v_next where id = v_row.id;

      select r.id, r.slug, r.status, r.owner_id into v_restaurant
      from public.restaurants as r
      where r.id = v_row.restaurant_id
      for update;

      v_was_active := v_restaurant.status = 'active';
      if v_was_active then
        update public.restaurants set status = 'inactive' where id = v_restaurant.id;
      end if;

      insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
      values ('subscription.expire', 'subscription', v_row.id, 'success', p_request_id,
              pg_catalog.jsonb_build_object('status', v_row.status, 'expires_at', v_row.expires_at),
              pg_catalog.jsonb_build_object('status', v_next));

      if v_was_active then
        insert into public.audit_logs (action, resource_type, resource_id, outcome, request_id, before_state, after_state)
        values ('restaurant.deactivate', 'restaurant', v_restaurant.id, 'success', p_request_id,
                pg_catalog.jsonb_build_object('status', 'active'),
                pg_catalog.jsonb_build_object('status', 'inactive', 'reason', 'subscription_expired'));

        -- Une notification dans l'application et un e-mail, une seule fois par abonnement et échéance (clé d'unicité).
        insert into public.notifications (user_id, restaurant_id, type, channel, payload, locale, dedupe_key)
        select v_restaurant.owner_id, v_restaurant.id, 'subscription_expired', c.channel,
               pg_catalog.jsonb_build_object('expires_at', v_row.expires_at), p.preferred_locale,
               'expired:' || v_row.id::text || ':' || floor(extract(epoch from v_row.expires_at))::bigint::text
                 || ':' || c.channel::text
        from public.profiles as p
        cross join (values ('in_app'::public.notification_channel), ('email'::public.notification_channel)) as c (channel)
        where p.id = v_restaurant.owner_id
        on conflict (dedupe_key) do nothing;

        v_slugs := pg_catalog.array_append(v_slugs, v_restaurant.slug);
      end if;

      v_processed := v_processed + 1;
    exception when others then
      -- Le point de sauvegarde annule les écritures de CETTE ligne seulement. Son statut n'ayant pas changé, la prochaine
      -- exécution la reprend. Seul le code d'erreur est conservé (jamais le message, qui peut citer des valeurs).
      v_failed := pg_catalog.array_append(v_failed, v_row.id);
      if not (sqlstate = any (v_codes)) then
        v_codes := pg_catalog.array_append(v_codes, sqlstate);
      end if;
    end;
  end loop;

  return pg_catalog.jsonb_build_object(
    'scanned', v_scanned,
    'processed', v_processed,
    'failed', pg_catalog.cardinality(v_failed),
    'failed_ids', pg_catalog.to_jsonb(v_failed),
    'error_codes', pg_catalog.to_jsonb(v_codes),
    'slugs', pg_catalog.to_jsonb(v_slugs)
  );
end;
$$;

comment on function public.expire_due_subscriptions(integer, uuid[], text) is
  'Expire un lot d''abonnements échus (horloge de la base, verrouillage SKIP LOCKED, idempotent). Réservée à service_role.';

-- =========================================================================================================
-- 4. Rappels avant expiration (J-7, J-3, J-1)
-- =========================================================================================================

-- Pour chaque abonnement actif d'un restaurant actif qui expire dans les 7 jours, crée UN rappel (notification dans l'application
-- et e-mail) pour le seuil applicable : 1 jour si l'échéance est à moins de 24 h, 3 jours à moins de 72 h, sinon 7 jours. La clé
-- d'unicité (abonnement, échéance, seuil, canal) empêche tout doublon, même si la tâche est rejouée ou lancée deux fois ; un
-- renouvellement change l'échéance, donc les rappels du cycle suivant sont de nouveaux rappels. Si la tâche a manqué un seuil,
-- seul le seuil courant est envoyé (jamais un rappel périmé).
--
-- Retourne { candidates, created } : l'appelant boucle tant que « candidates » vaut p_limit.
create or replace function public.enqueue_expiry_reminders(p_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_candidates integer;
  v_created integer;
begin
  if p_limit is null or p_limit not between 1 and 5000 then
    raise exception 'Taille de lot hors limites (1 à 5000).' using errcode = '22023';
  end if;

  with due as (
    select s.id as subscription_id, s.expires_at, r.id as restaurant_id, r.owner_id,
           case
             when s.expires_at <= v_now + interval '1 day' then 1
             when s.expires_at <= v_now + interval '3 days' then 3
             else 7
           end as days
    from public.subscriptions as s
    join public.restaurants as r on r.id = s.restaurant_id
    where s.status = 'active'
      and r.status = 'active'
      and s.expires_at > v_now
      and s.expires_at <= v_now + interval '7 days'
  ),
  keyed as (
    select due.*,
           'expiring:' || due.subscription_id::text || ':' || floor(extract(epoch from due.expires_at))::bigint::text
             || ':d' || due.days::text as base_key
    from due
  ),
  todo as (
    select k.*
    from keyed as k
    where not exists (
      select 1 from public.notifications as n where n.dedupe_key = k.base_key || ':in_app'
    )
    order by k.expires_at, k.subscription_id
    limit p_limit
  ),
  inserted as (
    insert into public.notifications (user_id, restaurant_id, type, channel, payload, locale, dedupe_key)
    select t.owner_id, t.restaurant_id, 'subscription_expiring', c.channel,
           pg_catalog.jsonb_build_object('days', t.days, 'expires_at', t.expires_at), p.preferred_locale,
           t.base_key || ':' || c.channel::text
    from todo as t
    join public.profiles as p on p.id = t.owner_id
    cross join (values ('in_app'::public.notification_channel), ('email'::public.notification_channel)) as c (channel)
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select (select count(*) from todo), (select count(*) from inserted) into v_candidates, v_created;

  return pg_catalog.jsonb_build_object('candidates', v_candidates, 'created', v_created);
end;
$$;

comment on function public.enqueue_expiry_reminders(integer) is
  'Crée les rappels J-7, J-3 et J-1 (un seul par abonnement, échéance et seuil). Réservée à service_role.';

-- =========================================================================================================
-- 5. File d'envoi des e-mails
-- =========================================================================================================

-- Réserve un lot d'e-mails à envoyer et retourne, pour chacun, ce que le serveur doit savoir pour le composer : type, paramètres,
-- langue, adresse du destinataire et nom du restaurant. L'adresse n'est lue ici que pour l'envoi : elle n'est jamais copiée dans
-- « notifications » ni dans un journal. La réservation incrémente le nombre de tentatives et pose un bail (p_lease_minutes) : une
-- seconde exécution simultanée ne voit pas ces lignes (SKIP LOCKED) et, si le serveur s'arrête avant de signaler le résultat,
-- les lignes redeviennent disponibles à la fin du bail. Les messages de plus de trois jours ne sont plus envoyés (un rappel
-- périmé serait trompeur), ni au-delà de p_max_attempts tentatives.
create or replace function public.claim_pending_emails(
  p_batch_size integer default 50,
  p_lease_minutes integer default 15,
  p_max_attempts integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_result jsonb;
begin
  if p_batch_size is null or p_batch_size not between 1 and 500
     or p_lease_minutes is null or p_lease_minutes not between 1 and 240
     or p_max_attempts is null or p_max_attempts not between 1 and 20 then
    raise exception 'Paramètres de réservation hors limites.' using errcode = '22023';
  end if;

  with picked as (
    select n.id
    from public.notifications as n
    where n.channel = 'email'
      and n.sent_at is null
      and n.delivery_attempts < p_max_attempts
      and (n.next_attempt_at is null or n.next_attempt_at <= v_now)
      and n.created_at > v_now - interval '3 days'
    order by n.created_at, n.id
    limit p_batch_size
    for update skip locked
  ),
  claimed as (
    update public.notifications as n
    set delivery_attempts = n.delivery_attempts + 1,
        next_attempt_at = v_now + pg_catalog.make_interval(mins => p_lease_minutes)
    from picked
    where n.id = picked.id
    returning n.id, n.user_id, n.restaurant_id, n.type, n.payload, n.locale
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', c.id,
           'type', c.type,
           'payload', c.payload,
           'locale', coalesce(c.locale, p.preferred_locale),
           'email', p.email::text,
           'restaurant_name', r.name
         )), '[]'::jsonb)
  into v_result
  from claimed as c
  join public.profiles as p on p.id = c.user_id
  left join public.restaurants as r on r.id = c.restaurant_id;

  return v_result;
end;
$$;

comment on function public.claim_pending_emails(integer, integer, integer) is
  'Réserve un lot d''e-mails à envoyer (bail, SKIP LOCKED) et retourne de quoi les composer. Réservée à service_role.';

-- Consigne le résultat d'un envoi. Succès : date d'envoi. Échec : code d'erreur et attente croissante avant la prochaine
-- tentative (30 minutes par tentative déjà faite). Idempotente : un message déjà parti n'est pas modifié.
create or replace function public.mark_email_delivery(
  p_id uuid,
  p_sent boolean,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_sent then
    update public.notifications
    set sent_at = v_now, next_attempt_at = null, delivery_error = null
    where id = p_id and channel = 'email' and sent_at is null;
  else
    update public.notifications
    set delivery_error = case when p_error_code ~ '^[a-z0-9_]{1,60}$' then p_error_code else 'unknown' end,
        next_attempt_at = v_now + pg_catalog.make_interval(mins => 30 * greatest(delivery_attempts, 1))
    where id = p_id and channel = 'email' and sent_at is null;
  end if;
end;
$$;

comment on function public.mark_email_delivery(uuid, boolean, text) is
  'Consigne le résultat d''un envoi d''e-mail (date d''envoi, ou code d''erreur et attente). Réservée à service_role.';

-- =========================================================================================================
-- 6. Renouvellement : le restaurant redevient actif
-- =========================================================================================================

-- Déclenché quand un abonnement « expired » repasse à « active » (le seul chemin est un paiement confirmé par un webhook
-- signé, ou plus tard une décision de l'administration). Le restaurant « inactive » repasse à « active » : le déclencheur de
-- visibilité (phase 7) le rend visible dans la même transaction. Un restaurant suspendu, archivé ou autre n'est PAS touché.
-- Un restaurant que le propriétaire avait lui-même désactivé puis laissé expirer redevient lui aussi actif au paiement : le
-- paiement exprime le souhait d'être visible, et le propriétaire peut le désactiver de nouveau (docs/runbooks/cron.md).
create or replace function private.reactivate_restaurant_on_renewal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant_id uuid;
  v_owner_id uuid;
begin
  update public.restaurants as r
  set status = 'active'
  where r.id = new.restaurant_id and r.status = 'inactive'
  returning r.id, r.owner_id into v_restaurant_id, v_owner_id;

  if v_restaurant_id is null then
    return null;
  end if;

  insert into public.audit_logs (action, resource_type, resource_id, outcome, before_state, after_state)
  values ('restaurant.activate', 'restaurant', v_restaurant_id, 'success',
          pg_catalog.jsonb_build_object('status', 'inactive'),
          pg_catalog.jsonb_build_object('status', 'active', 'reason', 'subscription_renewed'));

  insert into public.notifications (user_id, restaurant_id, type, channel, payload, locale, dedupe_key)
  select v_owner_id, v_restaurant_id, 'restaurant_reactivated', 'in_app',
         pg_catalog.jsonb_build_object('expires_at', new.expires_at), p.preferred_locale,
         'reactivated:' || new.id::text || ':' || floor(extract(epoch from new.expires_at))::bigint::text || ':in_app'
  from public.profiles as p
  where p.id = v_owner_id
  on conflict (dedupe_key) do nothing;

  return null;
end;
$$;

create trigger subscriptions_c_reactivate_restaurant
  after update of status on public.subscriptions
  for each row
  when (old.status = 'expired' and new.status = 'active')
  execute function private.reactivate_restaurant_on_renewal();

-- =========================================================================================================
-- 7. Paiement d'un restaurant désactivé par l'expiration
-- =========================================================================================================

-- Identique à la version de la phase 18 (migration 20261124120000), à UNE différence près : un restaurant « inactive » dont
-- l'abonnement est « expired » se paie (renouvellement après expiration). Un restaurant « inactive » dont l'abonnement n'est pas
-- expiré (désactivé volontairement) ne se paie toujours pas. Voir cette migration pour la description complète.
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

  -- Seuls un restaurant en attente de paiement ou actif se paie, ainsi qu'un restaurant désactivé PAR L'EXPIRATION de son
  -- abonnement (renouvellement) ; jamais un abonnement suspendu (levée par l'administration).
  if v_restaurant.status not in ('pending_payment', 'active')
     and not (v_restaurant.status = 'inactive' and v_subscription.status = 'expired') then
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

-- =========================================================================================================
-- Droits : aucune de ces fonctions n'est exécutable par un client
-- =========================================================================================================

revoke all on function private.reactivate_restaurant_on_renewal() from public;

revoke all on function public.start_scheduled_job_run(text, text) from public, anon, authenticated;
grant execute on function public.start_scheduled_job_run(text, text) to service_role;

revoke all on function public.finish_scheduled_job_run(uuid, text, integer, integer, jsonb) from public, anon, authenticated;
grant execute on function public.finish_scheduled_job_run(uuid, text, integer, integer, jsonb) to service_role;

revoke all on function public.expire_due_subscriptions(integer, uuid[], text) from public, anon, authenticated;
grant execute on function public.expire_due_subscriptions(integer, uuid[], text) to service_role;

revoke all on function public.enqueue_expiry_reminders(integer) from public, anon, authenticated;
grant execute on function public.enqueue_expiry_reminders(integer) to service_role;

revoke all on function public.claim_pending_emails(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_pending_emails(integer, integer, integer) to service_role;

revoke all on function public.mark_email_delivery(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.mark_email_delivery(uuid, boolean, text) to service_role;

-- « create or replace » conserve les droits existants de begin_subscription_payment ; on les réaffirme par prudence.
revoke all on function public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)
  from public, anon, authenticated;
grant execute on function public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)
  to service_role;
