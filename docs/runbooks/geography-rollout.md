# Guide d'exploitation : charger et activer les 24 pays dans les bases hébergées

- **Statut :** procédure préparée le 22/11/2026 ; **exécutée le 22/11/2026 sur les deux projets hébergés (section 7) : la production, par erreur de désignation, puis la préproduction**. Chaque nouvel environnement demande l'accord du propriétaire et un accès (section 1).
- **Documents liés :** [geography-import.md](geography-import.md) (import et sections 8 et 9), [environments.md](environments.md) (création des environnements), [../geography-review-countries.md](../geography-review-countries.md) (décision et points ouverts).
- **Ce qui a été essayé sur la base locale** : la requête de contrôle (24 lignes « ok »), l'activation, son rejeu (aucune ligne en trop) et le retour arrière d'un pays, tout annulé ensuite ; le retour arrière **complet** d'un environnement (section 8), suivi du rejeu des migrations. Le cas A (environnement neuf) a ensuite été exécuté sur les deux projets hébergés ; le **cas B** (environnement déjà créé, étapes 1B et 3) n'a **pas** été exécuté sur une base hébergée.

## 0. Quel cas ?

| Cas | Situation | Chemin |
| --- | --- | --- |
| **A. Environnement neuf** | Le projet Supabase vient d'être créé, les migrations ne sont pas encore appliquées. | Section 3, étape 1A : un seul `db push` avec les données de départ charge tout, **les 24 pays actifs compris** (premier chargement de `002_countries.sql`). |
| **B. Environnement déjà créé** | Les migrations et les données de départ d'une version antérieure sont déjà en base (pays inactifs, sans subdivisions, ou Sénégal seul). | Section 3, étape 1B : charger les fichiers de géographie à la main, puis activer par instruction SQL (rejouer `002_countries.sql` ne change **jamais** `is_active`). |

Le dépôt ne contient aucun projet lié (`supabase/.temp` sans référence de projet) : **à confirmer avec le propriétaire** quels environnements existent déjà.

## 1. Avant de commencer : accord, accès, précautions

1. **Cible confirmée nommément, puis accord explicite.** Avant toute écriture, lire la ligne « Target: … » que la CLI affiche et **faire confirmer au propriétaire le projet par sa référence, sa région et son organisation** (`npx supabase projects list`). **Ne pas se fier à l'étiquette d'environnement** de la CLI : elle affiche « production » pour les deux projets du propriétaire (constaté le 23/11/2026), elle ne protège donc de rien. Deux projets portent le même nom dans le compte du propriétaire : le 22/11/2026, la production a été chargée à la place de la préproduction (section 7). L'accord vaut pour **un** environnement et **une** action : préproduction d'abord, production ensuite, jamais les deux d'un coup.
2. **Accès** : projet lié à la CLI (`supabase link --project-ref <référence>`) pour le cas A ; **chaîne de connexion de la base** (Supabase, Project Settings, Database) pour le cas B avec `psql`, ou accès à l'éditeur SQL du tableau de bord. La chaîne de connexion n'est **jamais** écrite dans le dépôt ni dans un fichier `.env*` : seulement dans une variable de la session du terminal (par exemple `$env:HOSTED_DB_URL` en PowerShell), qu'on ferme ensuite.
3. **Rappel du risque accepté** : la licence d'origine des jeux de la Guinée équatoriale (GADM), du Congo-Brazzaville et du Togo (GAUL) n'est pas confirmée ([../geography-review-countries.md](../geography-review-countries.md), 4.1). Le propriétaire a décidé d'activer quand même ; si le risque doit être levé **avant** la mise en ligne, activer les 21 autres pays et attendre pour ces trois-là (la section 4 sait fermer un pays).
4. **Sauvegarde** : vérifier qu'une sauvegarde récente existe (tableau de bord, Database, Backups ; les possibilités dépendent du plan du projet) avant toute écriture.
5. **Restaurants existants** : le déclencheur `restaurants_validate_geography` exige la région et le département d'un restaurant au statut « en attente de paiement » ou « actif » dès que son pays les déclare obligatoires. Contrôler avant de charger :

   ```sql
   select count(*) as restaurants,
          count(*) filter (where status in ('pending_payment', 'active')) as exposes
   from public.restaurants;
   ```

   Attendu avant l'ouverture : **0**. Sinon, rattacher chaque restaurant exposé à sa région et à son département **avant** de charger, ou il sera refusé à sa prochaine modification.
