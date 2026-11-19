-- Rôles et permissions : user_roles, permissions, role_permissions et user_permissions.
--
-- But : stocker les autorisations dans la base (jamais dans le jeton de session ni dans les métadonnées
-- modifiables par l'utilisateur : docs/roles-permissions.md, principe 2) :
--   - user_roles        : les rôles d'un utilisateur ;
--   - permissions       : le catalogue des permissions (code unique de la forme « ressource:opération ») ;
--   - role_permissions  : les permissions détenues d'office par un rôle ;
--   - user_permissions  : les permissions individuelles accordées une à une (administrateurs).
--
-- Intégrité garantie par la base : une permission « réservée » n'est jamais attribuable qu'au superadministrateur,
-- et le dernier superadministrateur ne peut être ni supprimé ni rétrogradé.
-- Sécurité : RLS activée et forcée, sans politique (les politiques viendront au prompt 08).

-- Catalogue des permissions. Le code sert de clé primaire : il est stable, lisible et évite une jointure.
create table public.permissions (
  code text primary key,
  description text not null,
  -- Permission réservée : jamais attribuable à un administrateur, seulement au superadministrateur.
  is_reserved boolean not null default false,
  created_at timestamptz not null default now(),

  constraint permissions_code_check check (code ~ '^[a-z]+:[a-z_]+$'),
  constraint permissions_description_check check (char_length(btrim(description)) between 1 and 300)
);

comment on table public.permissions is 'Catalogue des permissions (code « ressource:opération »).';
comment on column public.permissions.is_reserved is 'Vrai : attribuable uniquement au superadministrateur.';

-- Rôles d'un utilisateur. Un utilisateur peut cumuler plusieurs rôles.
create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null,
  -- Qui a accordé le rôle (nul pour l'amorçage ou si cet administrateur est supprimé depuis).
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now(),

  primary key (user_id, role)
);

comment on table public.user_roles is 'Rôles applicatifs des utilisateurs. Jamais lus depuis les métadonnées Auth.';
create index user_roles_role_idx on public.user_roles (role);
create index user_roles_granted_by_idx on public.user_roles (granted_by);

-- Permissions détenues d'office par un rôle (par exemple : toutes pour le superadministrateur).
create table public.role_permissions (
  role public.app_role not null,
  permission_code text not null references public.permissions (code) on delete restrict,

  primary key (role, permission_code)
);

comment on table public.role_permissions is 'Permissions détenues d''office par un rôle.';
create index role_permissions_permission_code_idx on public.role_permissions (permission_code);

-- Permissions individuelles accordées à un utilisateur (un administrateur n'en a aucune au départ).
create table public.user_permissions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  permission_code text not null references public.permissions (code) on delete restrict,
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now(),

  primary key (user_id, permission_code)
);

comment on table public.user_permissions is 'Permissions individuelles accordées à un utilisateur, une par une.';
create index user_permissions_permission_code_idx on public.user_permissions (permission_code);
create index user_permissions_granted_by_idx on public.user_permissions (granted_by);

-- Une permission réservée n'est détenue d'office que par le superadministrateur.
create or replace function private.protect_reserved_role_permission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role <> 'superadmin'
     and exists (
       select 1 from public.permissions as p
       where p.code = new.permission_code and p.is_reserved
     ) then
    raise exception 'La permission réservée « % » ne peut être détenue que par le rôle superadmin.', new.permission_code
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Une permission réservée n'est jamais accordée individuellement (le superadministrateur la détient d'office).
create or replace function private.protect_reserved_user_permission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.permissions as p
    where p.code = new.permission_code and p.is_reserved
  ) then
    raise exception 'La permission réservée « % » ne peut pas être accordée individuellement.', new.permission_code
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Il doit toujours rester un superadministrateur : supprimer ou rétrograder le dernier est refusé. Le contrôle
-- s'exécute après l'instruction (déclencheur AFTER) : une suppression groupée de tous les superadministrateurs
-- est donc refusée elle aussi.
create or replace function private.protect_last_superadmin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.user_roles as r where r.role = 'superadmin') then
    raise exception 'Il doit toujours rester au moins un superadministrateur.'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

create trigger role_permissions_protect_reserved
  before insert or update on public.role_permissions
  for each row execute function private.protect_reserved_role_permission();

create trigger user_permissions_protect_reserved
  before insert or update on public.user_permissions
  for each row execute function private.protect_reserved_user_permission();

create trigger user_roles_protect_last_superadmin_on_delete
  after delete on public.user_roles
  for each row when (old.role = 'superadmin')
  execute function private.protect_last_superadmin();

create trigger user_roles_protect_last_superadmin_on_update
  after update of role, user_id on public.user_roles
  for each row when (old.role = 'superadmin')
  execute function private.protect_last_superadmin();

revoke all on function private.protect_reserved_role_permission() from public;
revoke all on function private.protect_reserved_user_permission() from public;
revoke all on function private.protect_last_superadmin() from public;

alter table public.permissions enable row level security;
alter table public.permissions force row level security;
alter table public.user_roles enable row level security;
alter table public.user_roles force row level security;
alter table public.role_permissions enable row level security;
alter table public.role_permissions force row level security;
alter table public.user_permissions enable row level security;
alter table public.user_permissions force row level security;
