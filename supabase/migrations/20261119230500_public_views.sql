-- Surface publique de lecture : les restaurants éligibles, leurs photos, leurs catégories de menu et leurs menus
-- (prompt 08, docs/architecture.md ADR-009). Aucune politique n'ouvre les tables de base au visiteur : il ne lit
-- que ces vues, à colonnes explicites et à filtre d'éligibilité intégré.
--
-- Éligible = restaurant actif ET visible (is_publicly_visible) ET abonnement actif ET non échu dans le temps. La
-- date d'expiration est contrôlée à chaque lecture : si la tâche planifiée a du retard, un restaurant échu n'est
-- jamais servi (ADR-003). Un restaurant suspendu, inactif, archivé, en brouillon ou sans abonnement actif n'y
-- figure pas.
--
-- Construction en deux couches, sans aucune vue « SECURITY DEFINER » dans le schéma exposé :
--   1. private.visible_* : vues du schéma non exposé, qui lisent les tables avec les droits de leur propriétaire
--      (donc hors RLS) et ne sélectionnent que les colonnes publiques et les lignes éligibles ;
--   2. public.public_* : vues exposées, en « security_invoker », qui ne font que relire la couche 1. Les
--      analyseurs de sécurité de Supabase signalent toute vue exposée qui n'est pas en « security_invoker » : ces
--      quatre vues n'en déclenchent aucun.
-- Jamais d'owner_id, de statut, de coordonnées de modération ni de donnée privée dans ces vues.

-- ---------------------------------------------------------------------------------------------------------
-- Couche 1 : vues du schéma private (propriétaire : le rôle des migrations, qui contourne la RLS)
-- ---------------------------------------------------------------------------------------------------------

create view private.visible_restaurants as
select
  r.id, r.slug, r.name, r.description,
  r.country_id, r.region_id, r.department_id, r.arrondissement_id, r.commune_id, r.locality_id,
  r.neighborhood, r.manual_locality,
  r.phone_country_code, r.phone_number,
  r.latitude, r.longitude, r.timezone
from public.restaurants as r
where r.is_publicly_visible
  and r.status = 'active'
  and exists (
    select 1
    from public.subscriptions as s
    where s.restaurant_id = r.id
      and s.status = 'active'
      and s.expires_at > now()
  );

create view private.visible_restaurant_photos as
select p.id, p.restaurant_id, p.storage_path, p.alt_text, p.position, p.is_primary, p.width, p.height
from public.restaurant_photos as p
join private.visible_restaurants as r on r.id = p.restaurant_id;

-- Seules les catégories ACTIVES (avec leurs horaires) sont publiques.
create view private.visible_menu_categories as
select c.id, c.restaurant_id, c.kind, c.start_time, c.end_time
from public.menu_categories as c
join private.visible_restaurants as r on r.id = c.restaurant_id
where c.is_active;

-- Seuls les menus actifs d'une catégorie active sont publics.
create view private.visible_restaurant_menus as
select m.id, m.restaurant_id, m.category_id, m.name, m.description, m.photo_path, m.position
from public.restaurant_menus as m
join private.visible_menu_categories as c on c.id = m.category_id
where m.is_active;

grant select on private.visible_restaurants, private.visible_restaurant_photos,
  private.visible_menu_categories, private.visible_restaurant_menus to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- Couche 2 : vues exposées par l'API (« security_invoker » : droits de l'appelant sur la couche 1)
-- ---------------------------------------------------------------------------------------------------------

create view public.public_restaurants with (security_invoker = true) as
select
  id, slug, name, description,
  country_id, region_id, department_id, arrondissement_id, commune_id, locality_id,
  neighborhood, manual_locality,
  phone_country_code, phone_number,
  latitude, longitude, timezone
from private.visible_restaurants;

create view public.public_restaurant_photos with (security_invoker = true) as
select id, restaurant_id, storage_path, alt_text, position, is_primary, width, height
from private.visible_restaurant_photos;

create view public.public_menu_categories with (security_invoker = true) as
select id, restaurant_id, kind, start_time, end_time
from private.visible_menu_categories;

create view public.public_restaurant_menus with (security_invoker = true) as
select id, restaurant_id, category_id, name, description, photo_path, position
from private.visible_restaurant_menus;

comment on view public.public_restaurants is
  'Restaurants éligibles (actifs, abonnement actif et non échu), colonnes publiques uniquement.';
comment on view public.public_restaurant_photos is 'Photos des restaurants éligibles.';
comment on view public.public_menu_categories is 'Catégories de menu actives des restaurants éligibles.';
comment on view public.public_restaurant_menus is 'Menus actifs des catégories actives des restaurants éligibles.';

grant select on public.public_restaurants, public.public_restaurant_photos,
  public.public_menu_categories, public.public_restaurant_menus to anon, authenticated;
