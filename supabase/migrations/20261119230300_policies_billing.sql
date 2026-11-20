-- Politiques RLS et privilèges de colonnes : abonnements, paiements, transactions, remboursements, événements de
-- prestataire et sponsorisations (prompt 08, docs/roles-permissions.md section 5.4).
--
-- Un restaurateur LIT les abonnements, paiements, transactions et remboursements de SES restaurants ; il n'écrit
-- RIEN : ni montant, ni statut d'abonnement, ni statut de paiement. Les paiements, transactions, remboursements,
-- événements de prestataire et sponsorisations s'écrivent exclusivement par le serveur (clé de service, après
-- vérification de la signature du webhook ou de la permission). Aucun GRANT d'écriture, donc aucune politique
-- d'écriture : l'accès est refusé par défaut. Les déclencheurs de la phase 7 (écritures client interdites)
-- restent en place comme seconde barrière.
--
-- Exception unique : un administrateur détenant « subscriptions:manage » peut prolonger, suspendre, annuler ou
-- rétablir manuellement un abonnement (statut et date d'expiration uniquement).

-- =========================================================================================================
-- subscriptions
-- =========================================================================================================

grant select on public.subscriptions to authenticated;
grant update (status, expires_at) on public.subscriptions to authenticated;

-- Remplace « subscriptions_a_forbid_client_writes » (phase 7) : tout est toujours refusé à un client, sauf la
-- modification du statut et de l'échéance par un administrateur autorisé. Les montants, la devise, les dates de
-- paiement et les références restent réservés au serveur ; « pending » et « payment_failed » aussi (ils
-- décrivent l'état d'un paiement, pas une décision de gestion).
create or replace function private.subscriptions_guard_client_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_manual text[] := array['status', 'expires_at', 'updated_at'];
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op <> 'UPDATE' then
    raise exception 'Écriture réservée au serveur : % refusé sur la table %.', tg_op, tg_table_name
      using errcode = '42501';
  end if;

  if not private.has_permission('subscriptions:manage') then
    raise exception 'La gestion manuelle d''un abonnement exige la permission « subscriptions:manage ».'
      using errcode = '42501';
  end if;

  if (pg_catalog.to_jsonb(new) - v_manual) is distinct from (pg_catalog.to_jsonb(old) - v_manual) then
    raise exception 'Seuls le statut et l''échéance d''un abonnement se gèrent à la main.'
      using errcode = '42501';
  end if;

  if new.status is distinct from old.status and new.status not in ('active', 'suspended', 'canceled', 'expired') then
    raise exception 'Le statut « % » est réservé au serveur.', new.status using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.subscriptions_guard_client_write() from public;

drop trigger subscriptions_a_forbid_client_writes on public.subscriptions;
create trigger subscriptions_a_guard_client_write
  before insert or update or delete on public.subscriptions
  for each row execute function private.subscriptions_guard_client_write();

create policy subscriptions_select_own_or_admin on public.subscriptions
  for select to authenticated
  using (
    private.is_restaurant_owner(restaurant_id)
    or (select private.has_any_permission(array['subscriptions:read_all', 'subscriptions:manage']))
  );

create policy subscriptions_update_manager on public.subscriptions
  for update to authenticated
  using ((select private.has_permission('subscriptions:manage')))
  with check ((select private.has_permission('subscriptions:manage')));

-- =========================================================================================================
-- payments, payment_transactions, refunds : lecture seule
-- =========================================================================================================

grant select on public.payments to authenticated;
-- La charge utile brute d'une opération (payload) n'est pas lisible par l'API : elle relève de la permission
-- réservée « webhooks:read » et du serveur. Les colonnes se listent donc une à une (un « select * » échoue).
grant select (
  id, payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref,
  webhook_event_id, occurred_at, created_at
) on public.payment_transactions to authenticated;
grant select on public.refunds to authenticated;

create policy payments_select_own_or_admin on public.payments
  for select to authenticated
  using (
    private.is_restaurant_owner(restaurant_id)
    or (select private.has_permission('payments:read_all'))
  );

create policy payment_transactions_select_own_or_admin on public.payment_transactions
  for select to authenticated
  using (
    private.is_payment_owner(payment_id)
    or (select private.has_permission('payments:read_all'))
  );

create policy refunds_select_own_or_admin on public.refunds
  for select to authenticated
  using (
    private.is_payment_owner(payment_id)
    or (select private.has_permission('payments:read_all'))
  );

-- =========================================================================================================
-- webhook_events : charges brutes des prestataires, permission réservée « webhooks:read » (superadministrateur)
-- =========================================================================================================

grant select on public.webhook_events to authenticated;

create policy webhook_events_select_webhooks_read on public.webhook_events
  for select to authenticated
  using ((select private.has_permission('webhooks:read')));

-- =========================================================================================================
-- sponsored_restaurants : lecture par le propriétaire ; création par le serveur après un paiement confirmé
-- =========================================================================================================

grant select on public.sponsored_restaurants to authenticated;

create policy sponsored_restaurants_select_own_or_admin on public.sponsored_restaurants
  for select to authenticated
  using (
    private.is_restaurant_owner(restaurant_id)
    or (select private.has_permission('ads:manage'))
  );
