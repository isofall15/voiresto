-- Espace de fichiers des photos : seuls les fichiers enregistrés sont publics, et leur nombre est plafonné
-- (campagne d'attaque du 5 décembre 2026, constat F3, docs/security/rapport-attaque-2026-12-05.md).
--
-- Un restaurateur peut parler directement au service de fichiers, sans passer par l'application, et y déposer dans
-- son propre dossier un fichier que personne n'a contrôlé. Désormais :
--
--  * un visiteur, comme un compte qui n'est ni le propriétaire ni l'administration, ne lit un fichier que s'il est
--    ENREGISTRÉ comme photo ou miniature (d'un restaurant dans « restaurant-photos », d'un menu dans « menu-photos ») ;
--    l'enregistrement relit le fichier (type, poids, dimensions, position) ;
--  * un restaurant ne peut pas dépasser 60 fichiers dans « restaurant-photos » (8 photos et leurs miniatures en
--    occupent 16) ni 240 dans « menu-photos » (60 menus et leurs miniatures en occupent 120). La marge couvre les
--    envois en cours et les envois interrompus. Le plafond est un déclencheur, et non une règle d'accès : une adresse
--    d'envoi obtenue à l'avance ne le contourne pas.
--
-- Correction d'un commentaire de la migration 20261119230600 : le serveur NE ré-encode PAS les images.

create or replace function private.is_registered_file(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_bucket
    when 'restaurant-photos' then exists (
      select 1 from public.restaurant_photos as p
      where p.restaurant_id = private.storage_restaurant_id(p_name)
        and (p.storage_path = p_name or p.thumbnail_path = p_name)
    )
    when 'menu-photos' then exists (
      select 1 from public.restaurant_menus as m
      where m.restaurant_id = private.storage_restaurant_id(p_name)
        and (m.photo_path = p_name or m.thumbnail_path = p_name)
    )
    else false
  end;
$$;

comment on function private.is_registered_file(text, text) is
  'Vrai si le fichier est enregistré comme photo ou miniature, dans l’espace qui lui correspond.';

revoke all on function private.is_registered_file(text, text) from public;
grant execute on function private.is_registered_file(text, text) to anon, authenticated;

-- Seule la condition change : « alter policy » conserve le nom, la table, l'opération et les rôles. Le propriétaire et
-- l'administration gardent leur lecture : l'enregistrement relit le fichier avant de l'accepter.
alter policy storage_photos_select_public on storage.objects
  using (
    bucket_id in ('restaurant-photos', 'menu-photos')
    and private.is_restaurant_eligible(private.storage_restaurant_id(name))
    and private.is_registered_file(bucket_id, name)
    and not private.is_masked_file(name)
  );

alter policy storage_photos_select_authenticated on storage.objects
  using (
    bucket_id in ('restaurant-photos', 'menu-photos')
    and (
      (private.is_restaurant_eligible(private.storage_restaurant_id(name))
        and private.is_registered_file(bucket_id, name)
        and not private.is_masked_file(name))
      or private.is_restaurant_owner(private.storage_restaurant_id(name))
      or (bucket_id = 'restaurant-photos'
          and (select private.has_any_permission(array['restaurants:read_all', 'restaurants:moderate'])))
      or (bucket_id = 'menu-photos'
          and (select private.has_any_permission(array['menus:read_all', 'menus:moderate'])))
    )
  );

create or replace function private.enforce_restaurant_file_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := case new.bucket_id when 'restaurant-photos' then 60 when 'menu-photos' then 240 end;
  v_folder text := split_part(new.name, '/', 1);
begin
  -- Autres espaces : non concernés. Fichier déjà présent : le service réécrit sa ligne, rien ne s'ajoute.
  if v_limit is null or exists (
    select 1 from storage.objects as o where o.bucket_id = new.bucket_id and o.name = new.name
  ) then
    return new;
  end if;

  -- Bornes du dossier (« 0 » suit « / ») : la recherche passe par l'index des noms, même avec beaucoup de fichiers.
  if (
    select count(*) from storage.objects as o
    where o.bucket_id = new.bucket_id
      and o.name collate "C" >= v_folder || '/'
      and o.name collate "C" < v_folder || '0'
  ) >= v_limit then
    raise exception 'Nombre maximal de fichiers atteint pour ce restaurant' using errcode = '23514';
  end if;

  return new;
end;
$$;

comment on function private.enforce_restaurant_file_limit() is
  'Plafond de fichiers par restaurant et par espace (60 photos de restaurant, 240 photos de menu).';

revoke all on function private.enforce_restaurant_file_limit() from public;

create trigger enforce_restaurant_file_limit
  before insert on storage.objects
  for each row execute function private.enforce_restaurant_file_limit();
