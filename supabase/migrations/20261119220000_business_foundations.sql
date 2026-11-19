-- Fondations du schéma métier : extension, types énumérés et fonctions génériques de protection.
--
-- But : préparer ce dont toutes les tables métier ont besoin avant d'être créées :
--   - l'extension btree_gist, qui permet les contraintes d'exclusion (périodes qui ne se chevauchent pas) ;
--   - les types énumérés (jamais de chaîne libre pour un statut) ;
--   - des déclencheurs génériques qui protègent les colonnes et les tables réservées au SERVEUR et rendent
--     certaines tables immuables (journal d'audit, journal des transactions).
--
-- Rôles : « client » désigne ici les rôles PostgreSQL de l'API, « anon » (visiteur) et « authenticated »
-- (utilisateur connecté), tels que vus par current_user. Le serveur utilise « service_role » (clé secrète) et
-- les migrations s'exécutent en « postgres » : ni l'un ni l'autre n'est un client. Ces déclencheurs complètent
-- la RLS et les privilèges de colonnes (prompt 08) : une défense en profondeur, jamais l'unique protection.

create extension if not exists btree_gist with schema extensions;

-- Cycle de vie d'un restaurant (docs/database.md, section 3). La visibilité publique exige « active » ET un
-- abonnement actif ; « inactive » est récupérable par le restaurateur, « suspended » par un administrateur seulement.
create type public.restaurant_status as enum (
  'draft', 'pending_payment', 'active', 'inactive', 'suspended', 'archived'
);

-- Services de repas d'un restaurant (menu_categories.kind).
create type public.meal_service as enum ('breakfast', 'lunch', 'snack', 'dinner');

-- Statuts demandés par le cahier (partie 6.2) : en attente, actif, expiré, suspendu, annulé, échec de paiement.
create type public.subscription_status as enum (
  'pending', 'active', 'expired', 'suspended', 'canceled', 'payment_failed'
);

-- Paiements : une tentative, son objet, ses transactions et la file de traitement des notifications du prestataire.
create type public.payment_status as enum (
  'pending', 'succeeded', 'failed', 'canceled', 'refunded', 'partially_refunded'
);
create type public.payment_purpose as enum ('subscription', 'sponsorship');
create type public.transaction_type as enum ('charge', 'refund');
create type public.transaction_status as enum ('pending', 'succeeded', 'failed');
create type public.webhook_processing_status as enum ('received', 'processing', 'processed', 'failed', 'ignored');

-- Publicité, restaurants sponsorisés, notifications et audit.
create type public.advertisement_status as enum ('draft', 'active', 'paused', 'ended');
create type public.sponsorship_status as enum ('pending', 'active', 'ended', 'canceled');
create type public.notification_type as enum (
  'subscription_expiring', 'subscription_expired', 'payment_succeeded', 'payment_failed',
  'restaurant_suspended', 'restaurant_reactivated'
);
create type public.notification_channel as enum ('in_app', 'email');
create type public.audit_outcome as enum ('success', 'denied', 'error');

comment on type public.restaurant_status is 'Cycle de vie d''un restaurant (draft, pending_payment, active, inactive, suspended, archived).';
comment on type public.subscription_status is 'Statut d''un abonnement (cahier, partie 6.2).';
comment on type public.payment_status is 'Statut d''une tentative de paiement.';

-- Déclencheur : toute écriture d'un client sur la table est refusée. Les arguments du déclencheur listent les
-- opérations interdites (par exemple 'INSERT', 'DELETE') ; sans argument, toutes les opérations le sont.
create or replace function private.forbid_client_writes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and (tg_nargs = 0 or tg_op = any (tg_argv)) then
    raise exception 'Écriture réservée au serveur : % refusé sur la table %.', tg_op, tg_table_name
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- Déclencheur (UPDATE) : un client ne peut pas modifier les colonnes listées en argument (statut, propriétaire,
-- montant, etc.). Les comparaisons passent par la représentation JSON de la ligne : aucun SQL dynamique.
create or replace function private.guard_server_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_column text;
  v_new jsonb;
  v_old jsonb;
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  v_new := pg_catalog.to_jsonb(new);
  v_old := pg_catalog.to_jsonb(old);
  foreach v_column in array tg_argv loop
    if v_new -> v_column is distinct from v_old -> v_column then
      raise exception 'La colonne « % » de la table % est réservée au serveur.', v_column, tg_table_name
        using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

-- Déclencheur : table en ajout seulement. UPDATE, DELETE et TRUNCATE sont refusés à TOUS les rôles, serveur
-- compris : une correction passe par une nouvelle ligne, jamais par la modification de l'historique.
create or replace function private.forbid_update_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Table en ajout seulement : % refusé sur la table %.', tg_op, tg_table_name
    using errcode = '23001';
end;
$$;

revoke all on function private.forbid_client_writes() from public;
revoke all on function private.guard_server_columns() from public;
revoke all on function private.forbid_update_delete() from public;
