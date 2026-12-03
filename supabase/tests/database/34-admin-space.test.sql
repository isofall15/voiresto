-- Espace administrateur (prompt 20, migration 20261203100000) :
--   - les droits d'administration exigent une session à deux facteurs (hébergé : toujours ; local : dès qu'un second
--     facteur est vérifié), le rôle restaurateur n'est pas concerné ;
--   - tout changement de rôle, de permission ou d'état d'un compte laisse une trace avec l'état avant et après ;
--   - aucune élévation de privilèges, le dernier superadministrateur ne peut pas être retiré, un administrateur ne
--     touche pas à un superadministrateur.
-- Ce test suppose une base de départ SANS compte (état d'après « supabase db reset »).
begin;

select plan(49);

-- ---------------------------------------------------------------------------------------------------------
-- Identités : S superadministrateur, M administrateur avec TOUTES les permissions non réservées, V administrateur
-- avec la seule permission « users:read », R restaurateur, N compte sans rôle, F superadministrateur avec un second
-- facteur vérifié (ajouté plus bas).
-- ---------------------------------------------------------------------------------------------------------
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'super-34@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin-tout-34@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'admin-lecture-34@exemple.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'resto-34@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'cible-34@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai ' || left(email, 6), email from auth.users where email like '%-34@exemple.test';
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'superadmin'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin'),
  ('00000000-0000-0000-0000-0000000000c2', 'admin'),
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'),
  ('00000000-0000-0000-0000-0000000000b1', 'restaurateur');
insert into public.user_permissions (user_id, permission_code)
  select '00000000-0000-0000-0000-0000000000c1', code from public.permissions where not is_reserved;
insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-0000000000c2', 'users:read');

-- Revendications d'une session : environnement hébergé (émetteur https) ou base locale (émetteur http).
create function pg_temp.claims(p_user text, p_aal text default 'aal2', p_hosted boolean default true)
returns text
language sql
as $fn$
  select json_build_object(
    'sub', '00000000-0000-0000-0000-0000000000' || p_user,
    'role', 'authenticated',
    'aal', p_aal,
    'iss', case when p_hosted then 'https://essai.supabase.co/auth/v1' else 'http://127.0.0.1:54421/auth/v1' end
  )::text;
$fn$;

-- Exécute une requête d'une seule valeur avec le rôle « authenticated » et les revendications données.
create function pg_temp.value_as(p_claims text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_out text;
begin
  perform set_config('request.jwt.claims', p_claims, true);
  set local role authenticated;
  begin
    execute p_sql into v_out;
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

-- Exécute une écriture et la CONSERVE : « ok:n » (lignes touchées) ou « err:SQLSTATE ».
create function pg_temp.run_as(p_claims text, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_rows bigint;
  v_out text;
begin
  perform set_config('request.jwt.claims', p_claims, true);
  set local role authenticated;
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_out := 'ok:' || v_rows;
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. Double authentification
-- ---------------------------------------------------------------------------------------------------------
select ok(
  not has_function_privilege('authenticated', 'private.admin_session_ok()', 'execute'),
  'la condition à deux facteurs n''est pas appelable par les clients'
);

select is(pg_temp.value_as(pg_temp.claims('d1', 'aal1'), $$select private.has_role('superadmin')::text$$), 'false',
  'hébergé, un seul facteur : le superadministrateur n''a pas son rôle');
select is(pg_temp.value_as(pg_temp.claims('d1', 'aal1'), $$select private.has_permission('users:read')::text$$), 'false',
  'hébergé, un seul facteur : aucune permission');
select is(pg_temp.value_as(pg_temp.claims('d1', 'aal2'), $$select private.has_role('superadmin')::text$$), 'true',
  'hébergé, deux facteurs : le rôle vaut');
select is(pg_temp.value_as(pg_temp.claims('d1', 'aal2'), $$select private.has_permission('roles:manage')::text$$), 'true',
  'hébergé, deux facteurs : les permissions valent');
select is(pg_temp.value_as(pg_temp.claims('c2', 'aal1'), $$select private.has_permission('users:read')::text$$), 'false',
  'hébergé, un seul facteur : une permission individuelle ne vaut pas');
select is(pg_temp.value_as(pg_temp.claims('c2', 'aal2'), $$select private.has_permission('users:read')::text$$), 'true',
  'hébergé, deux facteurs : la permission individuelle vaut');
select is(pg_temp.value_as(pg_temp.claims('c2', 'aal1'), $$select private.is_admin()::text$$), 'false',
  'hébergé, un seul facteur : pas administrateur');
select is(pg_temp.value_as(pg_temp.claims('c2', 'aal1'), $$select private.has_any_permission(array['users:read', 'audit:read'])::text$$), 'false',
  'hébergé, un seul facteur : aucune des permissions demandées');
select is(pg_temp.value_as(pg_temp.claims('a1', 'aal1'), $$select private.has_role('restaurateur')::text$$), 'true',
  'le restaurateur n''est pas concerné par la double authentification');

-- La règle vaut pour les politiques : sans second facteur, un administrateur ne lit que son propre profil.
select is(pg_temp.value_as(pg_temp.claims('c2', 'aal1'), $$select count(*)::text from public.profiles where email like '%-34@exemple.test'$$), '1',
  'hébergé, un seul facteur : un administrateur ne lit que son profil');
select is(pg_temp.value_as(pg_temp.claims('c2', 'aal2'), $$select count(*)::text from public.profiles where email like '%-34@exemple.test'$$), '5',
  'hébergé, deux facteurs : users:read ouvre la lecture des profils');

-- Base locale : dispensé tant qu'aucun second facteur n'est vérifié.
select is(pg_temp.value_as(pg_temp.claims('d1', 'aal1', false), $$select private.has_role('superadmin')::text$$), 'true',
  'local, sans second facteur : la dispense s''applique');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
  values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000d1', 'essai-non-verifie', 'totp', 'unverified', now(), now(), 'essai');
select is(pg_temp.value_as(pg_temp.claims('d1', 'aal1', false), $$select private.has_role('superadmin')::text$$), 'true',
  'local, second facteur non vérifié : la dispense s''applique encore');
update auth.mfa_factors set status = 'verified' where user_id = '00000000-0000-0000-0000-0000000000d1';
select is(pg_temp.value_as(pg_temp.claims('d1', 'aal1', false), $$select private.has_role('superadmin')::text$$), 'false',
  'local, second facteur vérifié : une session à un facteur n''a plus le rôle');
select is(pg_temp.value_as(pg_temp.claims('d1', 'aal2', false), $$select private.has_role('superadmin')::text$$), 'true',
  'local, second facteur vérifié et session à deux facteurs : le rôle vaut');
delete from auth.mfa_factors where user_id = '00000000-0000-0000-0000-0000000000d1';

-- ---------------------------------------------------------------------------------------------------------
-- 2. Élévation de privilèges
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.run_as(pg_temp.claims('a1'), $$insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000a1', 'superadmin')$$),
  'err:42501', 'un restaurateur ne s''attribue pas le rôle superadmin');
select is(pg_temp.run_as(pg_temp.claims('c1'), $$insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000c1', 'superadmin')$$),
  'err:42501', 'un administrateur ne s''attribue pas le rôle superadmin');
select is(pg_temp.run_as(pg_temp.claims('c1'), $$insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'admin')$$),
  'err:42501', 'un administrateur n''attribue aucun rôle');
select is(pg_temp.run_as(pg_temp.claims('c1'), $$delete from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000d1'$$),
  'ok:0', 'un administrateur ne retire pas le rôle d''un superadministrateur');
select is(pg_temp.run_as(pg_temp.claims('c2'), $$insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-0000000000c2', 'audit:read')$$),
  'err:42501', 'un administrateur ne s''accorde aucune permission');
select is(pg_temp.run_as(pg_temp.claims('c1'), $$update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000d1'$$),
  'err:42501', 'un administrateur ne suspend pas un superadministrateur');
select is(pg_temp.run_as(pg_temp.claims('c1'), $$update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000c1'$$),
  'err:42501', 'un compte ne se suspend pas lui-même');
select is(pg_temp.run_as(pg_temp.claims('d1', 'aal1'), $$insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'admin')$$),
  'err:42501', 'hébergé, un seul facteur : même le superadministrateur n''attribue rien');
select is(pg_temp.run_as(pg_temp.claims('d1'), $$delete from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000d1' and role = 'superadmin'$$),
  'err:23514', 'le dernier superadministrateur ne peut pas être retiré');
select is(pg_temp.run_as(pg_temp.claims('d1'), $$insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-0000000000c2', 'roles:manage')$$),
  'err:23514', 'une permission réservée n''est jamais accordée individuellement');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Traces d'audit
-- ---------------------------------------------------------------------------------------------------------
select is((select count(*)::integer from public.audit_logs where resource_id = '00000000-0000-0000-0000-0000000000b1'), 0,
  'le rôle restaurateur posé par le serveur n''est pas consigné');
select is((select count(*)::integer from public.audit_logs where action = 'role.grant' and resource_id = '00000000-0000-0000-0000-0000000000c1' and actor_id is null and actor_role is null), 1,
  'un rôle d''administration posé par le serveur est consigné, sans auteur');

select is(pg_temp.run_as(pg_temp.claims('d1'), $$insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'admin')$$),
  'ok:1', 'le superadministrateur attribue le rôle admin');
select results_eq(
  $$select actor_id::text, actor_role::text, resource_type, outcome::text, before_state, after_state
    from public.audit_logs where action = 'role.grant' and resource_id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values ('00000000-0000-0000-0000-0000000000d1', 'superadmin', 'user', 'success',
            '{"role": "admin", "roles": ["restaurateur"]}'::jsonb, '{"role": "admin", "roles": ["admin", "restaurateur"]}'::jsonb)$$,
  'attribution consignée avec les rôles avant et après'
);

select is(pg_temp.run_as(pg_temp.claims('d1'), $$insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-0000000000b1', 'audit:read')$$),
  'ok:1', 'le superadministrateur accorde une permission');
select results_eq(
  $$select actor_id::text, before_state, after_state from public.audit_logs
    where action = 'permission.grant' and resource_id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values ('00000000-0000-0000-0000-0000000000d1',
            '{"permission": "audit:read", "permissions": []}'::jsonb, '{"permission": "audit:read", "permissions": ["audit:read"]}'::jsonb)$$,
  'permission consignée avant et après'
);

select is(pg_temp.run_as(pg_temp.claims('d1'), $$delete from public.user_permissions where user_id = '00000000-0000-0000-0000-0000000000b1' and permission_code = 'audit:read'$$),
  'ok:1', 'le superadministrateur retire la permission');
select results_eq(
  $$select before_state, after_state from public.audit_logs
    where action = 'permission.revoke' and resource_id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values ('{"permission": "audit:read", "permissions": ["audit:read"]}'::jsonb, '{"permission": "audit:read", "permissions": []}'::jsonb)$$,
  'retrait de permission consigné avant et après'
);

select is(pg_temp.run_as(pg_temp.claims('d1'), $$delete from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000b1' and role = 'admin'$$),
  'ok:1', 'le superadministrateur retire le rôle admin');
select results_eq(
  $$select actor_id::text, before_state, after_state from public.audit_logs
    where action = 'role.revoke' and resource_id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values ('00000000-0000-0000-0000-0000000000d1',
            '{"role": "admin", "roles": ["admin", "restaurateur"]}'::jsonb, '{"role": "admin", "roles": ["restaurateur"]}'::jsonb)$$,
  'retrait de rôle consigné avant et après'
);

select is(pg_temp.run_as(pg_temp.claims('c1'), $$update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000b1'$$),
  'ok:1', 'un administrateur avec users:suspend suspend un compte');
select results_eq(
  $$select actor_id::text, actor_role::text, resource_type, before_state, after_state from public.audit_logs
    where action = 'user.suspend' and resource_id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values ('00000000-0000-0000-0000-0000000000c1', 'admin', 'user', '{"is_active": true}'::jsonb, '{"is_active": false}'::jsonb)$$,
  'suspension consignée avant et après'
);
select is(pg_temp.run_as(pg_temp.claims('c1'), $$update public.profiles set is_active = true where id = '00000000-0000-0000-0000-0000000000b1'$$),
  'ok:1', 'puis il le réactive');
select is((select count(*)::integer from public.audit_logs where action = 'user.reactivate' and resource_id = '00000000-0000-0000-0000-0000000000b1'), 1,
  'réactivation consignée');
select is(pg_temp.run_as(pg_temp.claims('a1'), $$update public.profiles set full_name = 'Nouveau nom' where id = '00000000-0000-0000-0000-0000000000a1'$$),
  'ok:1', 'le titulaire change son nom');
select is((select count(*)::integer from public.audit_logs where resource_id = '00000000-0000-0000-0000-0000000000a1'), 0,
  'un changement de profil ordinaire ne remplit pas le journal');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Lecture et protection du journal
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.value_as(pg_temp.claims('c2'), $$select count(*)::text from public.audit_logs$$), '0',
  'sans audit:read, le journal paraît vide');
select cmp_ok(pg_temp.value_as(pg_temp.claims('c1'), $$select count(*)::text from public.audit_logs$$)::integer, '>', 0,
  'avec audit:read, le journal est lisible');
select is(pg_temp.value_as(pg_temp.claims('c1', 'aal1'), $$select count(*)::text from public.audit_logs$$), '0',
  'hébergé, un seul facteur : le journal paraît vide');
select is(pg_temp.run_as(pg_temp.claims('d1'), $$delete from public.audit_logs$$), 'err:42501',
  'personne n''efface le journal');
select is(pg_temp.run_as(pg_temp.claims('d1'), $$insert into public.audit_logs (action, resource_type) values ('role.grant', 'user')$$), 'err:42501',
  'personne n''écrit une fausse trace');

select has_index('public', 'profiles', 'profiles_created_at_idx', 'index de la liste des comptes');
select has_index('public', 'audit_logs', 'audit_logs_action_occurred_idx', 'index du journal filtré par action');

select * from finish();
rollback;
