-- Gâchette d'inscription (prompt 10) : à chaque nouveau compte Supabase Auth, créer son profil ET son rôle par
-- défaut dans la même transaction.
--
-- Principes :
--   - la gâchette s'exécute dans la transaction de GoTrue (le service d'authentification) : si la création du
--     profil ou du rôle échoue, l'inscription entière est annulée. Il n'existe donc JAMAIS de compte sans profil
--     ni sans rôle ;
--   - le rôle attribué est TOUJOURS « restaurateur », écrit en dur ici. Il n'est jamais lu depuis les
--     métadonnées de l'utilisateur (raw_user_meta_data, modifiables par le client lors de l'inscription), ni depuis
--     raw_app_meta_data : un client qui envoie « role: superadmin » n'obtient rien (docs/roles-permissions.md,
--     principe 2). Les autres rôles ne s'accordent que par un superadministrateur (politiques de la phase 8) ;
--   - les valeurs reçues du navigateur sont REVALIDÉES ici (nom, téléphone, e-mail), même si le serveur les a déjà
--     validées avec Zod : cette gâchette est la dernière barrière, y compris pour une inscription faite en appelant
--     directement l'API d'authentification sans passer par l'application ;
--   - aucun message d'erreur ne contient de donnée personnelle (ni nom, ni e-mail, ni téléphone) : le détail d'une
--     violation de contrainte de PostgreSQL les reproduirait dans les journaux de la base ;
--   - SECURITY DEFINER avec « search_path » vide et schémas qualifiés ; fonction du schéma privé, jamais exposée
--     par l'API, sans EXECUTE pour PUBLIC, anon ni authenticated.
--
-- Les colonnes alimentées sont celles du formulaire d'inscription : nom complet, adresse e-mail, téléphone
-- (facultatif). La langue de l'interface et l'état du compte gardent leurs valeurs par défaut.

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_full_name text;
  v_phone text;
begin
  -- Adresse e-mail : mêmes règles que la contrainte profiles_email_check (vérifiées ici pour que l'erreur ne
  -- reproduise pas l'adresse).
  if new.email is null
     or char_length(new.email) > 254
     or new.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Inscription refusée : adresse e-mail absente ou invalide.' using errcode = '22023';
  end if;

  -- Nom complet : obligatoire, de type texte, 1 à 120 caractères, sans caractère de contrôle.
  if jsonb_typeof(v_meta -> 'full_name') is distinct from 'string' then
    raise exception 'Inscription refusée : nom complet absent ou invalide.' using errcode = '22023';
  end if;
  v_full_name := btrim(v_meta ->> 'full_name');
  if char_length(v_full_name) not between 1 and 120 or v_full_name ~ '[[:cntrl:]]' then
    raise exception 'Inscription refusée : nom complet absent ou invalide.' using errcode = '22023';
  end if;

  -- Téléphone : facultatif (absent, nul ou vide = aucun). S'il est fourni : texte au format international E.164.
  if v_meta ? 'phone' and jsonb_typeof(v_meta -> 'phone') <> 'null' then
    if jsonb_typeof(v_meta -> 'phone') <> 'string' then
      raise exception 'Inscription refusée : téléphone invalide.' using errcode = '22023';
    end if;
    v_phone := nullif(btrim(v_meta ->> 'phone'), '');
    if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{6,14}$' then
      raise exception 'Inscription refusée : téléphone invalide.' using errcode = '22023';
    end if;
  end if;

  begin
    insert into public.profiles (id, full_name, email, phone)
    values (new.id, v_full_name, new.email, v_phone);

    -- Rôle par défaut, en dur : jamais lu depuis les métadonnées. « granted_by » reste nul (attribution
    -- automatique à l'inscription, pas par un administrateur).
    insert into public.user_roles (user_id, role)
    values (new.id, 'restaurateur');
  exception
    -- Le message d'origine (détail de la ligne fautive, donc e-mail et nom) n'est jamais relayé.
    when unique_violation or check_violation or not_null_violation or foreign_key_violation then
      raise exception 'Inscription refusée : le profil n''a pas pu être créé.' using errcode = sqlstate;
  end;

  return new;
end;
$$;

comment on function private.handle_new_user() is
  'Gâchette d''inscription : crée le profil et le rôle « restaurateur » (en dur) dans la transaction de création du compte Auth ; revalide les métadonnées ; une erreur annule l''inscription.';

revoke all on function private.handle_new_user() from public, anon, authenticated;

-- Une seule gâchette, après chaque insertion dans auth.users (le compte existe déjà : la clé étrangère du profil
-- est satisfaite). Elle ne s'exécute pas à la modification d'un compte : un changement de métadonnées ne crée ni
-- profil ni rôle.
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();
