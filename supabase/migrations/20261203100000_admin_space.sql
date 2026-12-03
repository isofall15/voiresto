-- Espace administrateur (prompt 20) : double authentification dans la base et trace des changements de droits.
--
-- 1. Une identité d'administration (rôle « admin » ou « superadmin », et les permissions qui en découlent) n'a d'effet
--    qu'avec une session à DEUX FACTEURS (niveau « aal2 » du jeton). Deux cas l'exigent :
--      - tout environnement hébergé (l'émetteur du jeton est en https) ;
--      - tout compte qui a déjà un second facteur vérifié, où qu'il soit.
--    Seul un compte sans second facteur sur une base locale (émetteur « http://127.0.0.1... ») en est dispensé : c'est le
--    pendant, en base, de l'indicateur ADMIN_MFA_DISABLED réservé au développement et aux tests. Les revendications du
--    jeton sont signées par le service d'authentification : le navigateur ne peut pas les modifier.
--    Le rôle « restaurateur » n'est pas concerné.
-- 2. Tout changement de rôle d'administration ou de permission, et toute suspension ou réactivation, est écrit dans
--    audit_logs avec l'état avant et après, DANS LA MÊME TRANSACTION : aucun chemin (interface, script, SQL) ne
--    l'évite.

create or replace function private.admin_session_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
    or (
      coalesce((select auth.jwt()) ->> 'iss', '') not like 'https://%'
      and not exists (
        select 1 from auth.mfa_factors as f
        where f.user_id = (select auth.uid()) and f.status = 'verified'
      )
    );
$$;

comment on function private.admin_session_ok() is
  'Vrai si la session peut exercer des droits d''administration : deux facteurs (aal2), ou base locale sans second facteur.';

revoke all on function private.admin_session_ok() from public;

create or replace function private.has_role(p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles as r
    join public.profiles as p on p.id = r.user_id and p.is_active
    where r.user_id = (select auth.uid())
      and r.role = p_role
      and (r.role not in ('admin', 'superadmin') or private.admin_session_ok())
  );
$$;

comment on function private.has_role(public.app_role) is
  'Vrai si l''appelant détient ce rôle, que son compte est actif et, pour un rôle d''administration, que sa session a deux facteurs.';

create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles as r
    join public.profiles as p on p.id = r.user_id and p.is_active
    where r.user_id = (select auth.uid())
      and (r.role not in ('admin', 'superadmin') or private.admin_session_ok())
      and (
        exists (
          select 1 from public.role_permissions as rp
          where rp.role = r.role and rp.permission_code = p_permission
        )
        or (
          r.role = 'admin'
          and exists (
            select 1 from public.user_permissions as up
            where up.user_id = r.user_id and up.permission_code = p_permission
          )
        )
      )
  );
$$;

comment on function private.has_permission(text) is
  'Vrai si l''appelant détient la permission (par un rôle, ou individuellement s''il est administrateur), que son compte est actif et, pour l''administration, que sa session a deux facteurs.';

-- « Aucun compte ne s'attribue un rôle supérieur » n'ajoute aucun code ici : seule la permission réservée
-- « roles:manage » (superadministrateur, rang le plus haut) permet d'écrire dans user_roles, et les permissions
-- réservées ne sont jamais accordées individuellement (contraintes existantes, prouvées par les tests 34).

-- Rôle le plus élevé de l'auteur (nul pour le serveur : script d'amorçage, tâches). L'ordre de l'énumération
-- app_role va du rôle le plus faible au plus élevé.
create or replace function private.audit_actor_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select r.role
  from public.user_roles as r
  where r.user_id = (select auth.uid())
  order by r.role desc
  limit 1;
$$;

revoke all on function private.audit_actor_role() from public;

-- Rôles : tout rôle d'administration, et tout changement fait par un compte connecté. Le rôle « restaurateur » posé par
-- l'inscription (aucun compte connecté) n'est pas consigné ici.
create or replace function private.audit_user_role_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_role public.app_role;
  v_roles text[];
  v_before text[];
