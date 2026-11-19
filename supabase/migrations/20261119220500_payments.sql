-- Paiements : notifications du prestataire, tentatives de paiement, journal des transactions et remboursements.
--
-- But : une architecture de paiement modulaire, idempotente et traçable (docs/architecture.md, ADR-004) :
--   - webhook_events       : chaque notification d'un prestataire, reçue une seule fois (idempotence) ;
--   - payments             : une tentative de paiement, avec le montant calculé par le serveur ;
--   - payment_transactions : journal IMMUABLE des opérations financières (jamais modifié ni supprimé) ;
--   - refunds              : remboursements d'un paiement confirmé, bornés par son montant.
-- Le prestataire est une donnée (code texte), pas un type figé : en ajouter un ne modifie pas le schéma.
--
-- Montants : entiers dans l'unité minimale de la devise, jamais de flottant. Dates : timestamptz (UTC).
-- Sécurité : RLS activée et forcée, sans politique. AUCUN client n'écrit dans ces tables : seul le serveur (webhooks
-- signés, fonctions serveur) le fait. Les charges utiles stockées sont expurgées : aucune donnée personnelle
-- (numéro de mobile, par exemple) n'y est conservée.

-- Notifications reçues d'un prestataire de paiement.
create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider_code text not null,
  -- Identifiant de l'événement chez le prestataire : unique par prestataire (idempotence : un événement rejoué
  -- n'est traité qu'une fois).
  provider_event_id text not null,
  -- Signature vérifiée par le serveur. Un événement non vérifié n'est jamais traité.
  signature_verified boolean not null default false,
  processing_status public.webhook_processing_status not null default 'received',
  attempts integer not null default 0,
  -- Charge utile EXPURGÉE : sans donnée personnelle.
  payload jsonb not null default '{}'::jsonb,
  last_error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint webhook_events_provider_event_key unique (provider_code, provider_event_id),
  constraint webhook_events_provider_code_check check (provider_code ~ '^[a-z][a-z0-9_]{1,31}$'),
  constraint webhook_events_provider_event_id_check check (
    char_length(provider_event_id) between 1 and 200 and provider_event_id !~ '[\x01-\x1f\x7f]'
  ),
  constraint webhook_events_attempts_check check (attempts between 0 and 100),
  constraint webhook_events_payload_check check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 16384),
  constraint webhook_events_last_error_check check (last_error is null or char_length(last_error) <= 500),
  -- Un événement dont la signature n'est pas vérifiée n'est ni en cours de traitement ni traité.
  constraint webhook_events_verified_check check (
    signature_verified or processing_status not in ('processing', 'processed')
  ),
  constraint webhook_events_processed_at_check check ((processing_status = 'processed') = (processed_at is not null))
);

comment on table public.webhook_events is 'Notifications reçues d''un prestataire de paiement : idempotence et preuve de la vérification de signature.';
comment on column public.webhook_events.provider_event_id is 'Identifiant de l''événement chez le prestataire, unique par prestataire.';
comment on column public.webhook_events.signature_verified is 'Vrai si la signature a été vérifiée par le serveur.';
comment on column public.webhook_events.payload is 'Charge utile expurgée (aucune donnée personnelle).';
comment on column public.webhook_events.attempts is 'Nombre de tentatives de traitement.';

create index webhook_events_pending_idx
  on public.webhook_events (received_at) where processing_status in ('received', 'failed');

create trigger webhook_events_a_forbid_client_writes
  before insert or update or delete on public.webhook_events
  for each row execute function private.forbid_client_writes();
create trigger webhook_events_z_updated_at
  before update on public.webhook_events
  for each row execute function private.set_updated_at();

