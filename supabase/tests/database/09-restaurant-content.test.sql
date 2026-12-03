-- Contenu d'un restaurant : photos (une seule principale), catégories de menu (horaires, nuit), menus (cohérence
-- avec le restaurant, texte sans HTML) et limite de 15 menus par catégorie.
begin;

select plan(61);

-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'cuisine@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values ('00000000-0000-0000-0000-0000000000d1', 'Cuisinier', 'cuisine@exemple.test');
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, '00000000-0000-0000-0000-0000000000d1', v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries c,
  (values ('40000000-0000-0000-0000-0000000000d1', 'resto-un', 'Resto Un'), ('40000000-0000-0000-0000-0000000000d2', 'resto-deux', 'Resto Deux')) as v (id, slug, name)
where c.iso2 = 'SN';

-- ---------------------------------------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------------------------------------
select columns_are(
  'public', 'restaurant_photos',
  array['id', 'restaurant_id', 'storage_path', 'position', 'is_primary', 'alt_text', 'content_type', 'width', 'height', 'byte_size', 'created_at', 'thumbnail_path', 'reviewed_at', 'hidden_at'],
  'restaurant_photos : colonnes exactes'
);
select columns_are(
  'public', 'menu_categories',
  array['id', 'restaurant_id', 'kind', 'start_time', 'end_time', 'is_active', 'created_at', 'updated_at', 'blocked_at'],
  'menu_categories : colonnes exactes'
);
select columns_are(
  'public', 'restaurant_menus',
  array['id', 'restaurant_id', 'category_id', 'name', 'description', 'photo_path', 'is_active', 'position', 'created_at', 'updated_at', 'thumbnail_path', 'blocked_at'],
  'restaurant_menus : colonnes exactes'
);
select col_type_is('public', 'menu_categories', 'kind', 'public', 'meal_service', 'kind est de type meal_service');
select enum_has_labels('public', 'meal_service', array['breakfast', 'lunch', 'snack', 'dinner'], 'meal_service : petit déjeuner, déjeuner, goûter, dîner');
select col_type_is('public', 'menu_categories', 'start_time', 'time without time zone', 'les horaires sont de type time (heure locale du restaurant)');
select has_trigger('public', 'restaurant_menus', 'restaurant_menus_enforce_limit', 'le déclencheur de limite existe');
select alike(
  (select prosrc from pg_proc where proname = 'enforce_menu_limit' and pronamespace = 'private'::regnamespace),
  '%for update%',
  'la limite verrouille la ligne de la catégorie (FOR UPDATE) : protection contre les accès concurrents'
);
select is(
  (select prosecdef from pg_proc where proname = 'enforce_menu_limit' and pronamespace = 'private'::regnamespace),
  true,
  'la fonction de limite est SECURITY DEFINER (le verrou ne dépend pas des droits de l''appelant)'
);
select alike(
  col_description('public.menu_categories'::regclass, (select attnum from pg_attribute where attrelid = 'public.menu_categories'::regclass and attname = 'end_time')),
  '%lendemain%',
  'le comportement « fin avant début = lendemain » est documenté dans la base'
);

-- ---------------------------------------------------------------------------------------------------------
-- Catégories : créées avec le restaurant, horaires, service de nuit
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(kind::text, ',' order by kind) from public.menu_categories where restaurant_id = '40000000-0000-0000-0000-0000000000d1'),
  'breakfast,lunch,snack,dinner',
  'les quatre services sont créés avec le restaurant'
);
select is(
  (select count(*)::int from public.menu_categories where restaurant_id = '40000000-0000-0000-0000-0000000000d1' and not is_active and start_time is null and end_time is null),
  4,
  'ils sont inactifs et sans horaires'
);
select throws_ok(
  $$ insert into public.menu_categories (restaurant_id, kind) values ('40000000-0000-0000-0000-0000000000d1', 'lunch') $$,
  '23505', null, 'une seule ligne par (restaurant, service)'
);
select lives_ok(
  $$ update public.menu_categories set start_time = '12:00', end_time = '15:00', is_active = true
     where restaurant_id = '40000000-0000-0000-0000-0000000000d1' and kind = 'lunch' $$,
  'des horaires de déjeuner sont acceptés'
);
select lives_ok(
  $$ update public.menu_categories set start_time = '22:00', end_time = '02:00', is_active = true
     where restaurant_id = '40000000-0000-0000-0000-0000000000d1' and kind = 'dinner' $$,
  'une heure de fin avant l''heure de début est acceptée : le service se termine le lendemain'
);
select throws_ok(
  $$ update public.menu_categories set start_time = '12:00', end_time = '12:00' where restaurant_id = '40000000-0000-0000-0000-0000000000d1' and kind = 'snack' $$,
  '23514', null, 'début et fin égaux sont refusés'
);
select throws_ok(
  $$ update public.menu_categories set start_time = '16:00' where restaurant_id = '40000000-0000-0000-0000-0000000000d1' and kind = 'snack' $$,
  '23514', null, 'un début sans fin est refusé'
);
select throws_ok(
  $$ update public.menu_categories set is_active = true where restaurant_id = '40000000-0000-0000-0000-0000000000d1' and kind = 'snack' $$,
  '23514', null, 'une catégorie active exige des horaires'
);
select cmp_ok(
  (select updated_at from public.menu_categories where restaurant_id = '40000000-0000-0000-0000-0000000000d1' and kind = 'lunch'), '>',
  (select created_at from public.menu_categories where restaurant_id = '40000000-0000-0000-0000-0000000000d1' and kind = 'lunch'),
  'updated_at avance à la modification d''une catégorie'
);