6. **Créneau** : hors des heures d'usage. Les chargements sont idempotents, mais la lecture des listes est mise en cache un jour (section 3, étape 4).

## 2. Ordre

1. Préproduction : sections 3 à 5, puis **essai à la main** (étape 5).
2. Seulement si tout est « ok » : production, mêmes étapes.

## 3. Étapes pour un environnement

### Étape 0. Contrôle de départ (lecture seule)

Lancer [scripts/geo/hosted-check.sql](../../scripts/geo/hosted-check.sql) (éditeur SQL du tableau de bord, ou `npx supabase db query --remote=<référence> --read-only --file scripts/geo/hosted-check.sql`). Avant le chargement, les pays sans données montrent « ECART » : c'est normal, c'est la photo de départ à conserver. Sur un projet **sans migration**, la requête échoue (« relation inexistante ») : c'est aussi une photo de départ (cas A).

Désigner le projet par sa **référence** (`--remote=<référence>`, visible dans `npx supabase projects list`) plutôt que par `supabase link` : la cible est explicite dans chaque commande. La CLI laisse malgré tout un fichier de liaison (`supabase/.temp/linked-project.json`, ignoré par Git) : **le supprimer après usage**, pour qu'une commande `--remote` sans référence ne vise pas ce projet par erreur. Contrôler la ligne « Target: ... » que la CLI affiche (référence du projet) : son étiquette d'environnement « production » est la même pour les deux projets et **ne distingue rien** (section 7, constat 1).

### Étape 1A (cas A, environnement neuf)

```powershell
npx supabase db push --remote=<référence> --dry-run --skip-vault --include-seed
npx supabase db push --remote=<référence> --skip-vault --include-seed --yes
```

La simulation (`--dry-run`) liste les migrations et les fichiers de données : **la relire** (29 migrations et 28 fichiers de données au 22/11/2026). `--skip-vault` évite d'écrire dans le coffre de secrets du projet des valeurs lues dans `supabase/config.toml` (valeurs locales). `--yes` répond à la confirmation d'une modification hébergée : ne l'ajouter qu'**après** avoir relu la simulation et obtenu l'accord du propriétaire (environments.md, section 5, étapes 3 et 4). Continuer à l'étape 2. **Projet portant l'option Supabase « activer la RLS automatiquement »** : il contient la fonction `public.rls_auto_enable` et le déclencheur `ensure_rls` ; le contrôle de sécurité de la migration `20261119220800` refuse cette fonction (« SECURITY DEFINER sans search_path vide ») et la poussée s'arrête à la migration 18 sur 29 (les migrations déjà appliquées restent, la reprise continue). Pour s'aligner sur la production, qui n'en a pas : `drop event trigger if exists ensure_rls; drop function if exists public.rls_auto_enable();` (sur accord du propriétaire ; la définition est conservée en section 7), puis relancer le même `db push`.

### Étape 1B (cas B, environnement déjà créé)

Dans l'ordre, un fichier à la fois, avec arrêt à la première erreur (un fichier = une transaction, un échec n'écrit rien). Les fichiers sont idempotents : les rejouer ne crée aucun doublon.

```powershell
psql $env:HOSTED_DB_URL -v ON_ERROR_STOP=1 -1 -f supabase/seed/004_country_bounds.sql
```

```powershell
Get-ChildItem supabase/seed/005_geography_*.sql | Sort-Object Name | ForEach-Object { psql $env:HOSTED_DB_URL -v ON_ERROR_STOP=1 -1 -f $_.FullName; if ($LASTEXITCODE -ne 0) { break } }
```

Sans `psql` : coller chaque fichier dans l'éditeur SQL du tableau de bord (le plus gros, `005_geography_tz.sql`, pèse 245 Ko : le coller seul, en une fois). Les 24 fichiers pèsent ensemble 1,2 Mo.

### Étape 2. Contrôle après chargement (lecture seule)

Relancer `scripts/geo/hosted-check.sql` (même commande qu'à l'étape 0). **Attendu : 24 lignes, « resultat » = ok partout** (par exemple Sénégal : 5 niveaux, 185 unités, 1 masquée ; Tanzanie : 3 niveaux, 3 844 unités). **Une seule ligne « ECART » arrête la procédure** : ne pas activer, relever la ligne, chercher la cause (fichier non chargé ? version différente des données ?).

