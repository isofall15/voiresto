-- Gestion par l'administration (prompt 21) : restaurants, modération, menus, abonnements, remboursements, statistiques, exports.
--
-- Principe : TOUTE action d'administration passe par une fonction de la base qui, dans la MÊME transaction, vérifie la
-- permission (compte actif et second facteur compris), exige le motif, contrôle la transition et écrit le journal avec
-- l'état avant et après. Les écritures directes d'un statut de restaurant ou d'abonnement par l'API sont désormais refusées :
-- aucun chemin n'évite le motif ni le journal.
--
-- Chaque fonction existe en deux couches : « private.admin_* » (SECURITY DEFINER, le schéma private n'est pas exposé) et
-- « public.admin_* » (SECURITY INVOKER) qui ne fait que l'appeler, seule porte de l'API.

-- =========================================================================================================
-- 1. Permission d'export
-- =========================================================================================================

insert into public.permissions (code, description, is_reserved) values
  ('exports:create', 'Exporter des listes au format CSV', false);
insert into public.role_permissions (role, permission_code) values ('superadmin', 'exports:create');

-- =========================================================================================================
-- 2. Colonnes de modération (aucun privilège client en écriture : seules les fonctions ci-dessous les remplissent)
-- =========================================================================================================

alter table public.restaurants
  add column deactivated_by_admin_at timestamptz,
  add column reviewed_at timestamptz,
  add column description_reviewed_at timestamptz,
  add column description_hidden_at timestamptz,
  add constraint restaurants_admin_hold_check check (deactivated_by_admin_at is null or status = 'inactive');

alter table public.restaurant_photos
  add column reviewed_at timestamptz,
  add column hidden_at timestamptz;

alter table public.menu_categories add column blocked_at timestamptz;
alter table public.restaurant_menus add column blocked_at timestamptz;

comment on column public.restaurants.deactivated_by_admin_at is
  'Désactivation décidée par l''administration : ni un paiement ni un renouvellement ne réactive le restaurant.';
comment on column public.restaurants.reviewed_at is 'Fiche vérifiée par la modération.';
comment on column public.restaurants.description_reviewed_at is 'Description vérifiée ; remise à nul à chaque modification.';
comment on column public.restaurants.description_hidden_at is 'Description rejetée : masquée au public ; remise à nul à chaque modification.';
comment on column public.restaurant_photos.reviewed_at is 'Photo vérifiée par la modération.';
comment on column public.restaurant_photos.hidden_at is 'Photo rejetée : masquée au public.';
comment on column public.menu_categories.blocked_at is 'Catégorie désactivée par l''administration (le restaurateur ne peut pas la rétablir).';
comment on column public.restaurant_menus.blocked_at is 'Menu désactivé par l''administration (le restaurateur ne peut pas le rétablir).';

-- Files de modération et listes de l'administration.
create index restaurants_created_at_idx on public.restaurants (created_at desc, id);
create index restaurants_review_pending_idx on public.restaurants (created_at, id)
  where reviewed_at is null and status in ('pending_payment', 'active');
create index restaurant_photos_review_pending_idx on public.restaurant_photos (created_at, id) where reviewed_at is null;
create index subscriptions_expires_at_idx on public.subscriptions (expires_at, id);
create index payments_initiated_at_idx on public.payments (initiated_at desc, id);
create index payments_confirmed_at_idx on public.payments (confirmed_at) where confirmed_at is not null;

-- Une nouvelle description repasse en vérification ; la désactivation administrative disparaît avec le statut « inactive ».
create or replace function private.restaurants_apply_moderation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.description is distinct from old.description then
    new.description_reviewed_at := null;
    new.description_hidden_at := null;
  end if;
  if new.status <> 'inactive' then
    new.deactivated_by_admin_at := null;
  end if;
  return new;
end;
$$;

create trigger restaurants_b_moderation
  before update on public.restaurants
  for each row execute function private.restaurants_apply_moderation();

revoke all on function private.restaurants_apply_moderation() from public;

-- =========================================================================================================
-- 3. Visibilité : un compte restaurateur suspendu masque ses restaurants
-- =========================================================================================================

-- Visible = restaurant actif ET abonnement actif ET compte du propriétaire actif. À l'insertion, la ligne n'existe pas
-- encore : le résultat est faux, ce qui est correct (aucun abonnement actif à cet instant).
create or replace function private.compute_restaurant_visibility(
  p_restaurant_id uuid,
  p_status public.restaurant_status
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_status = 'active'
    and exists (
      select 1 from public.subscriptions as s
      where s.restaurant_id = p_restaurant_id and s.status = 'active'
    )
    and exists (
      select 1 from public.restaurants as r
      join public.profiles as p on p.id = r.owner_id and p.is_active
      where r.id = p_restaurant_id
    );
$$;

create or replace function private.sync_restaurant_visibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant_id uuid := case when tg_op = 'DELETE' then old.restaurant_id else new.restaurant_id end;
begin
  update public.restaurants as r
  set is_publicly_visible = private.compute_restaurant_visibility(r.id, r.status)
  where r.id = v_restaurant_id
    and r.is_publicly_visible is distinct from private.compute_restaurant_visibility(r.id, r.status);
  return null;
end;
$$;

create or replace function private.sync_owner_visibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.restaurants as r
  set is_publicly_visible = private.compute_restaurant_visibility(r.id, r.status)
  where r.owner_id = new.id
    and r.is_publicly_visible is distinct from private.compute_restaurant_visibility(r.id, r.status);
  return null;
end;
$$;

revoke all on function private.sync_owner_visibility() from public;

create trigger profiles_y_sync_visibility
  after update of is_active on public.profiles
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.sync_owner_visibility();

-- Rattrapage : les restaurants des comptes déjà suspendus disparaissent dès cette migration.
update public.restaurants as r
set is_publicly_visible = false
from public.profiles as p
where p.id = r.owner_id and not p.is_active and r.is_publicly_visible;

-- =========================================================================================================
-- 4. Surface publique : les contenus rejetés ou désactivés disparaissent
-- =========================================================================================================

create or replace view private.visible_restaurants as
select
  r.id, r.slug, r.name,
  case when r.description_hidden_at is null then r.description end as description,
  r.country_id, r.region_id, r.department_id, r.arrondissement_id, r.commune_id, r.locality_id,
  r.neighborhood, r.manual_locality,
  r.phone_country_code, r.phone_number,
  r.latitude, r.longitude, r.timezone
from public.restaurants as r
where r.is_publicly_visible
  and r.status = 'active'
  and exists (
    select 1
    from public.subscriptions as s
    where s.restaurant_id = r.id
      and s.status = 'active'
      and s.expires_at > now()
  );

create or replace view private.visible_restaurant_photos as
select p.id, p.restaurant_id, p.storage_path, p.alt_text, p.position, p.is_primary, p.width, p.height, p.thumbnail_path
from public.restaurant_photos as p
join private.visible_restaurants as r on r.id = p.restaurant_id
where p.hidden_at is null;

create or replace view private.visible_menu_categories as
select c.id, c.restaurant_id, c.kind, c.start_time, c.end_time
from public.menu_categories as c
join private.visible_restaurants as r on r.id = c.restaurant_id
where c.is_active and c.blocked_at is null;

create or replace view private.visible_restaurant_menus as
select m.id, m.restaurant_id, m.category_id, m.name, m.description, m.photo_path, m.position, m.thumbnail_path
from public.restaurant_menus as m
join private.visible_menu_categories as c on c.id = m.category_id
where m.is_active and m.blocked_at is null;

create or replace view private.searchable_primary_photos as
select p.restaurant_id, coalesce(p.thumbnail_path, p.storage_path) as thumbnail_path
from public.restaurant_photos as p
join private.searchable_restaurants as r on r.id = p.restaurant_id
where p.is_primary and p.hidden_at is null;

-- Le fichier d'une photo rejetée ou d'un menu désactivé n'est plus lisible par le public (une adresse signée déjà émise
-- reste valable jusqu'à son échéance).
create or replace function private.is_masked_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.restaurant_photos as p
    where p.restaurant_id = private.storage_restaurant_id(p_name)
      and p.hidden_at is not null
      and (p.storage_path = p_name or p.thumbnail_path = p_name)
  ) or exists (
    select 1
    from public.restaurant_menus as m
    join public.menu_categories as c on c.id = m.category_id
    where m.restaurant_id = private.storage_restaurant_id(p_name)
      and (m.blocked_at is not null or c.blocked_at is not null)
      and (m.photo_path = p_name or m.thumbnail_path = p_name)
  );
$$;

revoke all on function private.is_masked_file(text) from public;
grant execute on function private.is_masked_file(text) to anon, authenticated;

-- Seule la condition change : « alter policy » conserve le nom, la table, l'opération et les rôles.
alter policy storage_photos_select_public on storage.objects
  using (
    bucket_id in ('restaurant-photos', 'menu-photos')
    and private.is_restaurant_eligible(private.storage_restaurant_id(name))
    and not private.is_masked_file(name)
  );

alter policy storage_photos_select_authenticated on storage.objects
  using (
    bucket_id in ('restaurant-photos', 'menu-photos')
    and (
      (private.is_restaurant_eligible(private.storage_restaurant_id(name)) and not private.is_masked_file(name))
      or private.is_restaurant_owner(private.storage_restaurant_id(name))
      or (bucket_id = 'restaurant-photos'
          and (select private.has_any_permission(array['restaurants:read_all', 'restaurants:moderate'])))
      or (bucket_id = 'menu-photos'
          and (select private.has_any_permission(array['menus:read_all', 'menus:moderate'])))
    )
  );

-- =========================================================================================================
-- 5. Fin des écritures directes de statut : tout passe par les fonctions (motif et journal obligatoires)
-- =========================================================================================================

-- Seul l'archivage (hors du périmètre de la phase 21) reste une écriture directe sous « restaurants:delete ».
create or replace function private.restaurants_guard_client_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_derived text[] := array[
    'status', 'updated_at', 'is_publicly_visible', 'published_at', 'archived_at',
    'manual_locality_flagged_at', 'manual_locality_reviewed_at', 'location'
  ];
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status <> 'archived' or not private.has_permission('restaurants:delete') then
      raise exception 'Le statut d''un restaurant se change par les actions d''administration (avec motif).'
        using errcode = '42501';
    end if;
  end if;

  if (pg_catalog.to_jsonb(new) - v_derived) is distinct from (pg_catalog.to_jsonb(old) - v_derived) then
    if not (private.can_edit_restaurant(old.id) or private.has_permission('restaurants:moderate')) then
      raise exception 'La modification de cette fiche n''est pas autorisée.' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.subscriptions_guard_client_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Écriture réservée au serveur : la gestion manuelle d''un abonnement passe par les actions d''administration.'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- =========================================================================================================
-- 6. Un restaurant désactivé par l'administration n'est réactivé ni par un renouvellement ni par un paiement
-- =========================================================================================================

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
  where r.id = new.restaurant_id and r.status = 'inactive' and r.deactivated_by_admin_at is null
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

-- Identique à la version de la phase 19 (migration 20261125100000), à UNE différence près : un restaurant désactivé par
-- l'administration ne se paie pas.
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

  select r.id, r.status, r.country_id, r.deactivated_by_admin_at into v_restaurant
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
  -- abonnement (renouvellement) ; jamais un abonnement suspendu (levée par l'administration), jamais un restaurant
  -- désactivé par l'administration.
  if v_restaurant.status not in ('pending_payment', 'active')
     and not (v_restaurant.status = 'inactive' and v_subscription.status = 'expired'
              and v_restaurant.deactivated_by_admin_at is null) then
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
-- 7. Outils communs aux actions d'administration
-- =========================================================================================================

create or replace function private.require_permission(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_permission) then
    raise exception 'Permission « % » requise.', p_permission using errcode = '42501';
  end if;
end;
$$;

-- Motif obligatoire : 5 à 500 caractères, texte simple (retours à la ligne admis).
create or replace function private.require_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''), E' \t\r\n');
begin
  if pg_catalog.char_length(v_reason) < 5 or pg_catalog.char_length(v_reason) > 500
     or v_reason ~ '[<>\x01-\x08\x0b\x0c\x0e-\x1f\x7f]' then
    raise exception 'Motif obligatoire (5 à 500 caractères, texte simple).' using errcode = '22023';
  end if;
  return v_reason;
