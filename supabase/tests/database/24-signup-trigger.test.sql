-- Gâchette d'inscription « handle_new_user » (prompt 10) : un compte Auth crée exactement un profil et un rôle
-- « restaurateur », dans la même transaction ; le rôle n'est jamais lu des métadonnées ; les valeurs reçues sont
-- revalidées ; un échec annule toute l'inscription.
begin;

select plan(54);

-- ---------------------------------------------------------------------------------------------------------
-- Structure de la gâchette
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_trigger t
   where t.tgrelid = 'auth.users'::regclass and t.tgname = 'on_auth_user_created' and not t.tgisinternal
     and t.tgenabled = 'O' and (t.tgtype & 1) = 1 and (t.tgtype & 2) = 0 and (t.tgtype & 4) = 4),
  1, 'une gâchette « après insertion, pour chaque ligne » est active sur auth.users');
select is(
  (select count(*)::int from pg_trigger t
   where t.tgrelid = 'auth.users'::regclass and t.tgname = 'on_auth_user_created' and (t.tgtype & (8 | 16)) = 0),
  1, 'elle ne s''exécute ni à la suppression ni à la modification d''un compte');
select is(
  (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
   where p.oid = 'private.handle_new_user()'::regprocedure),
  true, 'la fonction est SECURITY DEFINER avec un search_path vide');
select is(
  (select has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')
          or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0)
   from pg_proc p where p.oid = 'private.handle_new_user()'::regprocedure),
  false, 'la fonction n''est exécutable ni par PUBLIC, ni par anon, ni par authenticated');
select throws_ok(
  $$ select private.handle_new_user() $$,
  '0A000', null, 'la fonction ne s''appelle pas directement : elle est réservée à la gâchette');

-- ---------------------------------------------------------------------------------------------------------
-- Inscription valide : exactement un profil et un rôle « restaurateur »
-- ---------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'awa@exemple.test', '{"full_name": "  Awa Diop  ", "phone": "+221771234567"}');

