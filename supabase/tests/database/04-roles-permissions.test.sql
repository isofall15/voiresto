-- Rôles et permissions : intégrité (rôle valide, doublons, permissions réservées, dernier superadministrateur)
-- et catalogue initial.
begin;

select plan(25);

-- Comptes d'essai. Aucun superadministrateur n'existe dans une base neuve : le premier est créé ici.
-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'root@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'admin@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b3', 'resto@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b4', 'root2@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'Root Un', 'root@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'Admin', 'admin@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b3', 'Resto', 'resto@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b4', 'Root Deux', 'root2@exemple.test');

-- Catalogue initial.
select is((select count(*)::int from public.permissions), 26, 'le catalogue compte 26 permissions');
select is(
  (select count(*)::int from public.permissions where is_reserved), 7, 'sept permissions sont réservées'
);
select is(
  (select string_agg(code, ',' order by code) from public.permissions where is_reserved),
  'payments:refund,permissions:grant,pricing:manage,roles:manage,settings:manage_sensitive,users:delete,webhooks:read',
  'les permissions réservées sont celles de docs/roles-permissions.md'
);
select is(
  (select count(*)::int from public.permissions p
   where not exists (select 1 from public.role_permissions rp where rp.role = 'superadmin' and rp.permission_code = p.code)),
  0,
  'le superadministrateur détient d''office toutes les permissions du catalogue'
);
select is(
  (select count(*)::int from public.role_permissions where role <> 'superadmin'),
  0,
  'aucun autre rôle ne détient de permission d''office'
);

-- Codes de permission au format « ressource:opération ».
select throws_ok(
  $$ insert into public.permissions (code, description) values ('SansFormat', 'x') $$,
  '23514', null, 'un code de permission sans « ressource:opération » est refusé'
);
select throws_ok(
  $$ insert into public.permissions (code, description) values ('users:read', 'doublon') $$,
  '23505', null, 'un code de permission est unique'
);
select lives_ok(
  $$ insert into public.permissions (code, description) values ('essai:lire', 'Permission d''essai') $$,
  'un code valide est accepté'
);

-- Rôles : valeur de l'énumération, doublon, clé étrangère.
select lives_ok(
  $$ insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'superadmin') $$,
  'le premier superadministrateur est créé'
);
select lives_ok(
  $$ insert into public.user_roles (user_id, role, granted_by) values
       ('00000000-0000-0000-0000-0000000000b2', 'admin', '00000000-0000-0000-0000-0000000000b1'),
       ('00000000-0000-0000-0000-0000000000b3', 'restaurateur', null) $$,
  'des rôles admin et restaurateur sont créés'
);
select throws_ok(
  $$ insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b3', 'owner') $$,
  '22P02', null, 'un rôle hors énumération est refusé'
);
select throws_ok(
  $$ insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b3', 'restaurateur') $$,
  '23505', null, 'un même rôle ne peut pas être attribué deux fois au même utilisateur'
);
select throws_ok(
  $$ insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000ff', 'admin') $$,
  '23503', null, 'un rôle ne peut pas être attribué à un utilisateur sans profil'
);

-- Permissions individuelles : une par une ; les réservées sont refusées.
select lives_ok(
  $$ insert into public.user_permissions (user_id, permission_code, granted_by) values
       ('00000000-0000-0000-0000-0000000000b2', 'users:read', '00000000-0000-0000-0000-0000000000b1') $$,
  'une permission non réservée est accordée à un administrateur'
);
select throws_ok(
  $$ insert into public.user_permissions (user_id, permission_code) values
       ('00000000-0000-0000-0000-0000000000b2', 'roles:manage') $$,
  '23514', null, 'une permission réservée ne peut pas être accordée individuellement'
);
select throws_ok(
  $$ insert into public.user_permissions (user_id, permission_code) values
       ('00000000-0000-0000-0000-0000000000b2', 'inconnue:x') $$,
  '23503', null, 'une permission absente du catalogue est refusée'
);
select throws_ok(
  $$ insert into public.role_permissions (role, permission_code) values ('admin', 'payments:refund') $$,
  '23514', null, 'une permission réservée ne peut pas être détenue d''office par le rôle admin'
);
select lives_ok(
  $$ insert into public.role_permissions (role, permission_code) values ('admin', 'essai:lire') $$,
  'une permission non réservée peut être détenue d''office par un rôle'
);

-- Suppression d'un profil : ses rôles et permissions disparaissent avec lui.
select lives_ok(
  $$ delete from public.profiles where id = '00000000-0000-0000-0000-0000000000b2' $$,
  'la suppression d''un profil d''administrateur est acceptée'
);
select is(
  (select count(*)::int from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000b2')
  + (select count(*)::int from public.user_permissions where user_id = '00000000-0000-0000-0000-0000000000b2'),
  0,
  'ses rôles et permissions sont supprimés en cascade'
);

-- Dernier superadministrateur : jamais supprimé ni rétrogradé.
select throws_ok(
  $$ delete from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000b1' and role = 'superadmin' $$,
  '23514', null, 'le dernier superadministrateur ne peut pas être retiré'
);
select throws_ok(
  $$ update public.user_roles set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000b1' $$,
  '23514', null, 'le dernier superadministrateur ne peut pas être rétrogradé'
);
select throws_ok(
  $$ delete from public.profiles where id = '00000000-0000-0000-0000-0000000000b1' $$,
  '23514', null, 'supprimer le profil du dernier superadministrateur est refusé'
);

-- Avec un second superadministrateur, le premier peut être retiré.
select lives_ok(
  $$ insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b4', 'superadmin') $$,
  'un second superadministrateur est créé'
);
select lives_ok(
  $$ delete from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000b1' and role = 'superadmin' $$,
  'le premier superadministrateur peut être retiré tant qu''il en reste un autre'
);

select * from finish();

rollback;
