-- Administration de la plateforme (prompt 22, première partie) : paramètres, tarifs, moyens de paiement, langues,
-- géographie et images des publicités.
--
-- Principe : ces référentiels restent écrits DIRECTEMENT par l'API avec le client de l'administrateur (les politiques RLS
-- décident), et CHAQUE écriture d'un compte connecté est consignée au journal par un déclencheur : aucun chemin, ni l'interface
-- ni un appel direct, n'évite le journal.

-- =========================================================================================================
-- 1. Journal des modifications faites par un compte connecté
-- =========================================================================================================

-- Rien n'est consigné pour les migrations, les données de départ, les imports et le serveur (aucun compte connecté).
-- Argument : le nom de la ressource au journal (« country », « advertisement »...).
create or replace function private.audit_reference_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_hidden text[] := array['created_at', 'updated_at', 'centroid'];
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
begin
  if v_actor is null then
    return null;
  end if;
  if tg_op <> 'INSERT' then
    v_old := pg_catalog.to_jsonb(old) - v_hidden;
  end if;
  if tg_op <> 'DELETE' then
    v_new := pg_catalog.to_jsonb(new) - v_hidden;
  end if;
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;
  v_row := coalesce(v_new, v_old);

  insert into public.audit_logs (actor_id, actor_role, action, resource_type, resource_id, outcome, before_state, after_state)
  values (
    v_actor,
    private.audit_actor_role(),
    tg_argv[0] || case tg_op when 'INSERT' then '.create' when 'UPDATE' then '.update' else '.delete' end,
    tg_argv[0],
    -- Un moyen de paiement n'a pas d'identifiant propre : c'est celui de son pays. Un paramètre ou une devise n'en ont pas.
    coalesce(v_row ->> 'id', v_row ->> 'country_id')::uuid,
    'success',
    v_old,
    v_new
  );
  return null;
end;
$$;

revoke all on function private.audit_reference_change() from public;

create trigger countries_z_audit after insert or update or delete on public.countries
  for each row execute function private.audit_reference_change('country');
create trigger currencies_z_audit after insert or update or delete on public.currencies
  for each row execute function private.audit_reference_change('currency');
create trigger country_admin_levels_z_audit after insert or update or delete on public.country_admin_levels
  for each row execute function private.audit_reference_change('admin_level');
create trigger administrative_regions_z_audit after insert or update or delete on public.administrative_regions
  for each row execute function private.audit_reference_change('subdivision');
create trigger country_payment_methods_z_audit after insert or update or delete on public.country_payment_methods
  for each row execute function private.audit_reference_change('payment_method');
create trigger pricing_plans_z_audit after insert or update on public.pricing_plans
  for each row execute function private.audit_reference_change('pricing_plan');
create trigger advertisements_z_audit after insert or update or delete on public.advertisements
  for each row execute function private.audit_reference_change('advertisement');
create trigger platform_settings_z_audit after insert or update or delete on public.platform_settings
  for each row execute function private.audit_reference_change('platform_setting');

-- =========================================================================================================
-- 2. Paramètres de la plateforme : valeurs contrôlées par la base
-- =========================================================================================================

