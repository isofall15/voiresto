-- Abonnements : un abonnement par restaurant.
--
-- But : porter les informations exigées par le cahier (partie 6.2) : restaurant, montant, devise, date de début,
-- date d'expiration, date du dernier paiement, statut du paiement, statut de l'abonnement et référence de
-- transaction. Un abonnement est créé en statut « pending » à la création du restaurant (migration
-- « visibility_and_lifecycle »). Le montant et la devise sont ceux du dernier paiement ; ils restent nuls tant
-- qu'aucun prix n'a été appliqué.
--
-- Sécurité : RLS activée et forcée, sans politique. Aucun client n'écrit dans cette table : création, confirmation de
-- paiement, expiration et renouvellement sont des opérations du serveur (déclencheur ci-dessous ; prompt 08 pour
-- les politiques de lecture). Montants : entiers, dates en timestamptz (UTC).

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  -- Un abonnement par restaurant (cahier, partie 6.1).
  restaurant_id uuid not null references public.restaurants (id) on delete restrict,
  -- Version de prix appliquée au dernier paiement.
  pricing_plan_id uuid references public.pricing_plans (id) on delete restrict,
  amount_minor bigint,
  currency_code char(3) references public.currencies (code) on delete restrict,
  started_at timestamptz,
  expires_at timestamptz,
  last_payment_at timestamptz,
  -- Statut du dernier paiement (copie de lecture ; la vérité est dans « payments »).
  payment_status public.payment_status,
  status public.subscription_status not null default 'pending',
  -- Référence de transaction du prestataire pour le dernier paiement.
  transaction_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint subscriptions_restaurant_id_key unique (restaurant_id),
  -- Nécessaire à la clé étrangère composite des paiements (même restaurant).
  constraint subscriptions_id_restaurant_key unique (id, restaurant_id),
  constraint subscriptions_amount_check check (amount_minor is null or amount_minor > 0),
  constraint subscriptions_amount_currency_check check ((amount_minor is null) = (currency_code is null)),
  constraint subscriptions_period_check check (started_at is null or expires_at is null or expires_at > started_at),
  -- Un abonnement actif a un montant, une devise, un début et une expiration.
  constraint subscriptions_active_check check (
    status <> 'active'
    or (started_at is not null and expires_at is not null and amount_minor is not null)
  ),
  constraint subscriptions_transaction_reference_check check (
    transaction_reference is null
    or (char_length(transaction_reference) between 1 and 120 and transaction_reference !~ '[\x01-\x1f\x7f]')
  )
);

comment on table public.subscriptions is 'Abonnement d''un restaurant (un par restaurant). Écrit uniquement par le serveur.';
comment on column public.subscriptions.amount_minor is 'Montant du dernier paiement, en unité minimale de la devise (entier).';
comment on column public.subscriptions.started_at is 'Date de la première activation.';
comment on column public.subscriptions.expires_at is 'Date d''expiration de la période en cours (UTC).';
comment on column public.subscriptions.last_payment_at is 'Date du dernier paiement confirmé.';
comment on column public.subscriptions.payment_status is 'Statut du dernier paiement (copie de lecture).';
comment on column public.subscriptions.transaction_reference is 'Référence de transaction du prestataire pour le dernier paiement.';

create index subscriptions_pricing_plan_id_idx on public.subscriptions (pricing_plan_id) where pricing_plan_id is not null;
create index subscriptions_currency_code_idx on public.subscriptions (currency_code) where currency_code is not null;
-- Détection des expirations par la tâche planifiée : abonnements actifs, par date d'expiration.
create index subscriptions_active_expires_at_idx on public.subscriptions (expires_at) where status = 'active';

create trigger subscriptions_a_forbid_client_writes
  before insert or update or delete on public.subscriptions
  for each row execute function private.forbid_client_writes();

create trigger subscriptions_z_updated_at
  before update on public.subscriptions
  for each row execute function private.set_updated_at();

alter table public.subscriptions enable row level security;
alter table public.subscriptions force row level security;
