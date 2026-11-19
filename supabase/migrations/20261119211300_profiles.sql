-- Table des profils : un profil par compte Supabase Auth.
--
-- But : porter les champs du formulaire d'inscription (cahier, partie 4.1). Les colonnes correspondent
-- EXACTEMENT à ces champs : nom complet, adresse e-mail, téléphone (facultatif), plus la langue de l'interface
-- et l'état du compte. Le mot de passe n'existe que dans Supabase Auth (haché) et sa confirmation est un
-- contrôle de formulaire : ni l'un ni l'autre n'est jamais stocké ici.
--
-- Sécurité : la RLS est activée et forcée dès la création, sans politique : l'accès est refusé à tous les rôles
-- de l'API (les politiques seront ajoutées au prompt 08). Seul le rôle serveur (service_role) accède à la table.
--
-- Note sur l'adresse e-mail : la source de vérité reste auth.users. La colonne « email » en est une copie (le
-- cahier et le prompt l'exigent pour l'affichage, l'unicité et la recherche des comptes). Elle doit être
-- alimentée et resynchronisée par le déclencheur d'inscription (phase d'authentification) ; aucun client ne
-- pourra la modifier directement (privilèges de colonnes, prompt 08).

create table public.profiles (
  -- Identique à l'identifiant du compte Auth ; la suppression du compte supprime le profil.
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  email extensions.citext not null,
  -- Numéro au format international E.164 (« + », puis 7 à 15 chiffres, le premier non nul). Facultatif.
  phone text,
  preferred_locale text not null default 'fr',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint profiles_email_key unique (email),
  constraint profiles_full_name_check check (
    full_name = btrim(full_name)
    and char_length(full_name) between 1 and 120
    and full_name !~ '[[:cntrl:]]'
  ),
  constraint profiles_email_check check (
    char_length(email::text) <= 254
    and email::text ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  constraint profiles_phone_check check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  constraint profiles_preferred_locale_check check (preferred_locale in ('fr', 'en', 'es', 'pt', 'ar'))
);

comment on table public.profiles is
  'Profil d''un compte (champs du formulaire d''inscription). Le mot de passe n''est jamais stocké ici.';
comment on column public.profiles.id is 'Identifiant du compte Supabase Auth (auth.users.id).';
comment on column public.profiles.full_name is 'Nom complet, obligatoire (1 à 120 caractères, sans espace en début ou fin).';
comment on column public.profiles.email is 'Adresse e-mail (insensible à la casse, unique). Copie de auth.users.email.';
comment on column public.profiles.phone is 'Téléphone au format E.164 (+ et 7 à 15 chiffres), facultatif.';
comment on column public.profiles.preferred_locale is 'Langue de l''interface : fr, en, es, pt ou ar.';
comment on column public.profiles.is_active is 'Faux si le compte est suspendu.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

alter table public.profiles enable row level security;
alter table public.profiles force row level security;