### Étape 3. Activation (cas B ; en cas A, déjà faite par le premier chargement)

À ne faire que si l'étape 2 est entièrement « ok ». L'instruction est idempotente (n'agit que sur les pays encore inactifs) et écrit une ligne dans `audit_logs` par pays activé (CLAUDE.md, section 5 : opérations sensibles journalisées).

```sql
begin;

with changed as (
  update public.countries
  set is_active = true
  where iso2 in ('BF','BJ','CD','CF','CG','CI','CM','GA','GH','GN','GQ','GW','KE','ML','MW','NE','NG','RW','SN','TD','TG','TZ','UG','ZM')
    and not is_active
  returning id, iso2
)
insert into public.audit_logs (action, resource_type, resource_id, before_state, after_state)
select 'country.activate', 'country', id, '{"is_active": false}'::jsonb, jsonb_build_object('iso2', iso2, 'is_active', true)
from changed;

-- Contrôle avant de valider : 24 pays actifs, une ligne d'audit par pays activé.
select count(*) as pays_actifs from public.countries where is_active;

commit;
```

### Étape 4. Cache et affichage

Les listes (pays, niveaux, unités) sont mises en cache par l'application pendant **un jour** (étiquette `geography`). Aucune route d'administration ne déclenche aujourd'hui `revalidateTag('geography')` : après l'activation, les nouveaux pays apparaissent **au plus tard 24 heures plus tard**, ou plus tôt si le cache est vidé par un nouveau déploiement ou une revalidation manuelle (à confirmer sur Vercel pour votre configuration ; ne pas compter dessus).

### Étape 5. Essai à la main (préproduction)

1. Se connecter à l'application de l'environnement avec un compte d'essai ; ouvrir **Tableau de bord, puis la page de contrôle de la géographie** (`/fr/dashboard/geography-check`).
2. Choisir un pays qui n'a pas de centre dans sa source (par exemple le Gabon), puis la région, puis le département : les listes se remplissent, aucun nom vide, aucune erreur.
3. Choisir la Côte d'Ivoire : le premier niveau s'intitule « Région ou district autonome » (point à confirmer, [../geography-review-countries.md](../geography-review-countries.md)).
4. Vérifier qu'un point GPS hors du pays choisi est signalé (avertissement) sans être refusé.

## 4. Retour arrière

- **Fermer un pays** (il disparaît des listes après la durée du cache, aucune donnée n'est perdue, les restaurants déjà rattachés gardent leur localisation) :

  ```sql
  begin;
  
  with changed as (
    update public.countries
    set is_active = false
    where iso2 in ('GQ')   -- le ou les pays à fermer
      and is_active
    returning id, iso2
  )
  insert into public.audit_logs (action, resource_type, resource_id, before_state, after_state)
  select 'country.deactivate', 'country', id, '{"is_active": true}'::jsonb, jsonb_build_object('iso2', iso2, 'is_active', false)
  from changed;
  
  commit;
  ```

- **Ne jamais supprimer** les subdivisions d'un pays utilisé : les restaurants s'y rattachent par clé étrangère (`on delete restrict`). Une correction de données passe par une migration ou un nouvel import, jamais par une suppression à la main.
- Annuler un chargement raté : chaque fichier est une transaction ; un fichier en échec n'écrit rien. Si un fichier est **chargé mais faux**, ne pas le défaire à la main : corriger le fichier de données dans le dépôt, régénérer la graine (`npm run geo:build -- <PAYS>`) et la rejouer.

## 5. Après l'opération

1. Conserver le résultat de la requête de contrôle (avant et après) et la date.
2. Mettre à jour [../geography-coverage.md](../geography-coverage.md) : environnement, date, résultat.
3. Noter dans [../geography-review-countries.md](../geography-review-countries.md), section 7, l'environnement activé.

## 6. Ce que ce guide ne couvre pas

- La création des projets Supabase, des variables Vercel et de la messagerie : [environments.md](environments.md), section 5.
- **Les tarifs des dix devises hors franc CFA** sont décidés (22/11/2026 : 3 000 FCFA ou équivalent arrondi au-dessus, [../pricing-currency-policy.md](../pricing-currency-policy.md), section 3.1) et inscrits dans `supabase/seed/003_pricing_plans.sql`. Les deux projets hébergés ont été chargés **avant** cette décision et n'avaient que XOF et XAF. Pour ajouter les dix autres (idempotent : une version existante n'est jamais réécrite), après accord du propriétaire pour l'environnement nommé : `npx supabase db query --remote=<référence> --file supabase/seed/003_pricing_plans.sql --yes`, puis la requête de contrôle (étape 2) : la colonne `tarif_actif` doit être vraie pour les 24 pays. **Appliqué le 23/11/2026 dans les deux projets : préproduction, puis production (section 7).**
- La relecture des données par une personne qui connaît chaque pays, et les points de la section 4 de [../geography-review-countries.md](../geography-review-countries.md).

## 7. Journal des exécutions

### 22/11/2026 : production, par erreur de désignation (cas A)

Le propriétaire m'a désigné un projet comme « préproduction » ; **c'était la production**. La CLI affichait « · production » (signalé au propriétaire, qui a confirmé le projet) ; **cette étiquette ne prouvait rien** : la CLI l'affiche aussi pour l'autre projet (constaté le 23/11/2026), donc elle n'a pas pu servir de garde-fou. Le propriétaire a reconnu l'erreur ensuite.

| Étape | Résultat |
| --- | --- |
| Départ | Base **vide** (aucune table, aucune migration), 0 compte. |
| Chargement | `db push --skip-vault --include-seed --yes` : 29 migrations et 28 fichiers de données, sans erreur. |
| Contrôle (étape 2) | **24 lignes, 24 « ok »**, aucun écart ; 24 pays actifs. |
| État général | 29 migrations ; 12 devises ; 2 tarifs (XOF, XAF) ; 0 compte ; 0 restaurant ; seaux `menu-photos` et `restaurant-photos` **privés** ; **aucune table sans RLS** ; `db advisors` : aucun problème. |
| Retour arrière | Demandé, **préparé et testé en local** (section 8), puis **refusé par le propriétaire** à la question de confirmation (« Non, ne rien effacer ») : **la production reste chargée**, rien n'a été supprimé. |

**La production contient donc, depuis le 22/11/2026, le schéma complet et les données de départ (24 pays actifs).** Aucun compte, aucun restaurant, aucun fichier : aucune donnée réelle.

### 22/11/2026 : préproduction (cas A, avec un blocage)

| Étape | Résultat |
| --- | --- |
| Départ | Base **vide** ; extensions de la plateforme seules (`pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp`) ; 0 compte. |
| Première poussée | **Arrêt à la migration 18 sur 29** (17 appliquées, aucune donnée de départ) : le contrôle de sécurité de `20261119220800` refuse `public.rls_auto_enable`, fonction de la plateforme (option « activer la RLS automatiquement »), absente de la production. |
| Décision du propriétaire | « Retirer cette aide de la préprod » : `drop event trigger ensure_rls` et `drop function public.rls_auto_enable()` sur ce projet seulement. Le dépôt n'est pas modifié. |
| Reprise | Même `db push` : 12 migrations restantes (29 au total) et 28 fichiers de données, sans erreur. |
| Contrôle (étape 2) | **24 lignes, 24 « ok »**, aucun écart ; 24 pays actifs. |
| État général | 29 migrations ; 12 devises ; 2 tarifs ; 0 compte ; 0 restaurant ; seaux **privés** ; **aucune table sans RLS** ; empreinte des objets du schéma public identique à celle de la base locale (10 mesures) ; `db advisors` : aucun problème. |

<details>
<summary>Définition de la fonction retirée (pour la recréer si l'option est rétablie)</summary>

```sql
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

CREATE EVENT TRIGGER ensure_rls ON ddl_command_end EXECUTE FUNCTION public.rls_auto_enable();
```

(La fonction est reproduite telle que la plateforme l'avait créée. Le filtre de commandes du déclencheur n'a pas été relevé avant sa suppression : la ligne du déclencheur est donc **indicative**. Rétablir plutôt l'option « activer la RLS automatiquement » dans le tableau de bord de Supabase, qui recrée l'ensemble.)

</details>

### 23/11/2026 : préproduction, tarifs des 12 devises

Sur accord du propriétaire (« Oui, préproduction »). Projet désigné par le propriétaire comme préproduction (même référence qu'au 22/11/2026).

| Étape | Résultat |
| --- | --- |
| Départ (lecture seule) | 2 tarifs (XOF et XAF à 3 000) ; 24 pays actifs ; 0 compte, 0 restaurant, 0 paiement. |
| Application | `db query --file supabase/seed/003_pricing_plans.sql --yes` : sans erreur. |
| Résultat | **12 tarifs actifs** d'un mois, identiques à ceux du fichier (3 000 en XOF et XAF ; NGN 6 700, GHS 60, GNF 45 000, RWF 7 500, TZS 14 000, KES 660, UGX 21 000, ZMW 110, MWK 8 800, CDF 12 000, en unité minimale). |
| Contrôle (étape 2) | **24 lignes, 24 « ok »**, `tarif_actif` vrai pour les 24 pays. |
| Production | **Non touchée à ce moment-là** : elle n'avait que les tarifs XOF et XAF (voir l'entrée suivante). |

### 23/11/2026 : production, tarifs des 12 devises

Sur accord du propriétaire (« Oui, production »), à la question « Applique-t-on aussi les tarifs sur la production ? ».

| Étape | Résultat |
| --- | --- |
| Cible | Projet de la région **eu-west-1 (Irlande)**, relevé par `npx supabase projects list` avec sa référence et son organisation (les références ne sont pas écrites dans le dépôt). C'est celui que le propriétaire a désigné comme la production le 22/11/2026. La préproduction est l'autre projet (Oregon, us-west-2). |
| Départ (lecture seule) | 2 tarifs (XOF et XAF à 3 000) ; 24 pays actifs ; 0 compte ; 0 restaurant : l'état attendu de la production. |
| Application | `db query --remote=<référence> --file supabase/seed/003_pricing_plans.sql --yes` : sans erreur. |
| Résultat | **12 tarifs actifs**, identiques à ceux de la préproduction : CDF 1 200 000, GHS 6 000, GNF 45 000, KES 66 000, MWK 880 000, NGN 670 000, RWF 7 500, TZS 1 400 000, UGX 21 000, XAF 3 000, XOF 3 000, ZMW 11 000 (unité minimale). |
| Contrôle (étape 2) | **24 lignes, 24 « ok »**, `tarif_actif` vrai pour les 24 pays. 0 compte, 0 restaurant après l'opération. |

**Constats :**

1. **Les deux projets du compte portent le même nom** (« nearesto »), dans deux organisations et deux régions différentes (production : Irlande ; préproduction : Oregon). C'est ce qui a permis la confusion, et l'étiquette d'environnement de la CLI (« production » pour les deux) n'a pas pu l'éviter. Nommer clairement les projets dans le tableau de bord (par exemple « nearesto-production » et « nearesto-staging »).
2. **Aucune ligne d'audit pour l'activation** : en cas A, les pays sont activés par le premier chargement de `002_countries.sql`, qui n'écrit rien dans `audit_logs` (0 ligne dans les deux projets). L'activation est tracée par ce journal et par la décision du 22/11/2026 ([../geography-review-countries.md](../geography-review-countries.md)).
3. **Les deux projets n'étaient pas configurés de la même façon** (option « activer la RLS automatiquement » : présente en préproduction, absente en production). La préproduction a été alignée sur la production (section 7, ci-dessus).
4. **Non fait, ni vérifié** pour aucun des deux projets : essai à la main (étape 5), réglages d'authentification (environments.md, section 5, étape 2), variables Vercel, messagerie, widget Turnstile, sauvegardes.

## 8. Retour arrière complet d'un environnement chargé (essayé en local, jamais exécuté sur une base hébergée)

À utiliser **seulement** pour remettre un projet dans l'état « neuf » (par exemple un projet chargé par erreur). **Suppression définitive** : tout ce que les migrations et les données de départ ont créé disparaît (tables, schéma `private`, seaux de stockage et leurs politiques, déclencheur d'inscription sur `auth.users`, extensions `postgis`, `btree_gist`, `pg_trgm`, `citext`, historique des migrations). Sont **conservés** : le projet, ses clés et ses réglages, les extensions de la plateforme, les schémas `auth`, `storage` et `realtime` eux-mêmes.

- Le bloc est **atomique** et s'arrête **sans rien effacer** s'il trouve un compte, un profil, un restaurant, un objet du stockage ou une ligne d'audit.
- **Essai du 22/11/2026 (base locale)** : état avant, retour arrière, **rejeu complet des migrations et des données** : état final identique à l'état avant (schémas, extensions, objets, fonctions, types, seaux, politiques, déclencheur, privilèges par défaut, effectifs). Après le retour arrière seul : schéma public vide, extensions de la plateforme seules (celles d'un projet neuf), privilèges par défaut du rôle `postgres` identiques à ceux d'un projet neuf.
- Limite : l'état d'un projet neuf n'a pas été relevé avant le premier chargement de la production ; il a été reconstitué à partir du second projet, vide au départ (mêmes extensions).
- **Accord explicite du propriétaire, nommant le projet par sa référence, avant toute exécution.**

