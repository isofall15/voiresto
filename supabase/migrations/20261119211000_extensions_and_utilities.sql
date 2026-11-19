-- Socle de la base : extensions, schéma privé et fonctions utilitaires.
--
-- But : installer les extensions exigées par le schéma métier, créer le schéma « private » (non exposé par
-- l'API) qui contiendra les fonctions d'aide, et fournir les déclencheurs génériques réutilisés par toutes
-- les tables (mise à jour de updated_at, contrôle d'un fuseau horaire IANA).
--
-- Conventions (docs/database.md) : les extensions vivent dans le schéma « extensions » ; les fonctions
-- n'ont aucun droit d'exécution par défaut ; chaque fonction fixe son chemin de recherche (search_path vide)
-- et qualifie tous les objets qu'elle utilise.

-- Extensions : PostGIS (géographie), pgcrypto (fonctions cryptographiques), citext (texte insensible à la
-- casse, pour les adresses e-mail) et pg_trgm (index de similarité sur les noms).
create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Schéma privé : fonctions d'aide et de contrôle. Il n'est pas dans la liste des schémas exposés par l'API
-- (supabase/config.toml, [api] schemas) et aucun rôle de l'API n'y a accès tant qu'un droit n'est pas accordé
-- explicitement par une migration.
create schema if not exists private;
revoke all on schema private from public;
comment on schema private is
  'Fonctions d''aide et de contrôle, non exposées par l''API. Aucun droit par défaut.';

-- Déclencheur générique : met à jour updated_at à chaque modification d'une ligne.
-- clock_timestamp() (et non now()) pour que l'horodatage change aussi dans une même transaction.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;

comment on function private.set_updated_at() is
  'Déclencheur : renseigne updated_at à chaque UPDATE.';

-- Déclencheur générique : refuse un nom de fuseau horaire qui n'existe pas dans la base de fuseaux IANA du
-- serveur. Le nom de la colonne à contrôler est passé en argument du déclencheur, par exemple :
--   create trigger ... before insert or update on public.countries
--     for each row execute function private.assert_valid_timezone('default_timezone');
-- Aucun SQL dynamique : la valeur est lue dans la ligne convertie en JSON.
create or replace function private.assert_valid_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_column text := tg_argv[0];
  v_value text := pg_catalog.to_jsonb(new) ->> tg_argv[0];
begin
  if v_value is not null
     and not exists (select 1 from pg_catalog.pg_timezone_names as tz where tz.name = v_value) then
    raise exception 'Fuseau horaire IANA inconnu pour la colonne « % » : %', v_column, v_value
      using errcode = '22023',
            hint = 'Utiliser un nom de la base IANA, par exemple Africa/Dakar.';
  end if;
  return new;
end;
$$;

comment on function private.assert_valid_timezone() is
  'Déclencheur : le fuseau horaire de la colonne nommée en argument doit exister dans la base IANA.';

-- Aucun droit d'exécution pour personne d'autre que le propriétaire : les déclencheurs n'en ont pas besoin
-- (le droit EXECUTE n'est vérifié qu'à la création du déclencheur).
revoke all on function private.set_updated_at() from public;
revoke all on function private.assert_valid_timezone() from public;
