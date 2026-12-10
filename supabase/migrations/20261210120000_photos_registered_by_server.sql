-- Photos enregistrées par le serveur seulement (campagne d'attaque du 5 décembre 2026, deuxième vague, constat F7,
-- docs/security/rapport-attaque-2026-12-05.md).
--
-- Défaut corrigé : un restaurateur pouvait déposer un fichier directement dans le stockage (le service ne contrôle que
-- le type annoncé), puis écrire LUI-MÊME la ligne de la photo (droit d'insertion sur « restaurant_photos », droits sur
-- les colonnes « photo_path » et « thumbnail_path » de « restaurant_menus »). Il publiait ainsi un fichier que le
-- serveur n'avait jamais relu : position GPS conservée dans l'image, contenu déguisé, poids ou dimensions hors règle.
--
-- Désormais :
--  * le propriétaire n'écrit plus ces colonnes (ni création d'une photo, ni chemin de la photo d'un menu) ;
--  * le serveur de l'application, après avoir relu le fichier (type réel, poids, dimensions), les enregistre par deux
--    fonctions RÉSERVÉES À LA CLÉ DE SERVICE. Chacune revérifie dans la base : le propriétaire et l'état du restaurant
--    (mêmes règles que « private.can_edit_restaurant », mais pour l'acteur transmis), l'existence du fichier, son
--    IDENTITÉ (l'identifiant de l'objet relu par le serveur : un fichier supprimé puis redéposé sous le même nom entre
--    la lecture et l'enregistrement est refusé) et son poids ;
--  * un nom de fichier déjà enregistré ne peut plus être redéposé : le contenu relu est celui qui reste publié.
--
-- Ce que le propriétaire garde : lire, supprimer, régler l'ordre, la photo principale et le texte alternatif.

-- =========================================================================================================
-- 1. Retrait des droits d'écriture directe
-- =========================================================================================================

-- Le retrait au niveau de la table retire aussi les droits par colonne accordés avant (y compris « thumbnail_path »).
revoke insert on public.restaurant_photos from authenticated;
-- Sans droit d'insertion, la politique d'insertion n'a plus d'objet : la supprimer garde la table cohérente (« sans
-- politique, l'accès est refusé ») et le contrôle de posture (« chaque politique d'écriture correspond à un privilège »).
drop policy restaurant_photos_insert_owner on public.restaurant_photos;

revoke insert (photo_path, thumbnail_path), update (photo_path, thumbnail_path)
  on public.restaurant_menus from authenticated;

-- =========================================================================================================
-- 2. Contrôles internes (schéma « private », jamais exposé par l'API)
-- =========================================================================================================

-- Le restaurant appartient-il à cet acteur, et peut-il encore être modifié ? Même règle que
-- « private.can_edit_restaurant » (compte actif, restaurant ni suspendu ni archivé), mais pour l'acteur transmis par le
-- serveur : la clé de service n'a pas d'identité (« auth.uid() » est vide). Verrouille la ligne du restaurant : les
-- enregistrements simultanés d'un même restaurant se suivent (position, photo principale, limite de huit).
create or replace function private.assert_owner_can_edit(p_actor uuid, p_restaurant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.restaurants as r
  join public.profiles as pr on pr.id = r.owner_id and pr.is_active
  where r.id = p_restaurant_id
    and r.owner_id = p_actor
    and r.status not in ('suspended', 'archived')
  for update of r;

  if not found then
    raise exception 'Restaurant introuvable ou non modifiable' using errcode = '42501';
  end if;
end;
$$;

comment on function private.assert_owner_can_edit(uuid, uuid) is
  'Refuse (42501) si l''acteur n''est pas propriétaire actif d''un restaurant ni suspendu ni archivé ; verrouille le restaurant.';

-- Le fichier relu par le serveur est-il toujours CELUI-LÀ ? Même espace, même nom, même identifiant d'objet et, si le
-- poids est donné, même poids. Un fichier absent, remplacé ou d'un autre poids est refusé (P0002).
create or replace function private.assert_stored_object(
  p_bucket text,
  p_name text,
  p_object_id uuid,
  p_size bigint default null
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_name is null or p_object_id is null or not exists (
    select 1
    from storage.objects as o
    where o.bucket_id = p_bucket
      and o.name = p_name
      and o.id = p_object_id
      and (p_size is null or (o.metadata ->> 'size')::bigint = p_size)
  ) then
    raise exception 'Fichier absent ou remplacé' using errcode = 'P0002';
  end if;
end;
$$;

comment on function private.assert_stored_object(text, text, uuid, bigint) is
  'Refuse (P0002) si le fichier n''existe pas sous ce nom avec cet identifiant d''objet (et ce poids, s''il est donné).';

revoke all on function private.assert_owner_can_edit(uuid, uuid) from public;
revoke all on function private.assert_stored_object(text, text, uuid, bigint) from public;

-- =========================================================================================================
-- 3. Enregistrement d'une photo de restaurant
-- =========================================================================================================

-- Le serveur a relu les deux fichiers (type réel, poids, dimensions) et transmet l'identifiant d'objet de chacun. La
-- position (dernière + 1) et la photo principale (la première) sont calculées ICI, sous le verrou du restaurant : le
-- navigateur n'en décide pas. Les règles de chemin, la limite de huit photos et l'unicité de la photo principale sont
-- celles de la table (contraintes et déclencheur), qui lèvent « 23514 » ou « 23505 ».
-- Retourne l'identifiant de la photo.
create or replace function public.register_restaurant_photo(
  p_actor uuid,
  p_restaurant_id uuid,
  p_storage_path text,
  p_storage_object_id uuid,
  p_thumbnail_path text,
  p_thumbnail_object_id uuid,
  p_alt_text text,
  p_content_type text,
  p_width integer,
  p_height integer,
  p_byte_size integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_position integer;
  v_primary boolean;
  v_id uuid;
begin
  perform private.assert_owner_can_edit(p_actor, p_restaurant_id);
  perform private.assert_stored_object('restaurant-photos', p_storage_path, p_storage_object_id, p_byte_size);
  perform private.assert_stored_object('restaurant-photos', p_thumbnail_path, p_thumbnail_object_id);

  select coalesce(max(p.position) + 1, 0), not coalesce(bool_or(p.is_primary), false)
  into v_position, v_primary
  from public.restaurant_photos as p
  where p.restaurant_id = p_restaurant_id;

  insert into public.restaurant_photos (
    restaurant_id, storage_path, thumbnail_path, position, is_primary, alt_text, content_type, width, height, byte_size
  )
  values (
    p_restaurant_id, p_storage_path, p_thumbnail_path, v_position, v_primary, p_alt_text, p_content_type,
    p_width, p_height, p_byte_size
  )
  returning id into v_id;

  return v_id;
end;
$$;

comment on function public.register_restaurant_photo(uuid, uuid, text, uuid, text, uuid, text, text, integer, integer, integer) is
  'Enregistre la photo d''un restaurant après relecture du fichier par le serveur. Réservée à service_role.';

-- =========================================================================================================
-- 4. Photo d'un menu (pose, remplacement ou retrait)
-- =========================================================================================================

-- Les deux chemins sont donnés ensemble (photo et miniature) ou retirés ensemble (les deux « null »). Le menu doit
-- appartenir au restaurant désigné.
create or replace function public.set_menu_photo(
  p_actor uuid,
  p_restaurant_id uuid,
  p_menu_id uuid,
  p_photo_path text default null,
  p_photo_object_id uuid default null,
  p_thumbnail_path text default null,
  p_thumbnail_object_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (p_photo_path is null) <> (p_thumbnail_path is null) then
    raise exception 'La photo et sa miniature vont ensemble' using errcode = '22023';
  end if;

  perform private.assert_owner_can_edit(p_actor, p_restaurant_id);

  perform 1
  from public.restaurant_menus as m
  where m.id = p_menu_id and m.restaurant_id = p_restaurant_id
  for update;
  if not found then
    raise exception 'Menu introuvable' using errcode = '42501';
  end if;

  if p_photo_path is not null then
    perform private.assert_stored_object('menu-photos', p_photo_path, p_photo_object_id);
    perform private.assert_stored_object('menu-photos', p_thumbnail_path, p_thumbnail_object_id);
  end if;

  update public.restaurant_menus
  set photo_path = p_photo_path, thumbnail_path = p_thumbnail_path
  where id = p_menu_id;
end;
$$;

comment on function public.set_menu_photo(uuid, uuid, uuid, text, uuid, text, uuid) is
  'Pose, remplace ou retire (deux « null ») la photo d''un menu après relecture du fichier par le serveur. Réservée à service_role.';

-- Aucun client n'exécute ces fonctions : ni PUBLIC, ni anon, ni authenticated. Seule la clé de service, depuis une
-- action serveur qui a contrôlé l'identité et la propriété du restaurant, les appelle.
revoke all on function public.register_restaurant_photo(uuid, uuid, text, uuid, text, uuid, text, text, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.register_restaurant_photo(uuid, uuid, text, uuid, text, uuid, text, text, integer, integer, integer)
  to service_role;

revoke all on function public.set_menu_photo(uuid, uuid, uuid, text, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.set_menu_photo(uuid, uuid, uuid, text, uuid, text, uuid)
  to service_role;

-- =========================================================================================================
-- 5. Un nom enregistré ne se redépose plus
-- =========================================================================================================

-- Sans cela, le propriétaire supprimerait un fichier enregistré (il en a le droit) puis déposerait un autre contenu
-- sous le même nom : la ligne de la photo, restée en place, publierait un fichier que le serveur n'a pas relu. Les
-- noms sont des identifiants tirés au hasard : l'envoi normal ne rencontre jamais un nom déjà enregistré. Le
-- déclencheur s'applique aussi à l'envoi avec écrasement, qui passe par une insertion, et au renommage d'un fichier
-- (aucune politique ne le permet aujourd'hui au propriétaire : protection en profondeur).
create or replace function private.refuse_registered_file_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Mise à jour qui ne change ni l'espace ni le nom : rien à contrôler.
  if tg_op = 'UPDATE' and new.bucket_id is not distinct from old.bucket_id and new.name is not distinct from old.name then
    return new;
  end if;
  if private.is_registered_file(new.bucket_id, new.name) then
    raise exception 'Ce nom de fichier est déjà enregistré' using errcode = '23505';
  end if;
  return new;
end;
$$;

comment on function private.refuse_registered_file_name() is
  'Refuse (23505) le dépôt d''un fichier sous le nom d''une photo ou d''une miniature déjà enregistrée.';

revoke all on function private.refuse_registered_file_name() from public;

create trigger refuse_registered_file_name
  before insert or update of bucket_id, name on storage.objects
  for each row execute function private.refuse_registered_file_name();
