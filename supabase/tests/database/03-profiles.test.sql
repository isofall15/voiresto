-- Profils : contraintes (e-mail unique et insensible à la casse, téléphone E.164, langue, nom, lien avec Auth).
begin;

select plan(24);

-- Deux comptes Auth d'essai (insertion minimale dans auth.users).
-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'alice@exemple.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'bob@exemple.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'carole@exemple.test');
set local session_replication_role = origin;

-- Cas valide : champs obligatoires seulement, puis avec téléphone.
select lives_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000a1', 'Alice Diop', 'alice@exemple.test') $$,
  'un profil avec les champs obligatoires seulement est accepté'
);
select is(
  (select preferred_locale || '/' || is_active::text from public.profiles
   where id = '00000000-0000-0000-0000-0000000000a1'),
  'fr/true',
  'valeurs par défaut : langue fr, compte actif'
);
select lives_ok(
  $$ insert into public.profiles (id, full_name, email, phone, preferred_locale)
     values ('00000000-0000-0000-0000-0000000000a2', 'Bob Ndiaye', 'bob@exemple.test', '+221771234567', 'ar') $$,
  'un profil avec téléphone E.164 et langue arabe est accepté'
);

-- E-mail unique, sans tenir compte de la casse (citext).
select throws_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000a3', 'Carole', 'ALICE@EXEMPLE.TEST') $$,
  '23505',
  null,
  'e-mail unique : « ALICE@EXEMPLE.TEST » est refusé quand « alice@exemple.test » existe'
);
select is(
  (select count(*)::int from public.profiles where email = 'Alice@Exemple.test'),
  1,
  'la recherche par e-mail ne tient pas compte de la casse'
);

-- E-mail obligatoire et au bon format.
select throws_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000a3', 'Carole', null) $$,
  '23502', null, 'l''e-mail est obligatoire'
);
select throws_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000a3', 'Carole', 'pas-un-email') $$,
  '23514', null, 'une adresse sans « @ » est refusée'
);
select throws_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000a3', 'Carole', 'a b@exemple.test') $$,
  '23514', null, 'une adresse avec une espace est refusée'
);

-- Téléphone : format E.164 contrôlé par contrainte.
select throws_ok(
  $$ update public.profiles set phone = '771234567' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un téléphone sans « + » est refusé'
);
select throws_ok(
  $$ update public.profiles set phone = '+0221771234567' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un indicatif commençant par 0 est refusé'
);
select throws_ok(
  $$ update public.profiles set phone = '+221 77 123 45 67' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un téléphone avec des espaces est refusé'
);
select throws_ok(
  $$ update public.profiles set phone = '+221771' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un téléphone trop court (moins de 7 chiffres) est refusé'
);
select throws_ok(
  $$ update public.profiles set phone = '+2217712345678901' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un téléphone trop long (plus de 15 chiffres) est refusé'
);
select throws_ok(
  $$ update public.profiles set phone = '+22177abc4567' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'un téléphone avec des lettres est refusé'
);
select lives_ok(
  $$ update public.profiles set phone = null where id = '00000000-0000-0000-0000-0000000000a2' $$,
  'le téléphone est facultatif : null accepté'
);

-- Langue : une des cinq langues.
select throws_ok(
  $$ update public.profiles set preferred_locale = 'de' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'une langue hors fr, en, es, pt, ar est refusée'
);

-- Nom complet : obligatoire, non vide, sans espace en bordure, longueur bornée.
select throws_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000a3', '', 'carole@exemple.test') $$,
  '23514', null, 'un nom vide est refusé'
);
select throws_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000a3', ' Carole ', 'carole@exemple.test') $$,
  '23514', null, 'un nom avec des espaces en début ou en fin est refusé'
);
select throws_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000a3', repeat('x', 121), 'carole@exemple.test') $$,
  '23514', null, 'un nom de plus de 120 caractères est refusé'
);

-- Lien avec Auth : un profil sans compte est refusé ; supprimer le compte supprime le profil.
select throws_ok(
  $$ insert into public.profiles (id, full_name, email)
     values ('00000000-0000-0000-0000-0000000000ff', 'Fantôme', 'fantome@exemple.test') $$,
  '23503', null, 'un profil sans compte Auth est refusé (clé étrangère)'
);
select lives_ok(
  $$ delete from auth.users where id = '00000000-0000-0000-0000-0000000000a2' $$,
  'la suppression du compte Auth est acceptée'
);
select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000a2'),
  0,
  'suppression en cascade : le profil disparaît avec le compte'
);

-- updated_at est tenu par le déclencheur : il avance à chaque modification (même dans une transaction).
select lives_ok(
  $$ update public.profiles set full_name = 'Alice D.' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  'la modification d''un profil est acceptée'
);
select cmp_ok(
  (select updated_at from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  '>',
  (select created_at from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  'updated_at devient postérieur à created_at après une modification'
);

select * from finish();

rollback;