-- ---------------------------------------------------------------------------------------------------------
-- Menus : cohérence, texte, chemins
-- ---------------------------------------------------------------------------------------------------------
create temporary table zz_cat on commit drop as
select kind::text as kind, id from public.menu_categories where restaurant_id = '40000000-0000-0000-0000-0000000000d1';
create temporary table zz_cat2 on commit drop as
select kind::text as kind, id from public.menu_categories where restaurant_id = '40000000-0000-0000-0000-0000000000d2';

select lives_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name, description)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Thiéboudienne', E'Riz au poisson.\nLégumes de saison.' from zz_cat where kind = 'lunch' $$,
  'un menu valide, avec description sur plusieurs lignes, est accepté'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Menu étranger' from zz_cat2 where kind = 'lunch' $$,
  '23503', null, 'une catégorie d''un autre restaurant est refusée (cohérence category_id / restaurant_id)'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', id, '<b>Gras</b>' from zz_cat where kind = 'lunch' $$,
  '23514', null, 'un nom de menu avec du HTML est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name, description)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Piégé', 'Voir <a href="x">ici</a>' from zz_cat where kind = 'lunch' $$,
  '23514', null, 'une description avec du HTML est refusée'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', id, '' from zz_cat where kind = 'lunch' $$,
  '23514', null, 'un nom de menu vide est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name, description)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Trop long', repeat('x', 1001) from zz_cat where kind = 'lunch' $$,
  '23514', null, 'une description de plus de 1000 caractères est refusée'
);
select lives_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name, photo_path)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Avec photo',
            '40000000-0000-0000-0000-0000000000d1/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp' from zz_cat where kind = 'lunch' $$,
  'un chemin de photo du même restaurant est accepté'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name, photo_path)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Photo volée',
            '40000000-0000-0000-0000-0000000000d2/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp' from zz_cat where kind = 'lunch' $$,
  '23514', null, 'un chemin de photo d''un autre restaurant est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name, photo_path)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Traversée',
            '../../etc/passwd' from zz_cat where kind = 'lunch' $$,
  '23514', null, 'un chemin avec remontée de dossier est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name, position)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Position', 1001 from zz_cat where kind = 'lunch' $$,
  '23514', null, 'une position hors bornes est refusée'
);

-- ---------------------------------------------------------------------------------------------------------
-- Limite de 15 menus par catégorie (à la seizième insertion)
-- ---------------------------------------------------------------------------------------------------------
-- Le déjeuner compte déjà 2 menus (Thiéboudienne et « Avec photo ») : on en ajoute 13 pour atteindre 15.
select lives_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', z.id, 'Menu ' || g
     from zz_cat z, generate_series(1, 13) as g where z.kind = 'lunch' $$,
  'on atteint 15 menus dans la catégorie « déjeuner »'
);
select is(
  (select count(*)::int from public.restaurant_menus m join zz_cat z on z.id = m.category_id where z.kind = 'lunch'),
  15,
  'la catégorie compte exactement 15 menus'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Seizième' from zz_cat where kind = 'lunch' $$,
  '23514', 'Limite atteinte : 15 menus au plus par catégorie.', 'la SEIZIÈME insertion est refusée'
);
select is(
  (select count(*)::int from public.restaurant_menus m join zz_cat z on z.id = m.category_id where z.kind = 'lunch'),
  15,
  'après le refus, la catégorie compte toujours 15 menus'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', z.id, 'Groupe de ' || g from zz_cat z, generate_series(1, 3) g where z.kind = 'lunch' $$,
  '23514', null, 'une insertion groupée qui dépasserait la limite est refusée en entier'
);
select is(
  (select count(*)::int from public.restaurant_menus m join zz_cat z on z.id = m.category_id where z.kind = 'lunch'),
  15,
  'aucun menu de l''insertion groupée n''a été conservé'
);

-- Tous les menus comptent, actifs ou non.
select lives_ok(
  $$ update public.restaurant_menus set is_active = false where name like 'Menu %' $$,
  'on désactive les menus ajoutés'
);
select throws_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Encore un' from zz_cat where kind = 'lunch' $$,
  '23514', null, 'les menus désactivés comptent dans la limite'
);

-- La limite est propre à chaque catégorie.
select lives_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Petit déjeuner' from zz_cat where kind = 'breakfast' $$,
  'une autre catégorie du même restaurant accepte encore des menus'
);
select lives_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d2', id, 'Menu ' || g from zz_cat2 z, generate_series(1, 15) g where z.kind = 'lunch' $$,
  'un autre restaurant a sa propre limite de 15'
);

