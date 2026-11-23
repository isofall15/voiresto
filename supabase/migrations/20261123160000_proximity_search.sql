-- Recherche géographique (prompt 16) : proximité, nom et zone.
--
-- Principe (docs/architecture.md, ADR-003 et ADR-009) :
--   - deux fonctions SQL exposées par l'API (RPC) : search_nearby_restaurants (proximité) et search_restaurants (nom et
--     zone). Elles sont « SECURITY INVOKER » : elles s'exécutent avec les droits du visiteur (anon), qui ne lit que des
--     vues du schéma non exposé « private » (couche 1 de l'ADR-009), jamais la table restaurants. Aucune fonction
--     SECURITY DEFINER n'est ajoutée ;
--   - éligibilité contrôlée à CHAQUE requête : restaurant actif ET visible ET abonnement actif ET non échu ;
--   - la distance est calculée par PostGIS (opérateur <-> sur geography, en mètres) et sert à la fois au tri par
--     l'index GiST partiel (restaurants_location_visible_gist_idx), au curseur et à la réponse ;
--   - pagination par CURSEUR (distance, identifiant) ou (nom, identifiant) ; taille de page : dix au plus, imposée ici.

-- ---------------------------------------------------------------------------------------------------------
-- 1. Normalisation du texte de recherche (minuscules, sans accents)
-- ---------------------------------------------------------------------------------------------------------

-- Extension « unaccent » (contribution officielle de PostgreSQL, prévue dès la phase 1 : docs/architecture.md, section 4) : une
-- recherche de « cafe » doit trouver « Café », et « Teranga » « Téranga ». Installée dans le schéma « extensions », comme les autres.
create extension if not exists unaccent with schema extensions;

-- unaccent n'est pas déclarée « immutable » par l'extension (son dictionnaire pourrait changer) : l'enveloppe l'est,
-- car le dictionnaire utilisé est fixe. C'est la condition pour indexer l'expression. Le chemin de recherche est vide :
-- le dictionnaire est donc désigné par son nom qualifié.
create or replace function private.search_normalize(p_text text)
returns text
language sql
immutable
parallel safe
strict
set search_path = ''
as $$
  select extensions.unaccent('extensions.unaccent'::regdictionary, pg_catalog.lower(p_text));
$$;

revoke all on function private.search_normalize(text) from public;
-- DROIT D'EXÉCUTION (leçon de la mesure sur un million de restaurants) : PostgreSQL contrôle le droit du rôle qui exécute l'expression,
-- pas celui du propriétaire de la vue ni de l'index. Sans ce droit : (1) un visiteur (anon) ne pourrait pas interroger la vue de
-- recherche, qui appelle la fonction ; (2) un propriétaire (authenticated) ou le serveur (service_role) ne pourrait plus MODIFIER un
-- restaurant visible : la maintenance de l'index sur le nom évalue la fonction pour le rôle qui écrit. La fonction est pure (texte en
-- entrée, texte en sortie, aucune lecture de table) : l'accorder n'ouvre aucune donnée. Elle reste hors de l'API (schéma « private »
-- non exposé) ; la liste fermée du test 22 la mentionne.
grant execute on function private.search_normalize(text) to anon, authenticated, service_role;

