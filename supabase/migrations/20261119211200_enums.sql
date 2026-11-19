-- Types énumérés du périmètre « comptes, droits et géographie ».
--
-- But : représenter par des types PostgreSQL (jamais par des chaînes libres) les listes fermées utilisées par
-- les tables de cette phase. Seuls les types de ce périmètre sont créés ; les statuts des restaurants, des
-- abonnements et des paiements arriveront avec leurs tables. Ajouter une valeur à un type énuméré est une
-- migration simple ; en supprimer ou en renommer une ne l'est pas : ces listes ont été choisies avec soin.

-- Rôles applicatifs (user_roles, role_permissions). « visitor » désigne l'absence d'identité : il n'est attribué
-- à personne ; il figure dans la liste pour que les politiques et les permissions puissent le nommer.
create type public.app_role as enum ('visitor', 'restaurateur', 'admin', 'superadmin');

-- Zone économique d'un pays (cahier, partie 2.1).
create type public.economic_zone as enum ('uemoa', 'cemac', 'other');

-- Politique du numéro de téléphone à l'inscription, par pays : « facultatif ou obligatoire selon la politique
-- retenue pour le marché concerné » (cahier, partie 4.1).
create type public.phone_policy as enum ('required', 'optional');

-- Moyens de paiement proposés par pays (country_payment_methods).
create type public.payment_method as enum ('wave', 'orange_money', 'mtn_momo', 'other_mobile_money', 'card');

-- Niveaux de la hiérarchie du cahier (partie 4.2) : région, département, arrondissement, commune, ville ou
-- village. Chaque pays déclare quels niveaux il possède et dans quel ordre (country_admin_levels) ; aucun
-- niveau n'est imposé à un pays qui ne le possède pas.
create type public.hierarchy_level as enum ('region', 'department', 'arrondissement', 'commune', 'locality');

comment on type public.app_role is 'Rôles applicatifs. Jamais lus depuis les métadonnées modifiables par l''utilisateur.';
comment on type public.economic_zone is 'Zone économique d''un pays : uemoa, cemac ou other.';
comment on type public.phone_policy is 'Téléphone à l''inscription : obligatoire (required) ou facultatif (optional).';
comment on type public.payment_method is 'Moyen de paiement proposé dans un pays.';
comment on type public.hierarchy_level is 'Niveaux de la hiérarchie administrative du cahier (partie 4.2).';
