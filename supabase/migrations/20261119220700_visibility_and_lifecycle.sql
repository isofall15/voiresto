-- Visibilité publique et cycle de vie : déclencheurs et fonctions du serveur.
--
-- But :
--   1. recalculer restaurants.is_publicly_visible (restaurant actif ET abonnement actif) à chaque changement de
--      statut du restaurant OU de l'abonnement ;
--   2. interdire toute modification directe de ce champ : il est DÉRIVÉ, toute valeur écrite est remplacée par la
--      valeur calculée, quel que soit le rôle (un client est de plus refusé par la garde de la table) ;
--   3. créer automatiquement, à la création d'un restaurant, sa ligne d'abonnement en statut « pending » et ses
--      quatre catégories de menu (inactives, sans horaires).
--
-- Définition (cahier, partie 5.5 : « les établissements inactifs, suspendus ou dont l'abonnement est expiré ne
-- doivent pas apparaître ») : visible = statut du restaurant « active » ET statut de l'abonnement « active ». Un
-- restaurant suspendu ou inactif, ou un abonnement expiré, suspendu, annulé, en échec de paiement ou en attente,
-- n'est donc jamais visible.
--
-- L'EXPIRATION DANS LE TEMPS n'est pas calculée ici : une colonne ne change pas toute seule à l'échéance. La tâche
-- planifiée (phase 9) passe l'abonnement échu à « expired » ; ce changement déclenche le recalcul. La recherche
-- publique contrôlera en plus la date d'expiration à chaque requête (docs/architecture.md, ADR-003).
--
-- Ces fonctions s'exécutent avec les droits de leur propriétaire (SECURITY DEFINER, chemin de recherche vide) : le
-- visiteur ou l'utilisateur qui déclenche la création d'un restaurant n'a pas, et n'aura pas, de droit direct sur
-- les abonnements.

-- Calcul unique de la visibilité, utilisé par tous les déclencheurs.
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
      select 1
      from public.subscriptions as s
      where s.restaurant_id = p_restaurant_id and s.status = 'active'
    );
$$;

-- Avant chaque écriture d'un restaurant : la visibilité est recalculée et remplace toute valeur fournie.
-- SECURITY DEFINER : un client n'a aucun droit sur le schéma « private » ni sur les abonnements.
create or replace function private.restaurants_apply_visibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.is_publicly_visible := private.compute_restaurant_visibility(new.id, new.status);
  return new;
end;
$$;

create trigger restaurants_c_visibility
  before insert or update on public.restaurants
  for each row execute function private.restaurants_apply_visibility();

-- Après chaque changement d'un abonnement : le restaurant est recalculé (création, changement de statut ou
-- suppression de l'abonnement).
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
  set is_publicly_visible = (r.status = 'active' and exists (
    select 1 from public.subscriptions as s where s.restaurant_id = r.id and s.status = 'active'
  ))
  where r.id = v_restaurant_id
    and r.is_publicly_visible is distinct from (r.status = 'active' and exists (
      select 1 from public.subscriptions as s where s.restaurant_id = r.id and s.status = 'active'
    ));
  return null;
end;
$$;

create trigger subscriptions_b_sync_visibility
  after insert or update of status or delete on public.subscriptions
  for each row execute function private.sync_restaurant_visibility();

-- À la création d'un restaurant : abonnement « pending » (cahier, partie 6.1 : un abonnement individuel).
create or replace function private.create_pending_subscription()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.subscriptions (restaurant_id, status)
  values (new.id, 'pending')
  on conflict (restaurant_id) do nothing;
  return null;
end;
$$;

-- À la création d'un restaurant : les quatre services de repas, inactifs et sans horaires ; le restaurateur
-- renseigne ensuite les horaires (docs/database.md, section 4.7).
create or replace function private.create_default_menu_categories()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.menu_categories (restaurant_id, kind)
  select new.id, k.kind
  from unnest(enum_range(null::public.meal_service)) as k (kind)
  on conflict (restaurant_id, kind) do nothing;
  return null;
end;
$$;

create trigger restaurants_d_create_subscription
  after insert on public.restaurants
  for each row execute function private.create_pending_subscription();

create trigger restaurants_e_create_menu_categories
  after insert on public.restaurants
  for each row execute function private.create_default_menu_categories();

revoke all on function private.compute_restaurant_visibility(uuid, public.restaurant_status) from public;
revoke all on function private.restaurants_apply_visibility() from public;
revoke all on function private.sync_restaurant_visibility() from public;
revoke all on function private.create_pending_subscription() from public;
revoke all on function private.create_default_menu_categories() from public;