-- Index trigramme du nom normalisé, limité aux restaurants visibles (comme l'index de proximité) : « contient »
-- sans accent ni majuscule. L'index existant sur le nom brut (restaurants_name_trgm_idx) est conservé tel quel.
create index restaurants_name_search_trgm_idx
  on public.restaurants using gin (private.search_normalize(name) extensions.gin_trgm_ops)
  where is_publicly_visible;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Vues de la recherche (schéma private : propriétaire des migrations, lecture hors RLS)
-- ---------------------------------------------------------------------------------------------------------

-- Restaurants ÉLIGIBLES, avec ce qu'il faut pour chercher : position, zone, nom normalisé, numéro. Même critère
-- d'éligibilité que private.visible_restaurants (un test pgTAP compare les deux ensembles). La vue ne contient ni
-- propriétaire, ni statut, ni donnée de modération.
create view private.searchable_restaurants as
select
  r.id, r.slug, r.name,
  private.search_normalize(r.name) as name_search,
  r.location,
  r.country_id, r.region_id, r.department_id, r.arrondissement_id, r.commune_id, r.locality_id,
  private.search_normalize(r.neighborhood) as neighborhood_search,
  r.phone_country_code, r.phone_number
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

-- Photo PRINCIPALE des restaurants éligibles : la miniature (400 px), à défaut la photo elle-même.
create view private.searchable_primary_photos as
select p.restaurant_id, coalesce(p.thumbnail_path, p.storage_path) as thumbnail_path
from public.restaurant_photos as p
join private.searchable_restaurants as r on r.id = p.restaurant_id
where p.is_primary;

grant select on private.searchable_restaurants, private.searchable_primary_photos to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- 3. search_nearby_restaurants : les restaurants éligibles les plus proches d'un point
-- ---------------------------------------------------------------------------------------------------------

create or replace function public.search_nearby_restaurants(
  p_latitude double precision,
  p_longitude double precision,
  p_limit integer default 10,
  p_after_distance double precision default null,
  p_after_id uuid default null
)
returns table (
  id uuid,
  slug text,
  name text,
  thumbnail_path text,
  distance_m double precision,
  phone_country_code text,
  phone_number text
)
language plpgsql
stable
security invoker
rows 10
set search_path = ''
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
declare
  -- Plafond de la taille de page : dix, quoi que demande l'appelant (une valeur absente vaut dix, jamais moins d'un).
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 10);
  v_origin extensions.geography;
  -- Distance EXACTE de la dernière ligne vue (voir plus bas) ; à défaut, celle du curseur.
  v_after_distance double precision := p_after_distance;
  v_exact double precision;
begin
  if p_latitude is null or p_longitude is null
     or not (p_latitude between -90 and 90) or not (p_longitude between -180 and 180) then
    raise exception 'Coordonnées invalides.' using errcode = '22023';
  end if;
  -- Le curseur est un couple (distance, identifiant) : les deux ou aucun ; la distance est finie et positive.
  if (p_after_distance is null) <> (p_after_id is null)
     or p_after_distance < 0 or p_after_distance >= 'Infinity'::double precision or p_after_distance = 'NaN'::double precision then
    raise exception 'Curseur invalide.' using errcode = '22023';
  end if;

  v_origin := extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography;

  -- La distance du curseur a fait un aller-retour par du TEXTE (l'API la sérialise en JSON avec quinze chiffres significatifs :
  -- extra_float_digits vaut 0) : elle peut différer de la vraie valeur au seizième chiffre, et une comparaison stricte avec elle
  -- renverrait de nouveau la dernière ligne ou en sauterait une (mesuré par le test d'intégration de l'API). La distance exacte est donc
  -- RECALCULÉE à partir de l'identifiant, avec la même expression et le même point : égalité parfaite des nombres. Si le restaurant n'est
  -- plus éligible depuis la page précédente, la valeur du curseur sert de repli.
  if p_after_id is not null then
    select (r.location operator(extensions.<->) v_origin) into v_exact
    from private.searchable_restaurants as r where r.id = p_after_id;
    v_after_distance := coalesce(v_exact, p_after_distance);
  end if;

  return query
  with page as (
    select
      r.id, r.slug, r.name, r.phone_country_code, r.phone_number,
      (r.location operator(extensions.<->) v_origin) as distance
    from private.searchable_restaurants as r
    where p_after_id is null
       or ((r.location operator(extensions.<->) v_origin), r.id) > (v_after_distance, p_after_id)
    order by (r.location operator(extensions.<->) v_origin), r.id
    limit v_limit
  )
  select pg.id, pg.slug, pg.name, ph.thumbnail_path, pg.distance, pg.phone_country_code, pg.phone_number
  from page as pg
  left join private.searchable_primary_photos as ph on ph.restaurant_id = pg.id
  order by pg.distance, pg.id;
end;
$$;

comment on function public.search_nearby_restaurants(double precision, double precision, integer, double precision, uuid) is
  'Les restaurants éligibles les plus proches d''un point (distance en mètres), dix au plus par page, curseur (distance, identifiant). Colonnes retournées : id, slug, name, thumbnail_path, distance_m, phone_country_code, phone_number.';

