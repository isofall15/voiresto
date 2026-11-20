-- Fonctions d'aide à l'autorisation (prompt 08) : has_role, has_permission, is_admin, is_restaurant_owner et
-- leurs compléments. Elles sont appelées par les politiques RLS (migrations suivantes) et par les déclencheurs
-- de contrôle ; aucune n'est appelable par l'API (le schéma « private » n'est pas exposé).
--
-- Principes (docs/roles-permissions.md, section 2) :
--   - les autorisations viennent UNIQUEMENT des tables user_roles, role_permissions et user_permissions, jamais du
--     jeton de session ni des métadonnées modifiables par l'utilisateur ; une révocation prend effet à la requête
--     suivante ;
--   - SECURITY DEFINER avec « search_path » vide et schémas qualifiés : la fonction lit les tables d'autorisation
--     sans que l'appelant ait besoin d'un droit sur elles (et sans récursion de la RLS) ;
--   - EXECUTE n'est accordé qu'aux rôles qui en ont besoin : jamais à PUBLIC ;
--   - un compte suspendu (profiles.is_active = false) n'a plus aucun rôle ni aucune permission : une suspension
--     prend effet immédiatement, sans attendre l'expiration du jeton de session.
--
-- Chaque fonction est STABLE : la valeur est constante pendant une instruction. Les politiques l'appellent dans
-- une sous-requête « (select ...) » lorsqu'elle ne dépend pas de la ligne : le moteur ne l'évalue alors qu'une
-- fois par instruction.

-- Le schéma « private » n'est pas exposé par l'API (supabase/config.toml, [api] schemas). Les rôles de l'API
-- doivent pouvoir le « traverser » pour que les politiques appellent les fonctions ci-dessous ; l'accès à chaque
-- objet reste un droit distinct (EXECUTE ou SELECT accordé un par un).
grant usage on schema private to anon, authenticated;

-- Le compte de l'appelant existe-t-il et est-il actif ?
create or replace function private.is_active_account()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_active from public.profiles as p where p.id = (select auth.uid())),
    false
  );
$$;

comment on function private.is_active_account() is
  'Vrai si l''appelant est authentifié et son profil est actif.';

-- L'appelant détient-il ce rôle (et son compte est-il actif) ?
create or replace function private.has_role(p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles as r
    join public.profiles as p on p.id = r.user_id and p.is_active
    where r.user_id = (select auth.uid())
      and r.role = p_role
  );
$$;

comment on function private.has_role(public.app_role) is
  'Vrai si l''appelant détient ce rôle et que son compte est actif. Lit user_roles, jamais le jeton.';

-- L'appelant détient-il cette permission ?
--   - d'office, par l'un de ses rôles (role_permissions : toutes les permissions pour le superadministrateur) ;
--   - individuellement (user_permissions), mais SEULEMENT s'il est administrateur : une permission individuelle
--     oubliée sur un compte qui n'est plus administrateur n'a aucun effet.
-- Une permission inconnue n'est détenue par personne.
create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles as r
    join public.profiles as p on p.id = r.user_id and p.is_active
    where r.user_id = (select auth.uid())
      and (
        exists (
          select 1 from public.role_permissions as rp
          where rp.role = r.role and rp.permission_code = p_permission
        )
        or (
          r.role = 'admin'
          and exists (
            select 1 from public.user_permissions as up
            where up.user_id = r.user_id and up.permission_code = p_permission
          )
        )
      )
  );
$$;

comment on function private.has_permission(text) is
  'Vrai si l''appelant détient la permission (d''office par un rôle, ou individuellement s''il est administrateur) et que son compte est actif.';

-- L'appelant détient-il l'une de ces permissions ?
create or replace function private.has_any_permission(p_permissions text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from pg_catalog.unnest(p_permissions) as wanted (code)
    where private.has_permission(wanted.code)
  );
$$;

comment on function private.has_any_permission(text[]) is
  'Vrai si l''appelant détient au moins une des permissions listées.';

-- L'appelant est-il administrateur ou superadministrateur (compte actif) ? Cela n'accorde AUCUN droit en soi :
-- chaque accès exige la permission correspondante (has_permission).
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('admin') or private.has_role('superadmin');
$$;

comment on function private.is_admin() is
  'Vrai pour un administrateur ou un superadministrateur actif. Ne donne aucun droit : voir has_permission.';

-- L'appelant est-il le propriétaire de ce restaurant ? La propriété se lit dans restaurants.owner_id, à partir de
-- l'identité authentifiée, jamais d'une valeur fournie par le client.
create or replace function private.is_restaurant_owner(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.restaurants as r
    where r.id = p_restaurant_id
      and r.owner_id = (select auth.uid())
  );
$$;

comment on function private.is_restaurant_owner(uuid) is
  'Vrai si l''appelant est le propriétaire du restaurant (restaurants.owner_id).';

