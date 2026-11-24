-- Pages publiques (phase 17) : les vues publiques exposent les MINIATURES des photos et des menus.
--
-- Pourquoi : la page publique d'un restaurant (galerie) et celle de ses menus montrent des vignettes (400 px pour les photos,
-- images carrées d'au plus 256 Kio pour les menus), pas les fichiers d'origine (1 200 px, jusqu'à 1 Mio) : pages légères sur les
-- réseaux faibles. Depuis les phases 14 et 15, chaque photo et chaque menu a une miniature (`thumbnail_path`), mais les vues
-- publiques ne la montraient pas encore (annoncé par la phase 15).
--
-- Ce que la migration change : UNE colonne de plus, `thumbnail_path`, à la FIN de chacune des deux couches des vues
-- `restaurant_photos` et `restaurant_menus` (CREATE OR REPLACE VIEW n'autorise que des colonnes ajoutées en dernier). Rien d'autre :
-- mêmes filtres d'éligibilité, mêmes droits, vues exposées toujours en « security_invoker ». Le chemin d'une miniature est un
-- chemin de seau PRIVÉ : il ne donne accès à rien sans adresse signée, que la politique de lecture du visiteur n'accorde qu'aux
-- fichiers des restaurants éligibles (migration 20261119230600). Aucune donnée privée n'est ajoutée (ni propriétaire, ni statut).

-- ---------------------------------------------------------------------------------------------------------
-- Couche 1 : vues du schéma private
-- ---------------------------------------------------------------------------------------------------------

create or replace view private.visible_restaurant_photos as
select p.id, p.restaurant_id, p.storage_path, p.alt_text, p.position, p.is_primary, p.width, p.height, p.thumbnail_path
from public.restaurant_photos as p
join private.visible_restaurants as r on r.id = p.restaurant_id;

create or replace view private.visible_restaurant_menus as
select m.id, m.restaurant_id, m.category_id, m.name, m.description, m.photo_path, m.position, m.thumbnail_path
from public.restaurant_menus as m
join private.visible_menu_categories as c on c.id = m.category_id
where m.is_active;

-- ---------------------------------------------------------------------------------------------------------
-- Couche 2 : vues exposées par l'API (« security_invoker » conservé)
-- ---------------------------------------------------------------------------------------------------------

create or replace view public.public_restaurant_photos with (security_invoker = true) as
select id, restaurant_id, storage_path, alt_text, position, is_primary, width, height, thumbnail_path
from private.visible_restaurant_photos;

create or replace view public.public_restaurant_menus with (security_invoker = true) as
select id, restaurant_id, category_id, name, description, photo_path, position, thumbnail_path
from private.visible_restaurant_menus;

comment on view public.public_restaurant_photos is 'Photos des restaurants éligibles (chemin du fichier et de la miniature).';
comment on view public.public_restaurant_menus is 'Menus actifs des catégories actives des restaurants éligibles (chemin de la photo et de la miniature).';