begin
  if tg_op = 'DELETE' then
    v_user := old.user_id;
    v_role := old.role;
  else
    v_user := new.user_id;
    v_role := new.role;
  end if;

  if (select auth.uid()) is null and v_role not in ('admin', 'superadmin') then
    return null;
  end if;

  select coalesce(pg_catalog.array_agg(r.role::text order by r.role::text), '{}'::text[]) into v_roles
  from public.user_roles as r
  where r.user_id = v_user;

  -- Avant et après sont triés de la même façon : deux listes comparables d'un coup d'œil.
  if tg_op = 'DELETE' then
    select coalesce(pg_catalog.array_agg(x.item order by x.item), '{}'::text[]) into v_before
    from pg_catalog.unnest(pg_catalog.array_append(v_roles, v_role::text)) as x (item);
  else
    v_before := pg_catalog.array_remove(v_roles, v_role::text);
  end if;

  insert into public.audit_logs (actor_id, actor_role, action, resource_type, resource_id, before_state, after_state)
  values (
    (select auth.uid()),
    private.audit_actor_role(),
    case when tg_op = 'DELETE' then 'role.revoke' else 'role.grant' end,
    'user',
    v_user,
    pg_catalog.jsonb_build_object('role', v_role, 'roles', pg_catalog.to_jsonb(v_before)),
    pg_catalog.jsonb_build_object('role', v_role, 'roles', pg_catalog.to_jsonb(v_roles))
  );
  return null;
end;
$$;

revoke all on function private.audit_user_role_change() from public;

create trigger user_roles_z_audit
  after insert or delete on public.user_roles
  for each row execute function private.audit_user_role_change();

create or replace function private.audit_user_permission_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_code text;
  v_codes text[];
  v_before text[];
begin
  if tg_op = 'DELETE' then
    v_user := old.user_id;
    v_code := old.permission_code;
  else
    v_user := new.user_id;
    v_code := new.permission_code;
  end if;

  select coalesce(pg_catalog.array_agg(p.permission_code order by p.permission_code), '{}'::text[]) into v_codes
  from public.user_permissions as p
  where p.user_id = v_user;

  if tg_op = 'DELETE' then
    select coalesce(pg_catalog.array_agg(x.item order by x.item), '{}'::text[]) into v_before
    from pg_catalog.unnest(pg_catalog.array_append(v_codes, v_code)) as x (item);
  else
    v_before := pg_catalog.array_remove(v_codes, v_code);
  end if;

  insert into public.audit_logs (actor_id, actor_role, action, resource_type, resource_id, before_state, after_state)
  values (
    (select auth.uid()),
    private.audit_actor_role(),
    case when tg_op = 'DELETE' then 'permission.revoke' else 'permission.grant' end,
    'user',
    v_user,
    pg_catalog.jsonb_build_object('permission', v_code, 'permissions', pg_catalog.to_jsonb(v_before)),
    pg_catalog.jsonb_build_object('permission', v_code, 'permissions', pg_catalog.to_jsonb(v_codes))
  );
  return null;
end;
$$;

revoke all on function private.audit_user_permission_change() from public;

create trigger user_permissions_z_audit
  after insert or delete on public.user_permissions
  for each row execute function private.audit_user_permission_change();

-- Suspension et réactivation d'un compte.
create or replace function private.audit_profile_state_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (actor_id, actor_role, action, resource_type, resource_id, before_state, after_state)
  values (
    (select auth.uid()),
    private.audit_actor_role(),
    case when new.is_active then 'user.reactivate' else 'user.suspend' end,
    'user',
    new.id,
    pg_catalog.jsonb_build_object('is_active', old.is_active),
    pg_catalog.jsonb_build_object('is_active', new.is_active)
  );
  return null;
end;
$$;

revoke all on function private.audit_profile_state_change() from public;

create trigger profiles_z_audit_state
  after update of is_active on public.profiles
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.audit_profile_state_change();

-- Listes de l'administration : comptes du plus récent au plus ancien, journal filtré par action.
create index profiles_created_at_idx on public.profiles (created_at desc, id);
create index audit_logs_action_occurred_idx on public.audit_logs (action, occurred_at);