-- Tentatives de paiement.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete restrict,
  -- Abonnement payé (nul pour une sponsorisation).
  subscription_id uuid,
  purpose public.payment_purpose not null default 'subscription',
  -- Version de prix appliquée (copie du montant calculée par le serveur : jamais lue depuis le navigateur).
  pricing_plan_id uuid references public.pricing_plans (id) on delete restrict,
  amount_minor bigint not null,
  currency_code char(3) not null references public.currencies (code) on delete restrict,
  provider_code text not null,
  method public.payment_method,
  -- Référence interne unique, générée par la base ; sert aussi de clé d'idempotence.
  internal_reference text not null default ('PAY-' || upper(encode(extensions.gen_random_bytes(10), 'hex'))),
  -- Référence chez le prestataire : unique par prestataire.
  provider_reference text,
  status public.payment_status not null default 'pending',
  -- Période couverte par ce paiement.
  covers_from timestamptz,
  covers_to timestamptz,
  failure_code text,
  initiated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint payments_internal_reference_key unique (internal_reference),
  constraint payments_provider_reference_key unique (provider_code, provider_reference),
  -- Nécessaire aux clés étrangères composites (transactions et remboursements du même paiement).
  constraint payments_id_restaurant_key unique (id, restaurant_id),
  -- L'abonnement payé appartient au même restaurant que le paiement.
  constraint payments_subscription_fkey
    foreign key (subscription_id, restaurant_id) references public.subscriptions (id, restaurant_id)
    on delete restrict,
  constraint payments_purpose_check check ((purpose = 'subscription') = (subscription_id is not null)),
  constraint payments_amount_check check (amount_minor > 0),
  constraint payments_provider_code_check check (provider_code ~ '^[a-z][a-z0-9_]{1,31}$'),
  constraint payments_internal_reference_check check (internal_reference ~ '^[A-Za-z0-9_-]{8,64}$'),
  constraint payments_provider_reference_check check (
    provider_reference is null
    or (char_length(provider_reference) between 1 and 200 and provider_reference !~ '[\x01-\x1f\x7f]')
  ),
  constraint payments_period_check check (covers_from is null or covers_to is null or covers_to > covers_from),
  constraint payments_failure_code_check check (failure_code is null or failure_code ~ '^[a-z0-9_.-]{1,64}$'),
  -- Un paiement confirmé (ou remboursé ensuite) a une date de confirmation.
  constraint payments_confirmed_check check (
    status not in ('succeeded', 'refunded', 'partially_refunded') or confirmed_at is not null
  )
);

comment on table public.payments is 'Tentative de paiement : montant, devise et période calculés par le serveur, jamais saisis par le client.';
comment on column public.payments.amount_minor is 'Montant dans l''unité minimale de la devise (entier). Immuable après création.';
comment on column public.payments.internal_reference is 'Référence interne unique, générée par la base (clé d''idempotence).';
comment on column public.payments.provider_reference is 'Référence chez le prestataire, unique par prestataire.';
comment on column public.payments.covers_from is 'Début de la période couverte par le paiement.';

-- Une seule tentative en attente par abonnement : empêche les doubles paiements (double clic, nouvel essai).
create unique index payments_one_pending_per_subscription_key
  on public.payments (subscription_id) where status = 'pending' and purpose = 'subscription';
create index payments_restaurant_id_idx on public.payments (restaurant_id);
create index payments_subscription_created_idx on public.payments (subscription_id, created_at) where subscription_id is not null;
create index payments_currency_code_idx on public.payments (currency_code);
create index payments_pricing_plan_id_idx on public.payments (pricing_plan_id) where pricing_plan_id is not null;

create trigger payments_a_forbid_client_writes
  before insert or update or delete on public.payments
  for each row execute function private.forbid_client_writes();
create trigger payments_z_updated_at
  before update on public.payments
  for each row execute function private.set_updated_at();

-- Le montant, la devise et les rattachements d'un paiement ne changent jamais : un écart se corrige par un
-- remboursement ou un nouveau paiement, pas en réécrivant l'historique.
create or replace function private.protect_payment_core()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.amount_minor is distinct from old.amount_minor
     or new.currency_code is distinct from old.currency_code
     or new.restaurant_id is distinct from old.restaurant_id
     or new.subscription_id is distinct from old.subscription_id
     or new.purpose is distinct from old.purpose
     or new.internal_reference is distinct from old.internal_reference then
    raise exception 'Le montant, la devise, le rattachement et la référence interne d''un paiement ne changent jamais.'
      using errcode = '23001';
  end if;
  return new;
end;
$$;

create trigger payments_b_protect_core
  before update on public.payments
  for each row execute function private.protect_payment_core();

revoke all on function private.protect_payment_core() from public;

-- Journal des opérations financières : EN AJOUT SEUL.
create table public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete restrict,
  type public.transaction_type not null,
  status public.transaction_status not null,
  amount_minor bigint not null,
  currency_code char(3) not null references public.currencies (code) on delete restrict,
  provider_code text not null,
  provider_transaction_ref text,
  -- Notification à l'origine de l'opération, s'il y en a une.
  webhook_event_id uuid references public.webhook_events (id) on delete restrict,
  -- Charge utile EXPURGÉE : sans donnée personnelle.
  payload jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),

  constraint payment_transactions_provider_ref_key unique (provider_code, provider_transaction_ref),
  constraint payment_transactions_amount_check check (amount_minor > 0),
  constraint payment_transactions_provider_code_check check (provider_code ~ '^[a-z][a-z0-9_]{1,31}$'),
  constraint payment_transactions_provider_ref_check check (
    provider_transaction_ref is null
    or (char_length(provider_transaction_ref) between 1 and 200 and provider_transaction_ref !~ '[\x01-\x1f\x7f]')
  ),
  constraint payment_transactions_payload_check check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 16384)
);