revoke all on function public.search_nearby_restaurants(double precision, double precision, integer, double precision, uuid) from public;
grant execute on function public.search_nearby_restaurants(double precision, double precision, integer, double precision, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- 4. search_restaurants : recherche par nom et par zone
-- ---------------------------------------------------------------------------------------------------------

-- Ordre alphabétique (recherche par zone SANS position) : parcours de l'index dans l'ordre (nom, identifiant), la zone filtrant en
-- route quand elle est large (un pays) ; pour une zone étroite, le planificateur préfère l'index de la zone puis un petit tri (ses
-- estimations sur les identifiants de zone sont fiables). Sert aussi la reprise par curseur (nom, identifiant).
create index restaurants_name_order_idx
  on public.restaurants (name, id) where is_publicly_visible;

-- Paramètres (tous facultatifs, au moins une ZONE ou une POSITION) :
--   p_query : nom (au moins trois caractères), sans accent ni majuscule, « contient » ;
--   p_country_id, p_area_id : pays et zone administrative (région, département, arrondissement, commune, ville ou village) ;
--   p_neighborhood : quartier (dans une zone) ; p_latitude, p_longitude : point de départ (classement par distance) ;
--   p_limit : taille de page (dix au plus) ; p_after_* : curseur (distance, identifiant) avec un point de départ, (nom, identifiant) sans.
--
-- Pourquoi une zone ou une position sont EXIGÉES (mesure sur un million de restaurants, docs/scalability.md, section 14) : un nom seul,
-- classé par ordre alphabétique, oblige à récupérer puis trier tous les restaurants qui le contiennent (« chez » : cent mille lignes,
-- plusieurs secondes). Avec une position, la recherche part des plus PROCHES ; avec une zone, l'ensemble à trier est borné.
--
-- Classement par distance AVEC filtres (nom, zone, quartier) : stratégie en deux temps, exacte dans les deux cas.
--   Temps A : on lit les 1 000 restaurants les plus proches (index GiST, en streaming : la lecture s'arrête dès que la page est
--             pleine) et on applique les filtres. Si la page est PLEINE, c'est le résultat exact : toutes les lignes plus proches
--             que la dernière retenue ont été examinées.
--   Temps B : sinon (les correspondances sont rares autour du visiteur), on filtre d'abord par l'index trigramme ou par la zone, puis
--             on trie par distance : peu de correspondances, donc peu de lignes à trier.
--   Pourquoi 1 000 : un nom porté par au moins 1 % des restaurants (dix sur mille) est trouvé au temps A, sans trier ; un nom plus rare passe
--   au temps B, peu coûteux puisque peu de lignes correspondent. Mille lignes lues pour rien coûtent une trentaine de millisecondes ;
--   trois mille (valeur essayée d'abord) en coûtaient près de cent pour chaque nom rare.
--   Pourquoi pas laisser le planificateur choisir seul : sa prévision du nombre de correspondances d'un « contient » est fausse
--   (il en prévoit quelques dizaines pour un mot qui en a cent mille) ; sans cette stratégie, « baobab » près d'une ville coûtait
--   près de deux secondes.
create or replace function public.search_restaurants(
  p_query text default null,
  p_country_id uuid default null,
  p_area_id uuid default null,
  p_neighborhood text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_limit integer default 10,
  p_after_distance double precision default null,
  p_after_name text default null,
  p_after_id uuid default null
)
returns table (
  id uuid,
  slug text,
  name text,
  thumbnail_path text,
  distance_m double precision,
  phone_country_code text,
  phone_number text
)
language plpgsql
stable
security invoker
rows 10
set search_path = ''
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 10);
  -- Temps A : nombre de restaurants les plus proches examinés au plus.
  v_scan constant integer := 1000;
  v_origin extensions.geography;
  -- Distance exacte de la dernière ligne vue (voir la fonction de proximité) ; à défaut, celle du curseur.
  v_after_distance double precision := p_after_distance;
  v_exact double precision;
  v_query text := nullif(pg_catalog.btrim(coalesce(p_query, '')), '');
  v_neighborhood text := nullif(pg_catalog.btrim(coalesce(p_neighborhood, '')), '');
  v_name_pattern text;
  v_neighborhood_pattern text;