select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  1, 'inscription valide : exactement un profil');
select is(
  (select full_name || '|' || email::text || '|' || phone from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  'Awa Diop|awa@exemple.test|+221771234567', 'le profil porte le nom (sans espaces autour), l''e-mail et le téléphone saisis');
select is(
  (select preferred_locale || '/' || is_active::text from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  'fr/true', 'langue et état du compte : valeurs par défaut');
select is(
  (select count(*)::int from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000a1'),
  1, 'inscription valide : exactement un rôle');
select is(
  (select role::text from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000a1'),
  'restaurateur', 'le rôle par défaut est « restaurateur »');
select is(
  (select granted_by from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000a1'),
  null, 'attribution automatique : aucun administrateur n''est l''auteur du rôle');

-- Téléphone facultatif : absent, nul ou vide donnent un profil sans téléphone.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a2', 'sans-tel@exemple.test', '{"full_name": "Sans Téléphone"}'),
  ('00000000-0000-0000-0000-0000000000a3', 'tel-nul@exemple.test', '{"full_name": "Téléphone Nul", "phone": null}'),
  ('00000000-0000-0000-0000-0000000000a4', 'tel-vide@exemple.test', '{"full_name": "Téléphone Vide", "phone": "   "}');
select is(
  (select count(*)::int from public.profiles where id in ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a4') and phone is null),
  3, 'téléphone absent, nul ou vide : profil créé sans téléphone');
select is(
  (select count(*)::int from public.user_roles where user_id in ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a4') and role = 'restaurateur'),
  3, 'chacun reçoit son rôle « restaurateur »');

-- Nom d'une longueur limite (120 caractères) et caractères accentués ou non latins.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a5', 'long@exemple.test', jsonb_build_object('full_name', repeat('a', 120))),
  ('00000000-0000-0000-0000-0000000000a6', 'arabe@exemple.test', '{"full_name": "فاطمة الزهراء"}');
select is(
  (select count(*)::int from public.profiles where id in ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-0000000000a6')),
  2, 'un nom de 120 caractères et un nom en arabe sont acceptés');

-- ---------------------------------------------------------------------------------------------------------
-- Élévation de rôle par les métadonnées : ignorée
-- ---------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', 'pirate@exemple.test',
   '{"full_name": "Pirate", "role": "superadmin", "roles": ["superadmin", "admin"], "app_role": "admin", "user_role": "superadmin", "is_admin": true, "user_roles": [{"role": "superadmin"}]}',
   '{"role": "superadmin", "roles": ["admin"], "provider": "email"}');
select is(
  (select string_agg(role::text, ',' order by role::text) from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000b1'),
  'restaurateur', 'des rôles forgés dans les métadonnées (utilisateur et application) sont ignorés : seul « restaurateur » est attribué');
select is(
  (select count(*)::int from public.user_roles where role in ('admin', 'superadmin')),
  0, 'aucun administrateur ni superadministrateur n''a été créé par une inscription');
select is(
  (select count(*)::int from public.user_permissions where user_id = '00000000-0000-0000-0000-0000000000b1'),
  0, 'aucune permission individuelle n''est attribuée à l''inscription');

-- Une modification ultérieure des métadonnées ne crée ni profil ni rôle.
update auth.users set raw_user_meta_data = '{"full_name": "Pirate", "role": "superadmin"}' where id = '00000000-0000-0000-0000-0000000000b1';
select is(
  (select count(*)::int from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000b1'),
  1, 'modifier les métadonnées d''un compte n''ajoute aucun rôle');

-- ---------------------------------------------------------------------------------------------------------
-- Revalidation des valeurs reçues : toute valeur invalide annule l'inscription (aucun compte, aucun profil)
-- ---------------------------------------------------------------------------------------------------------
select throws_ok(
  $$ insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test') $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'métadonnées absentes : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{}') $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom absent : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": ""}') $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom vide : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": "     "}') $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom composé d''espaces : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', jsonb_build_object('full_name', repeat('a', 121))) $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom de 121 caractères : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', jsonb_build_object('full_name', 'Awa' || chr(9) || 'Diop')) $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom avec une tabulation : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', jsonb_build_object('full_name', 'Awa' || chr(10) || 'Diop')) $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom avec un saut de ligne : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": 123}') $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom de type nombre : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": {"a": "b"}}') $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom de type objet : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": ["Awa"]}') $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom de type tableau : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": null}') $$,
  '22023', 'Inscription refusée : nom complet absent ou invalide.', 'nom nul : refusé');

select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": "Awa", "phone": "771234567"}') $$,
  '22023', 'Inscription refusée : téléphone invalide.', 'téléphone sans « + » : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": "Awa", "phone": "+0221771234567"}') $$,
  '22023', 'Inscription refusée : téléphone invalide.', 'téléphone dont l''indicatif commence par 0 : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": "Awa", "phone": "+221 77 123 45 67"}') $$,
  '22023', 'Inscription refusée : téléphone invalide.', 'téléphone avec des espaces : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": "Awa", "phone": "+221771"}') $$,
  '22023', 'Inscription refusée : téléphone invalide.', 'téléphone trop court : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": "Awa", "phone": "+2217712345678901"}') $$,
  '22023', 'Inscription refusée : téléphone invalide.', 'téléphone trop long : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": "Awa", "phone": 771234567}') $$,
  '22023', 'Inscription refusée : téléphone invalide.', 'téléphone de type nombre : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'x1@exemple.test', '{"full_name": "Awa", "phone": "+221771234567; drop table public.profiles"}') $$,
  '22023', 'Inscription refusée : téléphone invalide.', 'téléphone contenant du SQL : refusé');

select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', null, '{"full_name": "Awa"}') $$,
  '22023', 'Inscription refusée : adresse e-mail absente ou invalide.', 'e-mail absent : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'pas-un-email', '{"full_name": "Awa"}') $$,
  '22023', 'Inscription refusée : adresse e-mail absente ou invalide.', 'e-mail sans « @ » : refusé');
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'a b@exemple.test', '{"full_name": "Awa"}') $$,
  '22023', 'Inscription refusée : adresse e-mail absente ou invalide.', 'e-mail avec une espace : refusé');

-- Aucune valeur refusée n'a laissé de trace : ni compte Auth, ni profil, ni rôle.
select is(
  (select count(*)::int from auth.users where id = '00000000-0000-0000-0000-0000000000c1'),
  0, 'une inscription refusée ne laisse aucun compte Auth');
select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000c1')
  + (select count(*)::int from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000c1'),
  0, 'ni profil, ni rôle');

-- Aucune donnée personnelle dans le message d'erreur.
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'secret.visible@exemple.test', '{"full_name": "Nom Secret Visible", "phone": "0612345678"}') $$,
  '22023', 'Inscription refusée : téléphone invalide.', 'téléphone invalide : message fixe, sans le numéro, le nom ni l''e-mail');