-- Déplacer un menu dans une catégorie pleine est refusé ; supprimer un menu libère une place.
select throws_ok(
  $$ update public.restaurant_menus set category_id = (select id from zz_cat where kind = 'lunch')
     where name = 'Petit déjeuner' and restaurant_id = '40000000-0000-0000-0000-0000000000d1' $$,
  '23514', null, 'déplacer un menu dans une catégorie pleine est refusé'
);
select lives_ok(
  $$ delete from public.restaurant_menus where name = 'Menu 1' and restaurant_id = '40000000-0000-0000-0000-0000000000d1' $$,
  'on supprime un menu'
);
select lives_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d1', id, 'Remplaçant' from zz_cat where kind = 'lunch' $$,
  'la place libérée accepte un nouveau menu'
);
select lives_ok(
  $$ update public.restaurant_menus set name = 'Renommé', description = 'Mise à jour' where name = 'Remplaçant' $$,
  'modifier un menu sans changer de catégorie n''est jamais bloqué par la limite'
);

-- Quatre catégories pleines : 60 menus pour un restaurant au plus.
select lives_ok(
  $$ insert into public.restaurant_menus (restaurant_id, category_id, name)
     select '40000000-0000-0000-0000-0000000000d2', z.id, z.kind || ' ' || g from zz_cat2 z, generate_series(1, 15) g where z.kind in ('breakfast', 'snack', 'dinner') $$,
  'un restaurant peut atteindre 60 menus (4 catégories de 15)'
);
select is(
  (select count(*)::int from public.restaurant_menus where restaurant_id = '40000000-0000-0000-0000-0000000000d2'),
  60,
  'le restaurant compte 60 menus : c''est le maximum'
);

-- ---------------------------------------------------------------------------------------------------------
-- Photos : une seule photo principale, formats, texte alternatif
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, is_primary, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp', true,
             'Façade du restaurant', 'image/webp', 1200, 900, 150000) $$,
  'une photo principale est acceptée'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, is_primary, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp', true,
             'Salle', 'image/webp', 1200, 900, 150000) $$,
  '23505', null, 'une SECONDE photo principale pour le même restaurant est refusée'
);
select lives_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, is_primary, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp', false,
             'Salle', 'image/webp', 1200, 900, 150000),
            ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg', false,
             'Terrasse', 'image/jpeg', 800, 600, 90000) $$,
  'plusieurs photos secondaires sont acceptées'
);
select lives_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, is_primary, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d2', '40000000-0000-0000-0000-0000000000d2/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.png', true,
             'Enseigne', 'image/png', 600, 400, 60000) $$,
  'un autre restaurant a sa propre photo principale'
);
select throws_ok(
  $$ update public.restaurant_photos set is_primary = true where alt_text = 'Salle' $$,
  '23505', null, 'on ne peut pas désigner une seconde photo principale sans retirer la première'
);
select lives_ok(
  $$ update public.restaurant_photos set is_primary = false where alt_text = 'Façade du restaurant' $$,
  'on retire la photo principale'
);
select lives_ok(
  $$ update public.restaurant_photos set is_primary = true where alt_text = 'Salle' $$,
  'on désigne alors une autre photo principale'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d2/ffffffff-ffff-4fff-8fff-ffffffffffff.webp',
             'Autre dossier', 'image/webp', 100, 100, 1000) $$,
  '23514', null, 'un chemin hors du dossier du restaurant est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/mon image.webp',
             'Nom libre', 'image/webp', 100, 100, 1000) $$,
  '23514', null, 'un nom de fichier choisi par l''utilisateur (hors format généré) est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp',
             'Doublon', 'image/webp', 100, 100, 1000) $$,
  '23505', null, 'un chemin de stockage est unique'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/11111111-1111-4111-8111-111111111111.webp',
             null, 'image/webp', 100, 100, 1000) $$,
  '23502', null, 'le texte alternatif est obligatoire'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/11111111-1111-4111-8111-111111111111.webp',
             '', 'image/webp', 100, 100, 1000) $$,
  '23514', null, 'un texte alternatif vide est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/11111111-1111-4111-8111-111111111111.webp',
             'Photo', 'image/gif', 100, 100, 1000) $$,
  '23514', null, 'un type de fichier non autorisé (gif) est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/11111111-1111-4111-8111-111111111111.webp',
             'Photo', 'image/webp', 0, 100, 1000) $$,
  '23514', null, 'des dimensions nulles sont refusées'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/11111111-1111-4111-8111-111111111111.webp',
             'Photo', 'image/webp', 100, 100, 20971521) $$,
  '23514', null, 'un fichier de plus de 20 Mio est refusé'
);
select throws_ok(
  $$ insert into public.restaurant_photos (restaurant_id, storage_path, alt_text, content_type, width, height, byte_size)
     values ('40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d1/11111111-1111-4111-8111-111111111111.webp',
             'Photo', 'image/webp', 100, 100, 0) $$,
  '23514', null, 'un fichier vide est refusé'
);

select * from finish();

rollback;
