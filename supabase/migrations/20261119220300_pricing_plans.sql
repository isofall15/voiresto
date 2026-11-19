-- Tarifs : versions de prix par devise et par période.
--
-- But : le prix d'un abonnement est une DONNÉE versionnée, pas une constante du code (docs/pricing-currency-policy.md).
-- Une ligne = une version d'un prix : un produit (plan_code), une devise, un montant entier dans l'unité minimale,
-- une période de facturation en mois, une période de validité et un état actif. Aucun taux de change : chaque devise
-- a sa propre grille, décidée par un humain. Sans prix actif pour une devise, aucun paiement n'est possible.
--
-- Montants : entiers (bigint), jamais de nombre à virgule flottante. Pour le franc CFA (XOF, XAF), l'unité minimale
-- est le franc : 3 000 FCFA sont stockés 3000.
-- Intégrité : deux versions ACTIVES du même produit, de la même devise et de la même période ne se chevauchent
-- jamais (contrainte d'exclusion) ; une version n'est ni modifiée ni supprimée : on clôt l'ancienne (effective_to)
-- et on en crée une nouvelle. Seuls effective_to et is_active évoluent.
-- Sécurité : RLS activée et forcée, sans politique (lecture publique des prix actifs et écriture par le
-- superadministrateur : prompt 08).

create table public.pricing_plans (
  id uuid primary key default gen_random_uuid(),
  -- Produit facturé : l'abonnement de base d'un restaurant aujourd'hui, d'autres produits demain.
  plan_code text not null default 'restaurant_base',
  currency_code char(3) not null references public.currencies (code) on delete restrict,
  -- Montant dans l'unité minimale de la devise (entier).
  amount_minor bigint not null,
  -- Période couverte par un paiement, en mois (le cahier prévoit un abonnement mensuel).
  period_months smallint not null default 1,
  effective_from timestamptz not null,
  -- Fin de validité (exclue) ; nulle tant que le prix est en vigueur sans limite.
  effective_to timestamptz,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint pricing_plans_plan_code_check check (plan_code ~ '^[a-z][a-z0-9_]{1,49}$'),
  constraint pricing_plans_amount_check check (amount_minor > 0),
  constraint pricing_plans_period_check check (period_months between 1 and 12),
  constraint pricing_plans_validity_check check (effective_to is null or effective_to > effective_from),
  constraint pricing_plans_version_key unique (plan_code, currency_code, period_months, effective_from),
  -- Pas de chevauchement entre deux versions actives du même prix.
  constraint pricing_plans_no_overlap exclude using gist (
    plan_code with =,
    currency_code with =,
    period_months with =,
    tstzrange(effective_from, effective_to) with &&
  ) where (is_active)
);

comment on table public.pricing_plans is 'Versions de prix par produit, devise et période. Une version n''est jamais modifiée ni supprimée.';
comment on column public.pricing_plans.amount_minor is 'Montant entier dans l''unité minimale de la devise (3000 pour 3 000 FCFA).';
comment on column public.pricing_plans.period_months is 'Durée couverte par un paiement, en mois.';
comment on column public.pricing_plans.effective_from is 'Début de validité de cette version.';
comment on column public.pricing_plans.effective_to is 'Fin de validité (exclue) ; nulle si la version est en vigueur sans limite.';
comment on column public.pricing_plans.is_active is 'Seule une version active est utilisable pour un paiement.';

create index pricing_plans_currency_code_idx on public.pricing_plans (currency_code);
-- Recherche du prix en vigueur : produit, devise, période, parmi les versions actives.
create index pricing_plans_active_lookup_idx
  on public.pricing_plans (plan_code, currency_code, period_months, effective_from)
  where is_active;

create trigger pricing_plans_set_updated_at
  before update on public.pricing_plans
  for each row execute function private.set_updated_at();

-- Une version de prix est immuable, sauf sa clôture (effective_to) et son activation (is_active) ; elle n'est
-- jamais supprimée (l'historique complet est conservé).
create or replace function private.protect_pricing_plan_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Une version de prix n''est jamais supprimée : la clore (effective_to) et en créer une nouvelle.'
      using errcode = '23001';
  end if;

  if new.plan_code is distinct from old.plan_code
     or new.currency_code is distinct from old.currency_code
     or new.amount_minor is distinct from old.amount_minor
     or new.period_months is distinct from old.period_months
     or new.effective_from is distinct from old.effective_from then
    raise exception 'Une version de prix n''est jamais modifiée : la clore (effective_to) et en créer une nouvelle.'
      using errcode = '23001';
  end if;
  return new;
end;
$$;

create trigger pricing_plans_protect_version
  before update or delete on public.pricing_plans
  for each row execute function private.protect_pricing_plan_version();

revoke all on function private.protect_pricing_plan_version() from public;

alter table public.pricing_plans enable row level security;
alter table public.pricing_plans force row level security;