begin
  -- Le nom est cherché par trigrammes : trois caractères au moins (en deçà, l'index ne sert à rien) et une borne haute.
  if v_query is not null and (pg_catalog.char_length(v_query) < 3 or pg_catalog.char_length(v_query) > 100) then
    raise exception 'Nom de recherche invalide.' using errcode = '22023';
  end if;
  -- Le quartier est un texte libre sans index : il n'a de sens qu'à l'intérieur d'une zone choisie.
  if v_neighborhood is not null and (p_area_id is null or pg_catalog.char_length(v_neighborhood) > 120) then
    raise exception 'Quartier invalide.' using errcode = '22023';
  end if;

  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'Coordonnées invalides.' using errcode = '22023';
  end if;
  if p_latitude is not null then
    if not (p_latitude between -90 and 90) or not (p_longitude between -180 and 180) then
      raise exception 'Coordonnées invalides.' using errcode = '22023';
    end if;
    v_origin := extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography;
  end if;

  -- Une zone ou une position : jamais un nom seul, jamais la liste complète de la plateforme.
  if v_origin is null and p_country_id is null and p_area_id is null then
    raise exception 'Critère de recherche manquant : une zone ou une position est exigée.' using errcode = '22023';
  end if;

  -- Curseur : (distance, identifiant) avec un point de départ, (nom, identifiant) sans.
  if p_after_id is null then
    if p_after_distance is not null or p_after_name is not null then
      raise exception 'Curseur invalide.' using errcode = '22023';
    end if;
  elsif v_origin is not null then
    if p_after_distance is null or p_after_name is not null
       or p_after_distance < 0 or p_after_distance >= 'Infinity'::double precision or p_after_distance = 'NaN'::double precision then
      raise exception 'Curseur invalide.' using errcode = '22023';
    end if;
  elsif p_after_name is null or p_after_distance is not null then
    raise exception 'Curseur invalide.' using errcode = '22023';
  end if;

  -- Motif « contient », caractères spéciaux de LIKE neutralisés (le texte de l'utilisateur n'est jamais un motif). Le texte est normalisé
  -- comme l'index et la vue (minuscules, sans accents) par la MÊME fonction : private.search_normalize.
  -- Les trois remplacements, dans l'ordre : la barre oblique inverse d'abord (sinon on doublerait celles qu'on vient d'ajouter), puis « % » et « _ ».
  if v_query is not null then
    v_name_pattern := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
      private.search_normalize(v_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  if v_neighborhood is not null then
    v_neighborhood_pattern := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
      private.search_normalize(v_neighborhood), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  -- Distance exacte de la dernière ligne vue, relue par son identifiant (la distance du curseur a perdu sa précision dans le JSON).
  if v_origin is not null and p_after_id is not null then
    select (r.location operator(extensions.<->) v_origin) into v_exact
    from private.searchable_restaurants as r where r.id = p_after_id;
    v_after_distance := coalesce(v_exact, p_after_distance);
  end if;

  if v_origin is not null then
    return query
    with a as materialized (
      -- Temps A : les v_scan plus proches (la barrière LIMIT empêche le planificateur de réordonner), puis les filtres.
      select s.id, s.slug, s.name, s.phone_country_code, s.phone_number, s.distance
      from (
        select r.id, r.slug, r.name, r.name_search, r.neighborhood_search, r.phone_country_code, r.phone_number,
               r.country_id, r.region_id, r.department_id, r.arrondissement_id, r.commune_id, r.locality_id,
               (r.location operator(extensions.<->) v_origin) as distance
        from private.searchable_restaurants as r
        where p_after_id is null
           or ((r.location operator(extensions.<->) v_origin), r.id) > (v_after_distance, p_after_id)
        order by (r.location operator(extensions.<->) v_origin), r.id
        limit v_scan
      ) as s
      where (p_country_id is null or s.country_id = p_country_id)
        and (p_area_id is null
             or s.region_id = p_area_id or s.department_id = p_area_id or s.arrondissement_id = p_area_id
             or s.commune_id = p_area_id or s.locality_id = p_area_id)
        and (v_name_pattern is null or s.name_search like v_name_pattern escape '\')
        and (v_neighborhood_pattern is null or s.neighborhood_search like v_neighborhood_pattern escape '\')
      order by s.distance, s.id
      limit v_limit
    ),
    b_matches as materialized (
      -- Temps B (seulement si la page du temps A n'est pas pleine) : les correspondances d'abord, par l'index de la zone ou des
      -- trigrammes (« materialized » : le planificateur ne peut pas les remplacer par un parcours des plus proches avec filtre,
      -- qui, pour un pays ou un nom absent des environs, lirait des centaines de milliers de lignes : mesuré à plus de six secondes).
      select r.id, r.slug, r.name, r.phone_country_code, r.phone_number,
             (r.location operator(extensions.<->) v_origin) as distance
      from private.searchable_restaurants as r
      where (select count(*) from a) < v_limit
        and (p_country_id is null or r.country_id = p_country_id)
        and (p_area_id is null
             or r.region_id = p_area_id or r.department_id = p_area_id or r.arrondissement_id = p_area_id
             or r.commune_id = p_area_id or r.locality_id = p_area_id)
        and (v_name_pattern is null or r.name_search like v_name_pattern escape '\')
        and (v_neighborhood_pattern is null or r.neighborhood_search like v_neighborhood_pattern escape '\')
        and (p_after_id is null
             or ((r.location operator(extensions.<->) v_origin), r.id) > (v_after_distance, p_after_id))
    ),
    b as (
      -- ... puis le tri par distance de ces seules correspondances.
      select m.id, m.slug, m.name, m.phone_country_code, m.phone_number, m.distance
      from b_matches as m
      order by m.distance, m.id
      limit v_limit
    ),
    page as (
      select a.id, a.slug, a.name, a.phone_country_code, a.phone_number, a.distance
      from a where (select count(*) from a) >= v_limit
      union all
      select b.id, b.slug, b.name, b.phone_country_code, b.phone_number, b.distance from b
    )
    select pg.id, pg.slug, pg.name, ph.thumbnail_path, pg.distance, pg.phone_country_code, pg.phone_number
    from page as pg
    left join private.searchable_primary_photos as ph on ph.restaurant_id = pg.id
    order by pg.distance, pg.id;
  else
    return query
    with page as (
      select r.id, r.slug, r.name, r.phone_country_code, r.phone_number
      from private.searchable_restaurants as r
      where (p_country_id is null or r.country_id = p_country_id)
        and (p_area_id is null
             or r.region_id = p_area_id or r.department_id = p_area_id or r.arrondissement_id = p_area_id
             or r.commune_id = p_area_id or r.locality_id = p_area_id)
        and (v_name_pattern is null or r.name_search like v_name_pattern escape '\')
        and (v_neighborhood_pattern is null or r.neighborhood_search like v_neighborhood_pattern escape '\')
        and (p_after_id is null or (r.name, r.id) > (p_after_name, p_after_id))
      order by r.name, r.id
      limit v_limit
    )
    -- Sans point de départ, aucune distance : la colonne reste nulle.
    select pg.id, pg.slug, pg.name, ph.thumbnail_path, null::double precision, pg.phone_country_code, pg.phone_number
    from page as pg
    left join private.searchable_primary_photos as ph on ph.restaurant_id = pg.id
    order by pg.name, pg.id;
  end if;
end;
$$;

comment on function public.search_restaurants(text, uuid, uuid, text, double precision, double precision, integer, double precision, text, uuid) is
  'Recherche des restaurants éligibles par nom (sans accent ni majuscule), pays, zone et quartier, avec une zone ou une position obligatoire ; triée par distance si un point est fourni, sinon par nom. Même format et même plafond de dix que search_nearby_restaurants.';

revoke all on function public.search_restaurants(text, uuid, uuid, text, double precision, double precision, integer, double precision, text, uuid) from public;
grant execute on function public.search_restaurants(text, uuid, uuid, text, double precision, double precision, integer, double precision, text, uuid) to anon, authenticated;
