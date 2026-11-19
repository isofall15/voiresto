-- Fonctions de la plateforme : publicité, restaurants sponsorisés, notifications, journal d'audit et paramètres.
--
-- But : les tables qui complètent le cœur métier (restaurants, abonnements, paiements) :
--   - advertisements        : espaces publicitaires (cahier, partie 2.3.C), structure minimale ;
--   - sponsored_restaurants : visibilité renforcée temporaire (partie 2.3.B), payée ;
--   - notifications         : messages aux utilisateurs (expiration, paiement, suspension) ;
--   - audit_logs            : journal d'audit EN AJOUT SEUL (jamais d'UPDATE ni de DELETE) ;
--   - platform_settings     : paramètres généraux, modifiables par le superadministrateur.
--
-- Sécurité : RLS activée et forcée sur chaque table, sans politique (prompt 08). Écrits par le serveur seulement :
-- sponsorisations, journal d'audit, création de notifications. Dates en timestamptz (UTC). Aucune donnée
-- personnelle en clair dans les charges utiles JSON et dans le journal d'audit (l'adresse IP est condensée).

-- Publicité.
create table public.advertisements (
  id uuid primary key default gen_random_uuid(),
  advertiser_name text not null,
  -- Titre interne, jamais affiché au public.
  title text not null,
  image_path text,
  -- Adresse de destination : HTTPS uniquement.
  target_url text not null,
  -- Emplacement de la publicité (code défini par l'interface).
  placement_code text not null,
  -- Ciblage facultatif par pays et par langue.
  country_id uuid references public.countries (id) on delete restrict,
  locale text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.advertisement_status not null default 'draft',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint advertisements_advertiser_name_check check (
    advertiser_name = btrim(advertiser_name) and char_length(advertiser_name) between 1 and 120
    and advertiser_name !~ '[<>\x01-\x1f\x7f]'
  ),
  constraint advertisements_title_check check (
    title = btrim(title) and char_length(title) between 1 and 120 and title !~ '[<>\x01-\x1f\x7f]'
  ),
  constraint advertisements_image_path_check check (
    image_path is null or (char_length(image_path) between 1 and 300 and image_path ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]*$' and image_path !~ '\.\.')
  ),
  -- HTTPS uniquement, sans espace ni caractère de balisage (la répétition d'une expression régulière est limitée
  -- à 255 : la longueur est donc contrôlée à part).
  constraint advertisements_target_url_check check (
    target_url ~ '^https://[^[:space:]<>"]+$' and char_length(target_url) <= 2000
  ),
  constraint advertisements_placement_code_check check (placement_code ~ '^[a-z][a-z0-9_]{1,49}$'),
  constraint advertisements_locale_check check (locale is null or locale in ('fr', 'en', 'es', 'pt', 'ar')),
  constraint advertisements_period_check check (ends_at > starts_at)
);

comment on table public.advertisements is 'Espaces publicitaires (structure minimale, détaillée en phase 10).';
comment on column public.advertisements.target_url is 'Adresse de destination, HTTPS uniquement.';

create index advertisements_status_period_idx on public.advertisements (status, starts_at, ends_at);
create index advertisements_country_id_idx on public.advertisements (country_id) where country_id is not null;
create index advertisements_created_by_idx on public.advertisements (created_by) where created_by is not null;

create trigger advertisements_set_updated_at
  before update on public.advertisements
  for each row execute function private.set_updated_at();

-- Restaurants sponsorisés : visibilité renforcée pour une période, après un paiement.
create table public.sponsored_restaurants (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete restrict,
  -- Paiement qui finance la sponsorisation ; obligatoire pour une sponsorisation active.
  payment_id uuid references public.payments (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- Priorité de classement : plus la valeur est haute, plus le restaurant est mis en avant (0 à 100).
  priority smallint not null default 0,
  status public.sponsorship_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint sponsored_restaurants_period_check check (ends_at > starts_at),
  constraint sponsored_restaurants_priority_check check (priority between 0 and 100),
  constraint sponsored_restaurants_paid_check check (status <> 'active' or payment_id is not null),
  -- Deux périodes en attente ou actives ne se chevauchent pas pour le même restaurant.
  constraint sponsored_restaurants_no_overlap exclude using gist (
    restaurant_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status in ('pending', 'active'))
);

comment on table public.sponsored_restaurants is 'Sponsorisation temporaire d''un restaurant, financée par un paiement. Écrite par le serveur.';
comment on column public.sponsored_restaurants.priority is 'Priorité de classement de 0 à 100 (effet à définir : question ouverte 19).';

create index sponsored_restaurants_restaurant_id_idx on public.sponsored_restaurants (restaurant_id);
create index sponsored_restaurants_payment_id_idx on public.sponsored_restaurants (payment_id) where payment_id is not null;
create index sponsored_restaurants_active_idx on public.sponsored_restaurants (ends_at) where status = 'active';

create trigger sponsored_restaurants_a_forbid_client_writes
  before insert or update or delete on public.sponsored_restaurants
  for each row execute function private.forbid_client_writes();
create trigger sponsored_restaurants_z_updated_at
  before update on public.sponsored_restaurants
  for each row execute function private.set_updated_at();

-- Notifications.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  restaurant_id uuid references public.restaurants (id) on delete cascade,
  type public.notification_type not null,
  channel public.notification_channel not null default 'in_app',
  -- Paramètres du gabarit de message : aucune donnée personnelle.
  payload jsonb not null default '{}'::jsonb,
  locale text,
  -- Clé de déduplication : une tâche planifiée rejouée n'envoie pas deux fois la même notification.
  dedupe_key text,
  -- Lue ou non : nul tant que la notification n'est pas lue.
  read_at timestamptz,
  created_at timestamptz not null default now(),

  constraint notifications_dedupe_key_key unique (dedupe_key),
  constraint notifications_dedupe_key_check check (dedupe_key is null or char_length(dedupe_key) between 1 and 200),
  constraint notifications_payload_check check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 4096),
  constraint notifications_locale_check check (locale is null or locale in ('fr', 'en', 'es', 'pt', 'ar'))
);