```sql
-- RETOUR ARRIÈRE : remet un projet Supabase dans l'état « neuf », avant le chargement des migrations et des données de départ de
-- Nearesto. Un seul bloc : atomique (la moindre erreur annule tout). Il REFUSE de rien supprimer si une donnée réelle existe.
do $rollback$
declare
  r record;
begin
  -- 0. Garde-fous : aucune donnée réelle (comptes, profils, restaurants, objets du stockage, lignes d'audit autres que le chargement).
  if exists (select 1 from auth.users) then raise exception 'ARRET : des comptes existent'; end if;
  if exists (select 1 from storage.objects) then raise exception 'ARRET : des objets existent dans le stockage'; end if;
  if exists (select 1 from public.profiles) then raise exception 'ARRET : des profils existent'; end if;
  if exists (select 1 from public.restaurants) then raise exception 'ARRET : des restaurants existent'; end if;
  if exists (select 1 from public.audit_logs) then raise exception 'ARRET : le journal d''audit n''est pas vide'; end if;

  -- 1. Déclencheur d'inscription posé sur auth.users par la migration « handle_new_user ».
  drop trigger if exists on_auth_user_created on auth.users;

  -- 2. Stockage : politiques et seaux créés par la migration (aucun objet : vérifié plus haut).
  drop policy if exists storage_photos_select_public on storage.objects;
  drop policy if exists storage_photos_select_authenticated on storage.objects;
  drop policy if exists storage_photos_insert_owner on storage.objects;
  drop policy if exists storage_photos_delete_owner_or_moderator on storage.objects;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.buckets where id in ('menu-photos', 'restaurant-photos');

  -- 3. Schéma public : tout ce que les migrations y ont créé (relations, séquences, fonctions, types), hors objets d'extension.
  for r in
    select c.relname, c.relkind::text as kind
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('v', 'm', 'f', 'r', 'p')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
    order by case c.relkind::text when 'v' then 0 when 'm' then 0 else 1 end, c.relname
  loop
    execute format('drop %s if exists public.%I cascade',
      case r.kind when 'v' then 'view' when 'm' then 'materialized view' when 'f' then 'foreign table' else 'table' end, r.relname);
  end loop;
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S' and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    execute format('drop sequence if exists public.%I cascade', r.relname);
  end loop;
  for r in
    select p.oid::regprocedure::text as signature from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('drop function if exists %s cascade', r.signature);
  end loop;
  for r in
    select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typtype in ('e', 'd', 'r', 'c')
      and not exists (select 1 from pg_class c where c.reltype = t.oid)
      and not exists (select 1 from pg_depend d where d.objid = t.oid and d.deptype = 'e')
      and t.typelem = 0
  loop
    execute format('drop type if exists public.%I cascade', r.typname);
  end loop;

  -- 4. Schéma privé (fonctions et tables d'aide aux politiques).
  drop schema if exists private cascade;

  -- 5. Extensions installées par les migrations (sans « cascade » : un objet dépendant arrêterait tout). pgcrypto, uuid-ossp,
  --    pg_stat_statements et supabase_vault sont des extensions de la plateforme : conservées.
  drop extension if exists postgis;
  drop extension if exists btree_gist;
  drop extension if exists pg_trgm;
  drop extension if exists citext;

  -- 6. Privilèges par défaut : retour aux valeurs de la plateforme (anon et authenticated reçoivent les droits sur les objets futurs
  --    du schéma public ; les fonctions futures sont de nouveau exécutables par PUBLIC).
  alter default privileges for role postgres in schema public grant all on tables to anon, authenticated;
  alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated;
  alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated;
  alter default privileges for role postgres grant execute on functions to public;

  -- 7. Historique des migrations tenu par la CLI (recréé à la demande au prochain « db push »).
  drop schema if exists supabase_migrations cascade;
end
$rollback$;
```

