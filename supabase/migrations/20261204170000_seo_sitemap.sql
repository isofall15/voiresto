-- Référencement (prompt 24) : la liste des restaurants à écrire dans le plan de site, avec leur date de dernière modification.
--
-- Principe, comme pour les pages publiques (migration 20261119230500) :
--   - une vue du schéma « private » (propriétaire : le rôle des migrations) lit les tables de base et ne rend que DEUX colonnes,
--     l'identifiant d'URL et la date, pour les seuls restaurants ÉLIGIBLES (private.visible_restaurants) ;
--   - la fonction exposée est en SECURITY INVOKER, sans chemin de recherche, et borne elle-même le nombre de lignes.
-- Aucune autre donnée n'est exposée : l'identifiant d'URL d'un restaurant éligible est déjà public.

create view private.sitemap_restaurants as
select
  v.slug,
  -- Dernière modification de ce que montrent ses pages : sa fiche, ses services, ses plats, ses photos.
  -- « greatest » ignore les valeurs absentes.
  greatest(
    r.updated_at,
    (select max(c.updated_at) from public.menu_categories as c where c.restaurant_id = r.id),
    (select max(m.updated_at) from public.restaurant_menus as m where m.restaurant_id = r.id),
    (select max(p.created_at) from public.restaurant_photos as p where p.restaurant_id = r.id)
  ) as last_modified
from private.visible_restaurants as v
join public.restaurants as r on r.id = v.id;

revoke all on private.sitemap_restaurants from public, anon, authenticated;
grant select on private.sitemap_restaurants to anon, authenticated;

-- « total » : nombre de restaurants éligibles, répété sur chaque ligne (il sert à découper le plan de site en plusieurs fichiers).
create or replace function public.public_sitemap_restaurants(p_offset integer, p_limit integer)
returns table (slug text, last_modified timestamptz, total bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.slug, s.last_modified, pg_catalog.count(*) over ()
  from private.sitemap_restaurants as s
  order by s.slug
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 1), 1), 1000);
$$;

comment on function public.public_sitemap_restaurants(integer, integer) is
  'Plan de site : identifiant d''URL et date de dernière modification des restaurants éligibles, mille au plus par appel.';

revoke all on function public.public_sitemap_restaurants(integer, integer) from public;
grant execute on function public.public_sitemap_restaurants(integer, integer) to anon, authenticated;
