-- « Mon profil » (prompt 11) : un utilisateur lit et modifie SON profil, et seulement le sien. Les instructions ci-dessous sont
-- celles de l'application (src/features/profile/actions/update-profile.ts : nom, téléphone, langue). La matrice complète des
-- profils (administrateurs, suspension, rôles) est dans 14-rls-profiles-and-roles.test.sql ; ce fichier prouve, en lecture
-- seule et en écriture, qu'un titulaire ne touche jamais au profil d'un autre, et que les colonnes réservées lui sont fermées.
begin;

select plan(19);

-- Fixtures : deux restaurateurs. La gâchette d'inscription (testée dans 24-signup-trigger) est contournée le temps de créer les
-- comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'alice@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'bob@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email, phone, preferred_locale) values
  ('00000000-0000-0000-0000-0000000000a1', 'Alice Diop', 'alice@exemple.test', '+221771234567', 'fr'),
  ('00000000-0000-0000-0000-0000000000b1', 'Bob Ndiaye', 'bob@exemple.test', null, 'fr');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'),
  ('00000000-0000-0000-0000-0000000000b1', 'restaurateur');

-- ---------------------------------------------------------------------------------------------------------
-- Alice, connectée (rôle « authenticated » et identité de la session).
-- ---------------------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);

select lives_ok(
  $$ update public.profiles
     set full_name = 'Alice Fall', phone = '+221761112233', preferred_locale = 'en'
     where id = '00000000-0000-0000-0000-0000000000a1' $$,
  'Alice modifie son nom, son téléphone et sa langue (les trois champs de l''application)'
);
select is(
  (select full_name || '/' || phone || '/' || preferred_locale from public.profiles
   where id = '00000000-0000-0000-0000-0000000000a1'),
  'Alice Fall/+221761112233/en',
  'la modification est enregistrée'
);
select lives_ok(
  $$ update public.profiles set phone = null where id = '00000000-0000-0000-0000-0000000000a1' $$,
  'le téléphone est facultatif : Alice peut le supprimer'
);

-- Lecture : seulement son propre profil.
select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000b1'),
  0,
  'Alice ne lit pas le profil de Bob'
);
select is(
  (select count(*)::int from public.profiles),
  1,
  'Alice ne voit que son propre profil'
);

-- Écriture sur le profil d'un autre : aucune ligne n'est modifiée (la politique ne la lui montre pas).
with changed as (
  update public.profiles set full_name = 'Piraté', phone = '+221700000000', preferred_locale = 'ar'
  where id = '00000000-0000-0000-0000-0000000000b1'
  returning 1
)
select is((select count(*)::int from changed), 0, 'Alice ne modifie aucune ligne du profil de Bob');

-- Colonnes réservées : jamais modifiables par le titulaire (privilèges de colonnes et gâchette de garde).
select throws_ok(
  $$ update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'Alice ne peut pas suspendre son propre compte'
);
select throws_ok(
  $$ update public.profiles set email = 'autre@exemple.test' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'Alice ne modifie pas son adresse e-mail dans son profil (elle dépend du service d''authentification)'
);
select throws_ok(
  $$ update public.profiles set id = '00000000-0000-0000-0000-0000000000b1' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'Alice ne change pas l''identifiant de son profil'
);

-- Contraintes de la base : la dernière ligne de défense, si la validation du serveur était contournée.
select throws_ok(
  $$ update public.profiles set phone = '771234567' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un téléphone qui n''est pas au format international est refusé par la base'
);
select throws_ok(
  $$ update public.profiles set preferred_locale = 'xx' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'une langue inconnue est refusée par la base'
);
select throws_ok(
  $$ update public.profiles set full_name = '' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un nom vide est refusé par la base'
);
select throws_ok(
  $$ update public.profiles set full_name = repeat('a', 121) where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un nom de plus de 120 caractères est refusé par la base'
);

-- ---------------------------------------------------------------------------------------------------------
-- Bob, connecté : même isolement dans l'autre sens.
-- ---------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000b1', 'role', 'authenticated')::text, true);

select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  0,
  'Bob ne lit pas le profil d''Alice'
);
with changed as (
  update public.profiles set full_name = 'Piraté' where id = '00000000-0000-0000-0000-0000000000a1' returning 1
)
select is((select count(*)::int from changed), 0, 'Bob ne modifie aucune ligne du profil d''Alice');

-- ---------------------------------------------------------------------------------------------------------
-- Visiteur sans session : aucun accès aux profils.
-- ---------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;

select throws_ok(
  $$ select 1 from public.profiles $$,
  '42501', null, 'un visiteur sans session ne lit aucun profil'
);
select throws_ok(
  $$ update public.profiles set full_name = 'Piraté' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'un visiteur sans session ne modifie aucun profil'
);

-- ---------------------------------------------------------------------------------------------------------
-- Vérification en tant que propriétaire de la base : rien n'a bougé chez Bob, ni chez Alice en dehors de sa propre action.
-- ---------------------------------------------------------------------------------------------------------
reset role;
select is(
  (select full_name || '/' || coalesce(phone, 'aucun') || '/' || preferred_locale from public.profiles
   where id = '00000000-0000-0000-0000-0000000000b1'),
  'Bob Ndiaye/aucun/fr',
  'le profil de Bob est intact'
);
select is(
  (select full_name || '/' || coalesce(phone, 'aucun') || '/' || preferred_locale || '/' || is_active::text
   from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  'Alice Fall/aucun/en/true',
  'le profil d''Alice n''a changé que par ses propres modifications autorisées (compte toujours actif)'
);

select * from finish();
rollback;