comment on table public.notifications is 'Notifications d''un utilisateur. Créées par le serveur ; seul read_at est modifiable par l''utilisateur.';
comment on column public.notifications.payload is 'Paramètres du gabarit de message, sans donnée personnelle.';
comment on column public.notifications.read_at is 'Date de lecture ; nulle si non lue.';
comment on column public.notifications.dedupe_key is 'Clé unique contre l''envoi en double lorsqu''une tâche est rejouée.';

create index notifications_user_unread_idx on public.notifications (user_id, created_at desc) where read_at is null;
create index notifications_user_id_idx on public.notifications (user_id, created_at desc);
create index notifications_restaurant_id_idx on public.notifications (restaurant_id) where restaurant_id is not null;

-- L'utilisateur ne fait que marquer une notification comme lue : le serveur seul crée et supprime, et toute
-- autre colonne lui est interdite.
create trigger notifications_a_forbid_client_writes
  before insert or delete on public.notifications
  for each row execute function private.forbid_client_writes('INSERT', 'DELETE');
create trigger notifications_b_guard_update
  before update on public.notifications
  for each row execute function private.guard_server_columns(
    'id', 'user_id', 'restaurant_id', 'type', 'channel', 'payload', 'locale', 'dedupe_key', 'created_at'
  );

-- Journal d'audit : EN AJOUT SEUL.
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  -- Acteur : nul pour une action système. Aucune clé étrangère : le journal ne bloque jamais la suppression ou
  -- l'anonymisation d'un compte et n'est jamais modifié par elle (identifiant conservé).
  actor_id uuid,
  actor_role public.app_role,
  -- Action de la forme « ressource.opération » (par exemple restaurant.suspend).
  action text not null,
  resource_type text not null,
  resource_id uuid,
  outcome public.audit_outcome not null default 'success',
  request_id text,
  -- Adresse IP condensée (HMAC-SHA256 en hexadécimal) : jamais l'adresse en clair.
  ip_hash text,
  -- État de la ressource avant et après l'action : champs autorisés seulement, sans donnée personnelle.
  before_state jsonb,
  after_state jsonb,

  constraint audit_logs_action_check check (action ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  constraint audit_logs_resource_type_check check (resource_type ~ '^[a-z][a-z0-9_]{1,49}$'),
  constraint audit_logs_request_id_check check (request_id is null or (char_length(request_id) between 1 and 100 and request_id !~ '[\x01-\x1f\x7f]')),
  constraint audit_logs_ip_hash_check check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$'),
  constraint audit_logs_before_state_check check (before_state is null or (jsonb_typeof(before_state) = 'object' and pg_column_size(before_state) <= 32768)),
  constraint audit_logs_after_state_check check (after_state is null or (jsonb_typeof(after_state) = 'object' and pg_column_size(after_state) <= 32768))
);

comment on table public.audit_logs is 'Journal d''audit en ajout seul : UPDATE, DELETE et TRUNCATE sont refusés par déclencheur, à tous les rôles.';
comment on column public.audit_logs.actor_id is 'Auteur de l''action ; nul pour une action système. Sans clé étrangère : identifiant conservé.';
comment on column public.audit_logs.ip_hash is 'Adresse IP condensée par HMAC-SHA256 (64 caractères hexadécimaux).';
comment on column public.audit_logs.before_state is 'État de la ressource avant l''action (sans donnée personnelle).';
comment on column public.audit_logs.after_state is 'État de la ressource après l''action (sans donnée personnelle).';

create index audit_logs_occurred_at_idx on public.audit_logs (occurred_at);
create index audit_logs_actor_occurred_idx on public.audit_logs (actor_id, occurred_at) where actor_id is not null;
create index audit_logs_resource_idx on public.audit_logs (resource_type, resource_id);

create trigger audit_logs_a_forbid_client_writes
  before insert or update or delete on public.audit_logs
  for each row execute function private.forbid_client_writes();
create trigger audit_logs_b_append_only
  before update or delete on public.audit_logs
  for each row execute function private.forbid_update_delete();
create trigger audit_logs_c_no_truncate
  before truncate on public.audit_logs
  for each statement execute function private.forbid_update_delete();

-- Paramètres de la plateforme.
create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  description text,
  -- Paramètre sensible (sécurité, paiement) : réservé à la permission settings:manage_sensitive.
  is_sensitive boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint platform_settings_key_check check (key ~ '^[a-z][a-z0-9_.]{1,99}$'),
  constraint platform_settings_value_check check (pg_column_size(value) <= 16384),
  constraint platform_settings_description_check check (description is null or char_length(description) <= 500)
);

comment on table public.platform_settings is 'Paramètres généraux de la plateforme, modifiables par le superadministrateur.';
comment on column public.platform_settings.is_sensitive is 'Vrai pour un paramètre de sécurité ou de paiement (permission réservée).';

create index platform_settings_updated_by_idx on public.platform_settings (updated_by) where updated_by is not null;

create trigger platform_settings_set_updated_at
  before update on public.platform_settings
  for each row execute function private.set_updated_at();

alter table public.advertisements enable row level security;
alter table public.advertisements force row level security;
alter table public.sponsored_restaurants enable row level security;
alter table public.sponsored_restaurants force row level security;
alter table public.notifications enable row level security;
alter table public.notifications force row level security;
alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;
alter table public.platform_settings enable row level security;
alter table public.platform_settings force row level security;