-- L'appelant peut-il MODIFIER ce restaurant et ses contenus ? Propriétaire, compte actif, restaurant ni suspendu
-- ni archivé : un restaurant suspendu par la modération ne peut pas être remanié par son propriétaire (il reste
-- lisible). Les administrateurs agissent par leurs propres permissions, pas par cette fonction.
create or replace function private.can_edit_restaurant(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_account()
    and exists (
      select 1
      from public.restaurants as r
      where r.id = p_restaurant_id
        and r.owner_id = (select auth.uid())
        and r.status not in ('suspended', 'archived')
    );
$$;

comment on function private.can_edit_restaurant(uuid) is
  'Vrai si l''appelant est propriétaire actif d''un restaurant ni suspendu ni archivé.';

-- L'appelant est-il propriétaire du restaurant auquel ce paiement est rattaché ?
create or replace function private.is_payment_owner(p_payment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.payments as pay
    join public.restaurants as r on r.id = pay.restaurant_id
    where pay.id = p_payment_id
      and r.owner_id = (select auth.uid())
  );
$$;

comment on function private.is_payment_owner(uuid) is
  'Vrai si l''appelant est propriétaire du restaurant du paiement.';

-- Un restaurant est-il visible du public ? Restaurant actif ET abonnement actif ET non échu dans le temps. La
-- date d'expiration est contrôlée à chaque appel : si la tâche planifiée a du retard, un restaurant échu n'est
-- jamais servi (docs/architecture.md, ADR-003). Utilisée par les politiques du stockage ; les vues publiques
-- (migration suivante) appliquent le même critère.
create or replace function private.is_restaurant_eligible(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.restaurants as r
    join public.subscriptions as s on s.restaurant_id = r.id
    where r.id = p_restaurant_id
      and r.is_publicly_visible
      and r.status = 'active'
      and s.status = 'active'
      and s.expires_at > pg_catalog.now()
  );
$$;

comment on function private.is_restaurant_eligible(uuid) is
  'Vrai si le restaurant est visible du public : actif, abonnement actif et non échu.';

-- Identifiant du restaurant désigné par le premier dossier d'un chemin de stockage « {restaurant_id}/... ».
-- Nul si le chemin ne commence pas par un uuid : aucune erreur de conversion possible. Fonction pure, sans accès
-- aux tables : pas de SECURITY DEFINER.
create or replace function private.storage_restaurant_id(p_name text)
returns uuid
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
      then pg_catalog.split_part(p_name, '/', 1)::uuid
  end;
$$;

comment on function private.storage_restaurant_id(text) is
  'Restaurant désigné par le premier dossier du chemin d''un fichier (nul si le chemin est mal formé).';

-- Fonctions des déclencheurs d'horodatage de l'acteur : l'auteur d'une écriture est l'identité authentifiée, jamais
-- une valeur envoyée par le client. Le nom de la colonne est passé en argument ; la ligne est mise à jour sans SQL
-- dynamique. Les écritures du serveur (clé de service) fournissent elles-mêmes la valeur.
create or replace function private.stamp_actor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    new := pg_catalog.jsonb_populate_record(
      new,
      pg_catalog.jsonb_build_object(tg_argv[0], (select auth.uid()))
    );
  end if;
  return new;
end;
$$;

-- Droits d'exécution : jamais PUBLIC. Seuls les rôles de l'API qui évaluent des politiques en ont besoin.
revoke all on function private.is_active_account() from public;
revoke all on function private.has_role(public.app_role) from public;
revoke all on function private.has_permission(text) from public;
revoke all on function private.has_any_permission(text[]) from public;
revoke all on function private.is_admin() from public;
revoke all on function private.is_restaurant_owner(uuid) from public;
revoke all on function private.can_edit_restaurant(uuid) from public;
revoke all on function private.is_payment_owner(uuid) from public;
revoke all on function private.is_restaurant_eligible(uuid) from public;
revoke all on function private.storage_restaurant_id(text) from public;
revoke all on function private.stamp_actor() from public;

-- Les politiques réservées aux comptes connectés appellent les fonctions d'identité.
grant execute on function private.is_active_account() to authenticated;
grant execute on function private.has_role(public.app_role) to authenticated;
grant execute on function private.has_permission(text) to authenticated;
grant execute on function private.has_any_permission(text[]) to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_restaurant_owner(uuid) to authenticated;
grant execute on function private.can_edit_restaurant(uuid) to authenticated;
grant execute on function private.is_payment_owner(uuid) to authenticated;
-- L'éligibilité et l'analyse d'un chemin servent aussi aux visiteurs (lecture des photos publiques).
grant execute on function private.is_restaurant_eligible(uuid) to anon, authenticated;
grant execute on function private.storage_restaurant_id(text) to anon, authenticated;

-- Les trois fonctions de protection des rôles et permissions (phase 6) lisaient des tables avec les droits de
-- l'appelant. Elles deviennent SECURITY DEFINER : leur contrôle ne dépend plus des droits de lecture du rôle qui
-- écrit (un superadministrateur passe désormais par l'API). Comportement inchangé pour le reste.
alter function private.protect_reserved_role_permission() security definer;
alter function private.protect_reserved_user_permission() security definer;
alter function private.protect_last_superadmin() security definer;