end;
$$;

create or replace function private.audit_admin_action(
  p_action text,
  p_resource_type text,
  p_resource_id uuid,
  p_before jsonb,
  p_after jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (actor_id, actor_role, action, resource_type, resource_id, outcome, before_state, after_state)
  values ((select auth.uid()), private.audit_actor_role(), p_action, p_resource_type, p_resource_id, 'success', p_before, p_after);
$$;

revoke all on function private.require_permission(text) from public;
revoke all on function private.require_reason(text) from public;
revoke all on function private.audit_admin_action(text, text, uuid, jsonb, jsonb) from public;

-- =========================================================================================================
-- 8. Restaurants : suspendre, désactiver, réactiver
-- =========================================================================================================

-- Résultat : { ok, status, visible } ou { ok: false, code } avec code parmi not_found, invalid_status,
-- subscription_expired. Ordre des verrous : abonnement puis restaurant (celui des paiements et de l'expiration).
create or replace function private.admin_set_restaurant_status(
  p_restaurant_id uuid,
  p_action text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_subscription_status public.subscription_status;
  v_restaurant record;
  v_target public.restaurant_status;
  v_hold timestamptz;
  v_visible boolean;
begin
  if p_action is null or p_action not in ('suspend', 'deactivate', 'activate') then
    raise exception 'Action inconnue.' using errcode = '22023';
  end if;
  perform private.require_permission(case p_action
    when 'suspend' then 'restaurants:suspend'
    when 'deactivate' then 'restaurants:deactivate'
    else 'restaurants:activate'
  end);
  v_reason := private.require_reason(p_reason);

  select s.status into v_subscription_status
  from public.subscriptions as s
  where s.restaurant_id = p_restaurant_id
  for update;

  select r.id, r.status, r.published_at, r.deactivated_by_admin_at, r.is_publicly_visible into v_restaurant
  from public.restaurants as r
  where r.id = p_restaurant_id
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if p_action = 'suspend' then
    if v_restaurant.status not in ('pending_payment', 'active', 'inactive') then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_status');
    end if;
    v_target := 'suspended';
  elsif p_action = 'deactivate' then
    if v_restaurant.status not in ('pending_payment', 'active', 'suspended')
       and not (v_restaurant.status = 'inactive' and v_restaurant.deactivated_by_admin_at is null) then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_status');
    end if;
    v_target := 'inactive';
    v_hold := pg_catalog.clock_timestamp();
  else
    -- Réactiver lève une suspension ou une désactivation administrative. Un restaurant seulement expiré se paie.
    if v_restaurant.status = 'inactive' and v_restaurant.deactivated_by_admin_at is null
       and v_subscription_status = 'expired' then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'subscription_expired');
    end if;
    if v_restaurant.status not in ('suspended', 'inactive') then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_status');
    end if;
    v_target := case
      when v_restaurant.published_at is null then 'pending_payment'::public.restaurant_status
      when v_subscription_status = 'expired' then 'inactive'::public.restaurant_status
      else 'active'::public.restaurant_status
    end;
  end if;

  update public.restaurants
  set status = v_target, deactivated_by_admin_at = v_hold
  where id = v_restaurant.id
  returning is_publicly_visible into v_visible;

  perform private.audit_admin_action(
    case p_action when 'suspend' then 'restaurant.suspend' when 'deactivate' then 'restaurant.deactivate'
      else 'restaurant.reactivate' end,
    'restaurant',
    v_restaurant.id,
    pg_catalog.jsonb_build_object('status', v_restaurant.status, 'visible', v_restaurant.is_publicly_visible,
                                  'admin_hold', v_restaurant.deactivated_by_admin_at is not null),
    pg_catalog.jsonb_build_object('status', v_target, 'visible', v_visible, 'admin_hold', v_hold is not null,
                                  'reason', v_reason)
  );

  return pg_catalog.jsonb_build_object('ok', true, 'status', v_target, 'visible', v_visible);
end;
$$;

-- =========================================================================================================
-- 9. Modération : approuver ou rejeter ; rattacher une localité saisie à la main
-- =========================================================================================================

-- p_kind : restaurant, description, photo, manual_locality ; p_decision : approve, reject (motif obligatoire au rejet).
-- Le rejet d'un restaurant le suspend ; d'une description ou d'une photo la masque ; d'une localité saisie l'efface.
create or replace function private.admin_review_item(
  p_kind text,
  p_id uuid,
  p_decision text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_reject boolean;
  v_restaurant record;
  v_photo record;
  v_suspension jsonb;
begin
  if p_kind is null or p_kind not in ('restaurant', 'description', 'photo', 'manual_locality')
     or p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'Demande de modération inconnue.' using errcode = '22023';
  end if;
  perform private.require_permission('restaurants:moderate');
  v_reject := p_decision = 'reject';
  if v_reject then
    v_reason := private.require_reason(p_reason);
  end if;

  if p_kind = 'photo' then
    select p.id, p.restaurant_id, p.reviewed_at, p.hidden_at into v_photo
    from public.restaurant_photos as p
    where p.id = p_id
    for update;
    if not found then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    update public.restaurant_photos
    set reviewed_at = v_now, hidden_at = case when v_reject then v_now end
    where id = v_photo.id;
    perform private.audit_admin_action(
      case when v_reject then 'photo.reject' else 'photo.approve' end, 'restaurant_photo', v_photo.id,
      pg_catalog.jsonb_build_object('hidden', v_photo.hidden_at is not null, 'restaurant_id', v_photo.restaurant_id),
      pg_catalog.jsonb_build_object('hidden', v_reject, 'reason', v_reason)
    );
    return pg_catalog.jsonb_build_object('ok', true, 'restaurant_id', v_photo.restaurant_id);
  end if;

  select r.id, r.status, r.description, r.description_hidden_at, r.manual_locality, r.reviewed_at into v_restaurant
  from public.restaurants as r
  where r.id = p_id and r.status not in ('draft', 'archived');
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if p_kind = 'restaurant' then
    -- La suspension (sa permission, ses verrous, son journal) vient d'abord.
    if v_reject and v_restaurant.status <> 'suspended' then
      v_suspension := private.admin_set_restaurant_status(v_restaurant.id, 'suspend', v_reason);
      if not (v_suspension ->> 'ok')::boolean then
        return v_suspension;
      end if;
    end if;
    update public.restaurants set reviewed_at = v_now where id = v_restaurant.id;
    perform private.audit_admin_action(
      case when v_reject then 'restaurant.reject' else 'restaurant.approve' end, 'restaurant', v_restaurant.id,
      pg_catalog.jsonb_build_object('reviewed', v_restaurant.reviewed_at is not null),
      pg_catalog.jsonb_build_object('reviewed', true, 'reason', v_reason)
    );
  elsif p_kind = 'description' then
    if v_restaurant.description is null then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    update public.restaurants
    set description_reviewed_at = v_now, description_hidden_at = case when v_reject then v_now end
    where id = v_restaurant.id;
    perform private.audit_admin_action(
      case when v_reject then 'description.reject' else 'description.approve' end, 'restaurant', v_restaurant.id,
      pg_catalog.jsonb_build_object('hidden', v_restaurant.description_hidden_at is not null),
      pg_catalog.jsonb_build_object('hidden', v_reject, 'reason', v_reason)
    );
  else
    if v_restaurant.manual_locality is null then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    if v_reject then
      update public.restaurants set manual_locality = null where id = v_restaurant.id;
    else
      update public.restaurants set manual_locality_reviewed_at = v_now where id = v_restaurant.id;
    end if;
    perform private.audit_admin_action(
      case when v_reject then 'locality.reject' else 'locality.approve' end, 'restaurant', v_restaurant.id,
      pg_catalog.jsonb_build_object('manual_locality', v_restaurant.manual_locality),
      pg_catalog.jsonb_build_object('manual_locality', case when v_reject then null else v_restaurant.manual_locality end,
                                    'reason', v_reason)
    );
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'restaurant_id', v_restaurant.id);
end;
$$;

-- Rattache le restaurant à une unité officielle : la chaîne de ses ancêtres remplit les niveaux. Rattaché à une ville ou
-- un village, le texte saisi disparaît ; plus haut dans la hiérarchie, il est conservé en complément.
create or replace function private.admin_attach_locality(
  p_restaurant_id uuid,
  p_unit_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_restaurant record;
  v_unit record;
  v_region uuid;
  v_department uuid;
  v_arrondissement uuid;
  v_commune uuid;
  v_locality uuid;
begin
  perform private.require_permission('restaurants:moderate');
  v_reason := private.require_reason(p_reason);

  select r.id, r.country_id, r.manual_locality, r.region_id, r.department_id, r.arrondissement_id, r.commune_id,
         r.locality_id
  into v_restaurant
  from public.restaurants as r
  where r.id = p_restaurant_id and r.status not in ('draft', 'archived') and r.manual_locality is not null
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select a.id, l.hierarchy_level into v_unit
  from public.administrative_regions as a
  join public.country_admin_levels as l on l.id = a.level_id
  where a.id = p_unit_id and a.country_id = v_restaurant.country_id and l.hierarchy_level is not null;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_unit');
  end if;

  with recursive chain as (
    select a.id, a.parent_id, a.level_id from public.administrative_regions as a where a.id = v_unit.id
    union all
    select p.id, p.parent_id, p.level_id
    from public.administrative_regions as p
    join chain on p.id = chain.parent_id
  ),
  levels as (
    select chain.id, l.hierarchy_level
    from chain
    join public.country_admin_levels as l on l.id = chain.level_id
  )
  select
    (select id from levels where hierarchy_level = 'region'),
    (select id from levels where hierarchy_level = 'department'),
    (select id from levels where hierarchy_level = 'arrondissement'),
    (select id from levels where hierarchy_level = 'commune'),
    (select id from levels where hierarchy_level = 'locality')
  into v_region, v_department, v_arrondissement, v_commune, v_locality;

  begin
    update public.restaurants
    set region_id = v_region, department_id = v_department, arrondissement_id = v_arrondissement,
        commune_id = v_commune, locality_id = v_locality,
        manual_locality = case when v_locality is null then manual_locality end,
        manual_locality_reviewed_at = case when v_locality is null then pg_catalog.clock_timestamp() end
    where id = v_restaurant.id;
  exception when check_violation then
    -- Un niveau obligatoire du pays manquerait.
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'incomplete_chain');
  end;

  perform private.audit_admin_action(
    'locality.attach', 'restaurant', v_restaurant.id,
    pg_catalog.jsonb_build_object('manual_locality', v_restaurant.manual_locality, 'units', pg_catalog.jsonb_build_array(
      v_restaurant.region_id, v_restaurant.department_id, v_restaurant.arrondissement_id, v_restaurant.commune_id,
      v_restaurant.locality_id)),
    pg_catalog.jsonb_build_object('unit_id', v_unit.id, 'units', pg_catalog.jsonb_build_array(
      v_region, v_department, v_arrondissement, v_commune, v_locality), 'reason', v_reason)
  );

  return pg_catalog.jsonb_build_object('ok', true, 'restaurant_id', v_restaurant.id);
end;
$$;

-- =========================================================================================================
-- 10. Menus : désactiver ou rétablir un menu ou une catégorie
-- =========================================================================================================

create or replace function private.admin_set_content_block(
  p_kind text,
  p_id uuid,
  p_blocked boolean,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_item record;
  v_blocked_at timestamptz;
begin
  if p_kind is null or p_kind not in ('menu', 'category') or p_blocked is null then
    raise exception 'Demande inconnue.' using errcode = '22023';
  end if;
  perform private.require_permission('menus:moderate');
  v_reason := private.require_reason(p_reason);
  v_blocked_at := case when p_blocked then pg_catalog.clock_timestamp() end;

  if p_kind = 'menu' then
    select m.id, m.restaurant_id, m.blocked_at into v_item
    from public.restaurant_menus as m where m.id = p_id for update;
  else
    select c.id, c.restaurant_id, c.blocked_at into v_item
    from public.menu_categories as c where c.id = p_id for update;
  end if;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if (v_item.blocked_at is not null) = p_blocked then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_status');
  end if;

  if p_kind = 'menu' then
    update public.restaurant_menus set blocked_at = v_blocked_at where id = v_item.id;
  else
    update public.menu_categories set blocked_at = v_blocked_at where id = v_item.id;
  end if;

  perform private.audit_admin_action(
    case p_kind when 'menu' then 'menu.' else 'menu_category.' end || case when p_blocked then 'block' else 'unblock' end,
    case p_kind when 'menu' then 'restaurant_menu' else 'menu_category' end,
    v_item.id,
    pg_catalog.jsonb_build_object('blocked', not p_blocked, 'restaurant_id', v_item.restaurant_id),
    pg_catalog.jsonb_build_object('blocked', p_blocked, 'reason', v_reason)
  );

  return pg_catalog.jsonb_build_object('ok', true, 'restaurant_id', v_item.restaurant_id);
end;
$$;

-- =========================================================================================================
-- 11. Abonnements : prolonger, suspendre, rétablir, annuler
-- =========================================================================================================

-- Résultat : { ok, status, expires_at, restaurant_id } ou { ok: false, code } avec code parmi not_found, invalid_status.
create or replace function private.admin_manage_subscription(
  p_subscription_id uuid,
  p_action text,
  p_reason text,
  p_days integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_subscription record;
  v_restaurant record;
  v_status public.subscription_status;
  v_expires timestamptz;
begin
  if p_action is null or p_action not in ('extend', 'suspend', 'reinstate', 'cancel') then
    raise exception 'Action inconnue.' using errcode = '22023';
  end if;
  perform private.require_permission('subscriptions:manage');
  v_reason := private.require_reason(p_reason);
  if p_action = 'extend' and (p_days is null or p_days not between 1 and 365) then
    raise exception 'La prolongation va de 1 à 365 jours.' using errcode = '22023';
  end if;

  select s.id, s.restaurant_id, s.status, s.expires_at, s.started_at, s.amount_minor into v_subscription
  from public.subscriptions as s
  where s.id = p_subscription_id
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select r.id, r.status, r.deactivated_by_admin_at into v_restaurant
  from public.restaurants as r
  where r.id = v_subscription.restaurant_id
  for update;

  v_expires := v_subscription.expires_at;
  if p_action = 'extend' then
    if v_subscription.status in ('active', 'expired', 'suspended')
       and v_subscription.expires_at is not null and v_subscription.amount_minor is not null then
      v_status := case v_subscription.status when 'expired' then 'active'::public.subscription_status
        else v_subscription.status end;
      v_expires := greatest(v_subscription.expires_at, v_now) + pg_catalog.make_interval(days => p_days);
    end if;
  elsif p_action = 'suspend' then
    if v_subscription.status = 'active' then
      v_status := 'suspended';
    end if;
  elsif p_action = 'reinstate' then
    if v_subscription.status = 'suspended' and v_subscription.expires_at is not null then
      v_status := case when v_subscription.expires_at > v_now then 'active'::public.subscription_status
        else 'expired'::public.subscription_status end;
    end if;
  elsif v_subscription.status in ('active', 'suspended') then
    v_status := 'canceled';
  end if;

  if v_status is null then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_status');
  end if;

  update public.subscriptions set status = v_status, expires_at = v_expires where id = v_subscription.id;

  -- Comme l'expiration automatique : un rétablissement après l'échéance désactive le restaurant ; un abonnement redevenu
  -- actif le réactive, sauf désactivation décidée par l'administration.
  if v_status = 'expired' then
    update public.restaurants set status = 'inactive' where id = v_restaurant.id and status = 'active';
  elsif v_status = 'active' then
    update public.restaurants set status = 'active'
    where id = v_restaurant.id and status = 'inactive' and deactivated_by_admin_at is null and published_at is not null;
  end if;

  perform private.audit_admin_action(
    'subscription.admin_' || p_action, 'subscription', v_subscription.id,
    pg_catalog.jsonb_build_object('status', v_subscription.status, 'expires_at', v_subscription.expires_at),
    pg_catalog.jsonb_build_object('status', v_status, 'expires_at', v_expires, 'days', case when p_action = 'extend' then p_days end,
                                  'restaurant_id', v_subscription.restaurant_id, 'reason', v_reason)
  );

  return pg_catalog.jsonb_build_object('ok', true, 'status', v_status, 'expires_at', v_expires,
                                       'restaurant_id', v_subscription.restaurant_id);
end;
$$;

-- =========================================================================================================
-- 12. Remboursements (permission réservée « payments:refund ») : demande avant l'appel du prestataire, puis référence
-- =========================================================================================================

-- La demande est enregistrée AVANT d'appeler le prestataire : tant qu'elle est en attente, aucune seconde demande n'est
-- possible (jamais deux remboursements pour un double clic ou une réponse perdue). La confirmation vient du webhook.
create or replace function private.admin_begin_refund(
  p_payment_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_payment record;
  v_remaining bigint;
  v_refund_id uuid;
begin
  perform private.require_permission('payments:refund');
  v_reason := private.require_reason(p_reason);

  select p.id, p.status, p.amount_minor, p.currency_code, p.provider_code, p.provider_reference, p.internal_reference
  into v_payment
  from public.payments as p
  where p.id = p_payment_id
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_payment.status not in ('succeeded', 'partially_refunded') or v_payment.provider_reference is null then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_refundable');
  end if;
  if exists (select 1 from public.refunds as r where r.payment_id = v_payment.id and r.status = 'pending') then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'refund_in_progress');
  end if;

  select v_payment.amount_minor - coalesce(pg_catalog.sum(r.amount_minor), 0) into v_remaining
  from public.refunds as r
  where r.payment_id = v_payment.id and r.status <> 'failed';
  if v_remaining <= 0 then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_refundable');
  end if;

  insert into public.refunds (payment_id, amount_minor, currency_code, status, reason, requested_by)
  values (v_payment.id, v_remaining, v_payment.currency_code, 'pending', v_reason, (select auth.uid()))
  returning id into v_refund_id;

  perform private.audit_admin_action(
    'refund.request', 'payment', v_payment.id,
    pg_catalog.jsonb_build_object('status', v_payment.status),
    pg_catalog.jsonb_build_object('refund_id', v_refund_id, 'amount_minor', v_remaining,
                                  'currency_code', v_payment.currency_code, 'reason', v_reason)
  );

  return pg_catalog.jsonb_build_object(
    'ok', true, 'refund_id', v_refund_id, 'amount_minor', v_remaining, 'currency_code', v_payment.currency_code,
    'provider_code', v_payment.provider_code, 'provider_reference', v_payment.provider_reference,
    'internal_reference', v_payment.internal_reference
  );
end;
$$;

create or replace function private.admin_record_refund_reference(
  p_refund_id uuid,
  p_provider_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment_id uuid;
begin
  perform private.require_permission('payments:refund');

  update public.refunds
  set provider_refund_reference = p_provider_reference
  where id = p_refund_id and status = 'pending' and provider_refund_reference is null
    and requested_by = (select auth.uid())
  returning payment_id into v_payment_id;
  if v_payment_id is null then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  perform private.audit_admin_action(
    'refund.send', 'payment', v_payment_id, null,
    pg_catalog.jsonb_build_object('refund_id', p_refund_id)
  );
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

-- =========================================================================================================
-- 13. Compte suspendu : les pages publiques de ses restaurants à régénérer
-- =========================================================================================================

create or replace function private.admin_owner_restaurant_slugs(p_user_id uuid)
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('users:suspend');
  return query select r.slug from public.restaurants as r where r.owner_id = p_user_id and r.published_at is not null;
end;
$$;

-- =========================================================================================================
-- 14. Statistiques globales (calculées en base, jamais ligne à ligne dans l'application)
-- =========================================================================================================

-- Revenus : paiements confirmés par mois (UTC) et devise, moins les remboursements réussis du même mois.
create or replace function private.admin_statistics(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start timestamptz := p_from::timestamp at time zone 'UTC';
  v_end timestamptz := (p_to + 1)::timestamp at time zone 'UTC';
  v_result jsonb;
begin
  perform private.require_permission('stats:read');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1100 then
    raise exception 'Période invalide.' using errcode = '22023';
  end if;

  select pg_catalog.jsonb_build_object(
    'users', (
      select pg_catalog.jsonb_build_object(
        'total', pg_catalog.count(*),
        'suspended', pg_catalog.count(*) filter (where not p.is_active))
      from public.profiles as p
    ),
    'restaurants', (
      select pg_catalog.jsonb_build_object(
        'total', coalesce(pg_catalog.sum(x.n), 0),
        'by_status', coalesce(pg_catalog.jsonb_object_agg(x.status, x.n), '{}'::jsonb))
      from (select r.status::text as status, pg_catalog.count(*) as n from public.restaurants as r group by r.status) as x
    ),
    'visible_restaurants', (select pg_catalog.count(*) from public.restaurants as r where r.is_publicly_visible),
    'by_country', (
      select coalesce(pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('iso2', c.iso2, 'names', c.names, 'total', x.total, 'by_status', x.by_status)
        order by x.total desc, c.iso2), '[]'::jsonb)
      from (
        select y.country_id, pg_catalog.sum(y.n) as total, pg_catalog.jsonb_object_agg(y.status, y.n) as by_status
        from (
          select r.country_id, r.status::text as status, pg_catalog.count(*) as n
          from public.restaurants as r
          group by r.country_id, r.status
        ) as y
        group by y.country_id
      ) as x
      join public.countries as c on c.id = x.country_id
    ),
    'subscriptions', (
      select coalesce(pg_catalog.jsonb_object_agg(x.status, x.n), '{}'::jsonb)
      from (select s.status::text as status, pg_catalog.count(*) as n from public.subscriptions as s group by s.status) as x
    ),
    'revenue', (
      select coalesce(pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'month', t.month, 'currency_code', t.currency_code, 'decimals', cu.decimals,
          'payments', t.payments, 'gross_minor', t.gross_minor, 'refunded_minor', t.refunded_minor)
        order by t.month desc, t.currency_code), '[]'::jsonb)
      from (
        select m.month, m.currency_code, pg_catalog.sum(m.payments) as payments,
               pg_catalog.sum(m.gross_minor) as gross_minor, pg_catalog.sum(m.refunded_minor) as refunded_minor
        from (
          select pg_catalog.to_char(p.confirmed_at at time zone 'UTC', 'YYYY-MM') as month, p.currency_code,
                 1 as payments, p.amount_minor as gross_minor, 0::bigint as refunded_minor
          from public.payments as p
          where p.status in ('succeeded', 'partially_refunded', 'refunded')
            and p.confirmed_at >= v_start and p.confirmed_at < v_end
          union all
          select pg_catalog.to_char(rf.updated_at at time zone 'UTC', 'YYYY-MM'), rf.currency_code,
                 0, 0::bigint, rf.amount_minor
          from public.refunds as rf
          where rf.status = 'succeeded' and rf.updated_at >= v_start and rf.updated_at < v_end
        ) as m
        group by m.month, m.currency_code
      ) as t
      join public.currencies as cu on cu.code = t.currency_code
    )
  ) into v_result;

  return v_result;
end;
$$;

-- =========================================================================================================
-- 15. Journal des exports CSV (avant la remise du fichier)
-- =========================================================================================================

create or replace function private.admin_log_export(p_list text, p_rows integer, p_filters jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_list is null or p_list not in ('restaurants', 'subscriptions', 'payments')
     or p_rows is null or p_rows < 0 or p_rows > 5000 then
    raise exception 'Export inconnu.' using errcode = '22023';
  end if;
  perform private.require_permission('exports:create');
  perform private.require_permission(case p_list
    when 'restaurants' then 'restaurants:read_all'
    when 'subscriptions' then 'subscriptions:read_all'
    else 'payments:read_all'
  end);

  perform private.audit_admin_action(
    'list.export', p_list, null, null,
    pg_catalog.jsonb_build_object('rows', p_rows, 'filters', coalesce(p_filters, '{}'::jsonb))
  );
end;
$$;

-- =========================================================================================================
-- 16. Portes de l'API (SECURITY INVOKER) et droits d'exécution
-- =========================================================================================================

create or replace function public.admin_set_restaurant_status(p_restaurant_id uuid, p_action text, p_reason text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_set_restaurant_status(p_restaurant_id, p_action, p_reason); $$;

create or replace function public.admin_review_item(p_kind text, p_id uuid, p_decision text, p_reason text default null)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_review_item(p_kind, p_id, p_decision, p_reason); $$;

create or replace function public.admin_attach_locality(p_restaurant_id uuid, p_unit_id uuid, p_reason text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_attach_locality(p_restaurant_id, p_unit_id, p_reason); $$;

create or replace function public.admin_set_content_block(p_kind text, p_id uuid, p_blocked boolean, p_reason text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_set_content_block(p_kind, p_id, p_blocked, p_reason); $$;

create or replace function public.admin_manage_subscription(
  p_subscription_id uuid, p_action text, p_reason text, p_days integer default null
)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_manage_subscription(p_subscription_id, p_action, p_reason, p_days); $$;

create or replace function public.admin_begin_refund(p_payment_id uuid, p_reason text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_begin_refund(p_payment_id, p_reason); $$;

create or replace function public.admin_record_refund_reference(p_refund_id uuid, p_provider_reference text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_record_refund_reference(p_refund_id, p_provider_reference); $$;

create or replace function public.admin_owner_restaurant_slugs(p_user_id uuid)
returns setof text language sql security invoker set search_path = ''
as $$ select private.admin_owner_restaurant_slugs(p_user_id); $$;

create or replace function public.admin_statistics(p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.admin_statistics(p_from, p_to); $$;

create or replace function public.admin_log_export(p_list text, p_rows integer, p_filters jsonb)
returns void language sql security invoker set search_path = ''
as $$ select private.admin_log_export(p_list, p_rows, p_filters); $$;

revoke all on function
  public.admin_set_restaurant_status(uuid, text, text),
  public.admin_review_item(text, uuid, text, text),
  public.admin_attach_locality(uuid, uuid, text),
  public.admin_set_content_block(text, uuid, boolean, text),
  public.admin_manage_subscription(uuid, text, text, integer),
  public.admin_begin_refund(uuid, text),
  public.admin_record_refund_reference(uuid, text),
  public.admin_owner_restaurant_slugs(uuid),
  public.admin_statistics(date, date),
  public.admin_log_export(text, integer, jsonb),
  private.admin_set_restaurant_status(uuid, text, text),
  private.admin_review_item(text, uuid, text, text),
  private.admin_attach_locality(uuid, uuid, text),
  private.admin_set_content_block(text, uuid, boolean, text),
  private.admin_manage_subscription(uuid, text, text, integer),
  private.admin_begin_refund(uuid, text),
  private.admin_record_refund_reference(uuid, text),
  private.admin_owner_restaurant_slugs(uuid),
  private.admin_statistics(date, date),
  private.admin_log_export(text, integer, jsonb)
from public, anon;

grant execute on function
  public.admin_set_restaurant_status(uuid, text, text),
  public.admin_review_item(text, uuid, text, text),
  public.admin_attach_locality(uuid, uuid, text),
  public.admin_set_content_block(text, uuid, boolean, text),
  public.admin_manage_subscription(uuid, text, text, integer),
  public.admin_begin_refund(uuid, text),
  public.admin_record_refund_reference(uuid, text),
  public.admin_owner_restaurant_slugs(uuid),
  public.admin_statistics(date, date),
  public.admin_log_export(text, integer, jsonb),
  private.admin_set_restaurant_status(uuid, text, text),
  private.admin_review_item(text, uuid, text, text),
  private.admin_attach_locality(uuid, uuid, text),
  private.admin_set_content_block(text, uuid, boolean, text),
  private.admin_manage_subscription(uuid, text, text, integer),
  private.admin_begin_refund(uuid, text),
  private.admin_record_refund_reference(uuid, text),
  private.admin_owner_restaurant_slugs(uuid),
  private.admin_statistics(date, date),
  private.admin_log_export(text, integer, jsonb)
to authenticated;
