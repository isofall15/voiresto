-- Stockage de fichiers : seaux « restaurant-photos » et « menu-photos » et leurs politiques (prompt 08,
-- docs/roles-permissions.md section 5.6, docs/security.md menace M5).
--
-- Seaux PRIVÉS : aucune adresse publique permanente. L'accès passe par les politiques ci-dessous, qui ouvrent
-- la lecture aux visiteurs pour les images des restaurants ÉLIGIBLES seulement (adresses signées ou en-tête
-- d'autorisation de l'API Storage). Un restaurant suspendu, inactif ou échu perd donc ses images publiques sans
-- action supplémentaire.
--
-- Limites au niveau du seau (appliquées par l'API Storage avant toute politique) : 5 Mio par fichier, types
-- JPEG, PNG et WebP uniquement (SVG refusé : il peut contenir du code). Le serveur contrôle en plus la
-- signature réelle du fichier et ré-encode en WebP (docs/security.md, M5).
--
-- Chemins imposés : « {restaurant_id}/{uuid}.{webp|jpg|png} ». Les noms sont générés par le serveur ; la
-- politique d'envoi n'accepte QUE ce format, donc ni nom choisi librement, ni sous-dossier, ni parcours de
-- répertoires. Aucun fichier n'est jamais modifié sur place (pas de politique UPDATE) : une image se remplace en
-- envoyant un nouveau fichier et en supprimant l'ancien.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('restaurant-photos', 'restaurant-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('menu-photos', 'menu-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Lecture, visiteur : uniquement les images des restaurants éligibles.
create policy storage_photos_select_public on storage.objects
  for select to anon
  using (
    bucket_id in ('restaurant-photos', 'menu-photos')
    and private.is_restaurant_eligible(private.storage_restaurant_id(name))
  );

-- Lecture, compte connecté : images éligibles, images de SES restaurants (tous statuts), ou images que sa
-- permission de lecture ou de modération ouvre (restaurants:* pour les photos, menus:* pour les menus : qui peut
-- supprimer une image doit pouvoir la voir).
create policy storage_photos_select_authenticated on storage.objects
  for select to authenticated
  using (
    bucket_id in ('restaurant-photos', 'menu-photos')
    and (
      private.is_restaurant_eligible(private.storage_restaurant_id(name))
      or private.is_restaurant_owner(private.storage_restaurant_id(name))
      or (bucket_id = 'restaurant-photos'
          and (select private.has_any_permission(array['restaurants:read_all', 'restaurants:moderate'])))
      or (bucket_id = 'menu-photos'
          and (select private.has_any_permission(array['menus:read_all', 'menus:moderate'])))
    )
  );

-- Envoi : uniquement dans le dossier d'un restaurant que l'on peut modifier, avec un nom au format imposé.
create policy storage_photos_insert_owner on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('restaurant-photos', 'menu-photos')
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
    and private.can_edit_restaurant(private.storage_restaurant_id(name))
  );

-- Suppression : le propriétaire d'un restaurant modifiable, ou un administrateur qui modère les photos ou les
-- menus.
create policy storage_photos_delete_owner_or_moderator on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('restaurant-photos', 'menu-photos')
    and (
      private.can_edit_restaurant(private.storage_restaurant_id(name))
      or (bucket_id = 'restaurant-photos' and (select private.has_permission('restaurants:moderate')))
      or (bucket_id = 'menu-photos' and (select private.has_permission('menus:moderate')))
    )
  );