comment on table public.payment_transactions is 'Journal immuable des opérations financières d''un paiement (ajout seul : ni UPDATE ni DELETE).';
comment on column public.payment_transactions.payload is 'Charge utile expurgée (aucune donnée personnelle).';
comment on column public.payment_transactions.occurred_at is 'Horodatage de l''opération (UTC).';

create index payment_transactions_payment_id_idx on public.payment_transactions (payment_id, occurred_at);
create index payment_transactions_currency_code_idx on public.payment_transactions (currency_code);
create index payment_transactions_webhook_event_id_idx
  on public.payment_transactions (webhook_event_id) where webhook_event_id is not null;

create trigger payment_transactions_a_forbid_client_writes
  before insert or update or delete on public.payment_transactions
  for each row execute function private.forbid_client_writes();
create trigger payment_transactions_b_append_only
  before update or delete on public.payment_transactions
  for each row execute function private.forbid_update_delete();
create trigger payment_transactions_c_no_truncate
  before truncate on public.payment_transactions
  for each statement execute function private.forbid_update_delete();

-- Remboursements d'un paiement confirmé.
create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete restrict,
  amount_minor bigint not null,
  currency_code char(3) not null references public.currencies (code) on delete restrict,
  status public.transaction_status not null default 'pending',
  reason text,
  provider_refund_reference text,
  -- Administrateur à l'origine de la demande (nul si supprimé depuis).
  requested_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint refunds_amount_check check (amount_minor > 0),
  constraint refunds_reason_check check (reason is null or (char_length(reason) between 1 and 500 and reason !~ '[<>\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')),
  constraint refunds_provider_reference_check check (
    provider_refund_reference is null
    or (char_length(provider_refund_reference) between 1 and 200 and provider_refund_reference !~ '[\x01-\x1f\x7f]')
  )
);

comment on table public.refunds is 'Remboursements d''un paiement confirmé ; leur total ne dépasse jamais le montant payé.';

create index refunds_payment_id_idx on public.refunds (payment_id);
create index refunds_currency_code_idx on public.refunds (currency_code);
create index refunds_requested_by_idx on public.refunds (requested_by) where requested_by is not null;

-- Un remboursement porte sur un paiement confirmé, dans sa devise, et le total des remboursements non échoués ne
-- dépasse pas le montant payé. La ligne du paiement est verrouillée (FOR UPDATE) : deux remboursements simultanés ne
-- peuvent pas dépasser le montant ensemble.
create or replace function private.validate_refund()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount bigint;
  v_currency char(3);
  v_status public.payment_status;
  v_already bigint;
begin
  select p.amount_minor, p.currency_code, p.status into v_amount, v_currency, v_status
  from public.payments as p
  where p.id = new.payment_id
  for update;

  if not found then
    raise exception 'Paiement introuvable.' using errcode = '23503';
  end if;
  if new.currency_code <> v_currency then
    raise exception 'Le remboursement doit être dans la devise du paiement.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and v_status not in ('succeeded', 'partially_refunded') then
    raise exception 'Seul un paiement confirmé peut être remboursé.' using errcode = '23514';
  end if;

  select coalesce(pg_catalog.sum(r.amount_minor), 0) into v_already
  from public.refunds as r
  where r.payment_id = new.payment_id
    and r.status <> 'failed'
    and (tg_op = 'INSERT' or r.id <> new.id);

  if new.status <> 'failed' and v_already + new.amount_minor > v_amount then
    raise exception 'Le total des remboursements dépasse le montant du paiement.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger refunds_a_forbid_client_writes
  before insert or update or delete on public.refunds
  for each row execute function private.forbid_client_writes();
create trigger refunds_b_validate
  before insert or update on public.refunds
  for each row execute function private.validate_refund();
create trigger refunds_z_updated_at
  before update on public.refunds
  for each row execute function private.set_updated_at();

revoke all on function private.validate_refund() from public;

alter table public.webhook_events enable row level security;
alter table public.webhook_events force row level security;
alter table public.payments enable row level security;
alter table public.payments force row level security;
alter table public.payment_transactions enable row level security;
alter table public.payment_transactions force row level security;
alter table public.refunds enable row level security;
alter table public.refunds force row level security;