-- Les paramètres que l'application LIT ont un type, des bornes et une sensibilité fixés ici : aucun chemin ne peut écrire une
-- valeur qui casserait la recherche, les rappels, la limite de photos ou les langues. Les autres clés restent libres.
-- Aucune ligne n'est créée : en l'absence d'un paramètre, sa valeur par défaut s'applique.
create or replace function private.validate_platform_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_valid boolean := true;
begin
  case new.key
    when 'sponsored.radius_km' then
      v_valid := new.is_sensitive and case
        when pg_catalog.jsonb_typeof(new.value) = 'number' and (new.value #>> '{}') ~ '^[0-9]{1,3}$'
          then (new.value #>> '{}')::integer between 1 and 100
        else false end;
    when 'photos.max_per_restaurant' then
      -- Huit au plus : le poids des pages publiques est calculé pour huit photos.
      v_valid := new.is_sensitive and case
        when pg_catalog.jsonb_typeof(new.value) = 'number' and (new.value #>> '{}') ~ '^[0-9]$'
          then (new.value #>> '{}')::integer between 1 and 8
        else false end;
    when 'reminders.days_before' then
      v_valid := new.is_sensitive and case
        when pg_catalog.jsonb_typeof(new.value) = 'array' and pg_catalog.jsonb_array_length(new.value) between 1 and 3
          then not exists (
                 select 1 from pg_catalog.jsonb_array_elements(new.value) as e (item)
                 where case
                   when pg_catalog.jsonb_typeof(e.item) = 'number' and (e.item #>> '{}') ~ '^[0-9]{1,2}$'
                     then (e.item #>> '{}')::integer not between 1 and 30
                   else true end)
               and (select pg_catalog.count(distinct e.item) from pg_catalog.jsonb_array_elements(new.value) as e (item))
                   = pg_catalog.jsonb_array_length(new.value)
        else false end;
    when 'languages.disabled' then
      -- Le français est la langue par défaut et de repli : il ne se désactive jamais.
      v_valid := not new.is_sensitive and case
        when pg_catalog.jsonb_typeof(new.value) = 'array'
          then new.value <@ '["en", "es", "pt", "ar"]'::jsonb and pg_catalog.jsonb_array_length(new.value) <= 4
        else false end;
    else
      v_valid := true;
  end case;

  if not v_valid then
    raise exception 'Valeur de paramètre invalide.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.validate_platform_setting() from public;

create trigger platform_settings_b_validate
  before insert or update on public.platform_settings
  for each row execute function private.validate_platform_setting();

-- Ce que le site public a besoin de savoir (aucun autre paramètre n'est lisible par un visiteur).
create view private.public_settings as
select
  coalesce((select s.value from public.platform_settings as s where s.key = 'languages.disabled'), '[]'::jsonb)
    as disabled_locales,
  coalesce((select (s.value #>> '{}')::integer from public.platform_settings as s where s.key = 'photos.max_per_restaurant'), 8)
    as max_photos;

grant select on private.public_settings to anon, authenticated;

create or replace function public.platform_public_settings()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.to_jsonb(s) from private.public_settings as s;
$$;

comment on function public.platform_public_settings() is
  'Les seuls paramètres publics : langues désactivées et nombre de photos au plus par restaurant.';

revoke all on function public.platform_public_settings() from public;
grant execute on function public.platform_public_settings() to anon, authenticated;

-- Nombre de photos au plus : paramètre de la plateforme (huit par défaut, huit au plus).
create or replace function private.enforce_photo_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_limit integer;
begin
  perform 1
  from public.restaurants as r
  where r.id = new.restaurant_id
  for update;

  select s.max_photos into v_limit from private.public_settings as s;

  select pg_catalog.count(*) into v_count
  from public.restaurant_photos as p
  where p.restaurant_id = new.restaurant_id;

  if v_count >= v_limit then
    raise exception 'Limite atteinte : % photos au plus par restaurant.', v_limit
      using errcode = '23514', hint = 'Supprimer une photo avant d''en ajouter une autre.';
  end if;
  return new;
end;
$$;

-- =========================================================================================================
-- 3. Rappels avant expiration : les jours viennent du paramètre « reminders.days_before » (7, 3 et 1 par défaut)
-- =========================================================================================================

create or replace function public.enqueue_expiry_reminders(p_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_days integer[];
  v_longest integer;
  v_candidates integer;
  v_created integer;
begin
  if p_limit is null or p_limit not between 1 and 5000 then
    raise exception 'Taille de lot hors limites (1 à 5000).' using errcode = '22023';
  end if;

  select pg_catalog.array_agg((e.item #>> '{}')::integer order by (e.item #>> '{}')::integer) into v_days
  from public.platform_settings as s
  cross join lateral pg_catalog.jsonb_array_elements(s.value) as e (item)
  where s.key = 'reminders.days_before';
  v_days := coalesce(v_days, array[1, 3, 7]);
  v_longest := v_days[pg_catalog.array_upper(v_days, 1)];

  with due as (
    select s.id as subscription_id, s.expires_at, r.id as restaurant_id, r.owner_id,
           (select pg_catalog.min(d.day)
            from pg_catalog.unnest(v_days) as d (day)
            where s.expires_at <= v_now + pg_catalog.make_interval(days => d.day)) as days
    from public.subscriptions as s
    join public.restaurants as r on r.id = s.restaurant_id
    where s.status = 'active'
      and r.status = 'active'
      and s.expires_at > v_now
      and s.expires_at <= v_now + pg_catalog.make_interval(days => v_longest)
  ),
  keyed as (
    select due.*,
           'expiring:' || due.subscription_id::text || ':' || floor(extract(epoch from due.expires_at))::bigint::text
             || ':d' || due.days::text as base_key
    from due
  ),
  todo as (
    select k.*
    from keyed as k
    where not exists (
      select 1 from public.notifications as n where n.dedupe_key = k.base_key || ':in_app'
    )
    order by k.expires_at, k.subscription_id
    limit p_limit
  ),
  inserted as (
    insert into public.notifications (user_id, restaurant_id, type, channel, payload, locale, dedupe_key)
    select t.owner_id, t.restaurant_id, 'subscription_expiring', c.channel,
           pg_catalog.jsonb_build_object('days', t.days, 'expires_at', t.expires_at), p.preferred_locale,
           t.base_key || ':' || c.channel::text
    from todo as t
    join public.profiles as p on p.id = t.owner_id
    cross join (values ('in_app'::public.notification_channel), ('email'::public.notification_channel)) as c (channel)
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select (select count(*) from todo), (select count(*) from inserted) into v_candidates, v_created;

  return pg_catalog.jsonb_build_object('candidates', v_candidates, 'created', v_created);
end;
$$;

comment on function public.enqueue_expiry_reminders(integer) is
  'Crée les rappels avant expiration (jours du paramètre « reminders.days_before », un seul par abonnement, échéance et seuil). Réservée à service_role.';

-- =========================================================================================================
-- 4. Moyens de paiement par pays : permission dédiée « pricing:manage » (comme les tarifs)
-- =========================================================================================================

-- Les noms des politiques datent de la phase 8 ; seule leur condition change.
alter policy country_payment_methods_insert_geography on public.country_payment_methods
  with check ((select private.has_permission('pricing:manage')));
alter policy country_payment_methods_update_geography on public.country_payment_methods
  using ((select private.has_permission('pricing:manage')))
  with check ((select private.has_permission('pricing:manage')));
alter policy country_payment_methods_delete_geography on public.country_payment_methods
  using ((select private.has_permission('pricing:manage')));

-- =========================================================================================================
-- 5. Nouvelle version d'un tarif : clôture de la précédente et création dans UNE transaction
-- =========================================================================================================

-- SECURITY INVOKER : les politiques de « pricing_plans » décident (« pricing:manage »). Une version n'est jamais modifiée :
-- la précédente est seulement close à la date d'effet de la nouvelle, qui n'est jamais dans le passé. Les abonnements et les
-- paiements gardent le montant qu'ils ont recopié.
create or replace function public.admin_create_price_version(
  p_plan_code text,
  p_currency_code text,
  p_amount_minor bigint,
  p_effective_from timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_from timestamptz := coalesce(p_effective_from, pg_catalog.clock_timestamp());
  v_id uuid;
begin
  if p_plan_code is null or p_plan_code not in ('restaurant_base', 'restaurant_sponsorship')
     or p_amount_minor is null or p_amount_minor not between 1 and 1000000000000
     or v_from < v_now - interval '5 minutes' or v_from > v_now + interval '2 years' then
    raise exception 'Tarif invalide.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.currencies as c where c.code = p_currency_code) then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'unknown_currency');
  end if;
  -- Une version déjà programmée après cette date empêche d'en insérer une avant elle.
  if exists (
    select 1 from public.pricing_plans as pp
    where pp.plan_code = p_plan_code and pp.currency_code = p_currency_code and pp.period_months = 1
      and pp.is_active and pp.effective_from >= v_from
  ) then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'later_version_exists');
  end if;

  update public.pricing_plans as pp
  set effective_to = v_from
  where pp.plan_code = p_plan_code and pp.currency_code = p_currency_code and pp.period_months = 1
    and pp.is_active and (pp.effective_to is null or pp.effective_to > v_from);

  insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
  values (p_plan_code, p_currency_code, p_amount_minor, 1, v_from, true)
  returning id into v_id;

  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

comment on function public.admin_create_price_version(text, text, bigint, timestamptz) is
  'Clôt la version en vigueur et crée la suivante (jamais rétroactive) ; les politiques exigent « pricing:manage ».';

revoke all on function public.admin_create_price_version(text, text, bigint, timestamptz) from public, anon;
grant execute on function public.admin_create_price_version(text, text, bigint, timestamptz) to authenticated;

-- =========================================================================================================
-- 6. Images des publicités : seau privé
-- =========================================================================================================

-- 512 Kio au plus, WebP ou JPEG (jamais de SVG). Le serveur contrôle en plus la signature réelle et les dimensions.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ad-images', 'ad-images', false, 524288, array['image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Lecture : les images des publicités que l'appelant peut lire. Les politiques de « advertisements » s'appliquent à la
-- sous-requête : un visiteur ne voit donc que l'image d'une publicité active, dans sa période.
create policy storage_ads_select_live on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'ad-images'
    and exists (select 1 from public.advertisements as a where a.image_path = objects.name)
  );

create policy storage_ads_select_manager on storage.objects
  for select to authenticated
  using (bucket_id = 'ad-images' and (select private.has_permission('ads:manage')));

-- Nom généré par le serveur seulement ; aucun fichier n'est modifié sur place.
create policy storage_ads_insert_manager on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ad-images'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$'
    and (select private.has_permission('ads:manage'))
  );

create policy storage_ads_delete_manager on storage.objects
  for delete to authenticated
  using (bucket_id = 'ad-images' and (select private.has_permission('ads:manage')));