-- ---------------------------------------------------------------------------------------------------------
-- Échec du profil : l'inscription entière est annulée, sans fuite de données personnelles
-- ---------------------------------------------------------------------------------------------------------
-- E-mail déjà porté par un profil (casse différente, que le compte Auth n'écarte pas mais que le profil refuse).
select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000d1', 'AWA@exemple.test', '{"full_name": "Doublon"}') $$,
  '23505', 'Inscription refusée : le profil n''a pas pu être créé.', 'un e-mail déjà utilisé par un profil annule l''inscription, avec un message sans donnée personnelle');
select is(
  (select count(*)::int from auth.users where id = '00000000-0000-0000-0000-0000000000d1')
  + (select count(*)::int from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000d1'),
  0, 'échec du profil : le compte Auth et le rôle sont annulés avec lui');
select is(
  (select count(*)::int from public.profiles where email = 'awa@exemple.test'),
  1, 'le profil existant est intact');

-- Échec du rôle (simulé par une gâchette fautive provisoire) : le profil déjà créé est annulé lui aussi.
create function pg_temp.fail_role_insert() returns trigger language plpgsql as
$f$ begin raise exception 'échec simulé' using errcode = '23514'; end $f$;
create trigger zz_fail_role_insert before insert on public.user_roles for each row execute function pg_temp.fail_role_insert();

select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000d2', 'role-ko@exemple.test', '{"full_name": "Rôle en échec"}') $$,
  '23514', 'Inscription refusée : le profil n''a pas pu être créé.', 'échec de l''attribution du rôle : l''inscription est refusée');
select is(
  (select count(*)::int from auth.users where id = '00000000-0000-0000-0000-0000000000d2')
  + (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000d2'),
  0, 'échec du rôle : ni compte Auth, ni profil ne subsiste');

drop trigger zz_fail_role_insert on public.user_roles;

-- Échec du profil (contrainte) simulé par une gâchette fautive sur profiles.
create function pg_temp.fail_profile_insert() returns trigger language plpgsql as
$f$ begin raise exception 'échec simulé' using errcode = '23502'; end $f$;
create trigger zz_fail_profile_insert before insert on public.profiles for each row execute function pg_temp.fail_profile_insert();

select throws_ok(
  $$ insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000d3', 'profil-ko@exemple.test', '{"full_name": "Profil en échec"}') $$,
  '23502', 'Inscription refusée : le profil n''a pas pu être créé.', 'échec de la création du profil : l''inscription est refusée');
select is(
  (select count(*)::int from auth.users where id = '00000000-0000-0000-0000-0000000000d3')
  + (select count(*)::int from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000d3'),
  0, 'échec du profil : ni compte Auth, ni rôle ne subsiste');

drop trigger zz_fail_profile_insert on public.profiles;

-- Après ces échecs, une inscription valide fonctionne de nouveau (aucun état résiduel).
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d4', 'apres@exemple.test', '{"full_name": "Après Échecs"}');
select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000d4')
  + (select count(*)::int from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000d4' and role = 'restaurateur'),
  2, 'une inscription valide réussit après des échecs');

-- ---------------------------------------------------------------------------------------------------------
-- Comptes multiples, suppression
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from public.profiles p where p.id::text like '00000000-0000-0000-0000-0000000000%'
     and (select count(*) from public.user_roles r where r.user_id = p.id) = 1),
  (select count(*)::int from public.profiles p where p.id::text like '00000000-0000-0000-0000-0000000000%'),
  'chaque profil créé possède exactement un rôle');
select is(
  (select count(*)::int from public.profiles where id::text like '00000000-0000-0000-0000-0000000000%'),
  (select count(*)::int from auth.users where id::text like '00000000-0000-0000-0000-0000000000%'),
  'autant de profils que de comptes Auth : aucun compte sans profil');

delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000a1')
  + (select count(*)::int from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000a1'),
  0, 'supprimer le compte Auth supprime son profil et son rôle');

-- Un e-mail libéré par la suppression peut s'inscrire de nouveau.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a7', 'awa@exemple.test', '{"full_name": "Awa Revenue"}');
select is(
  (select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a7'),
  'Awa Revenue', 'un e-mail libéré par la suppression d''un compte peut s''inscrire de nouveau');

select * from finish();
rollback;
