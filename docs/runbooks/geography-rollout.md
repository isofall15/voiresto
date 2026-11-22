# Guide d'exploitation : charger et activer les 24 pays dans les bases hébergées

- **Statut :** procédure préparée le 22/11/2026 ; **exécutée en préproduction le 22/11/2026 (section 7), pas en production**. Chaque environnement demande l'accord du propriétaire et un accès (section 1).
- **Documents liés :** [geography-import.md](geography-import.md) (import et sections 8 et 9), [environments.md](environments.md) (création des environnements), [../geography-review-countries.md](../geography-review-countries.md) (décision et points ouverts).
- **Ce qui a été essayé sur la base locale** : la requête de contrôle (24 lignes « ok »), l'activation, son rejeu (aucune ligne en trop) et le retour arrière d'un pays, tout annulé ensuite. Le cas A (environnement neuf) a ensuite été exécuté en préproduction ; le **cas B** (environnement déjà créé, étapes 1B et 3) n'a **pas** été exécuté sur une base hébergée.

## 0. Quel cas ?

| Cas | Situation | Chemin |
| --- | --- | --- |
| **A. Environnement neuf** | Le projet Supabase vient d'être créé, les migrations ne sont pas encore appliquées. | Section 3, étape 1A : un seul `db push` avec les données de départ charge tout, **les 24 pays actifs compris** (premier chargement de `002_countries.sql`). |
| **B. Environnement déjà créé** | Les migrations et les données de départ d'une version antérieure sont déjà en base (pays inactifs, sans subdivisions, ou Sénégal seul). | Section 3, étape 1B : charger les fichiers de géographie à la main, puis activer par instruction SQL (rejouer `002_countries.sql` ne change **jamais** `is_active`). |

Le dépôt ne contient aucun projet lié (`supabase/.temp` sans référence de projet) : **à confirmer avec le propriétaire** quels environnements existent déjà.

## 1. Avant de commencer : accord, accès, précautions

1. **Accord explicite du propriétaire** pour chaque environnement : préproduction d'abord, production ensuite, jamais les deux d'un coup.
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

Désigner le projet par sa **référence** (`--remote=<référence>`, visible dans `npx supabase projects list`) plutôt que par `supabase link` : la cible est explicite dans chaque commande. La CLI laisse malgré tout un fichier de liaison (`supabase/.temp/linked-project.json`, ignoré par Git) : **le supprimer après usage**, pour qu'une commande `--remote` sans référence ne vise pas ce projet par erreur. Contrôler la ligne « Target: ... » que la CLI affiche, **y compris l'étiquette d'environnement** de Supabase (section 7, constat 1).

### Étape 1A (cas A, environnement neuf)

```powershell
npx supabase db push --remote=<référence> --dry-run --skip-vault --include-seed
npx supabase db push --remote=<référence> --skip-vault --include-seed --yes
```

La simulation (`--dry-run`) liste les migrations et les fichiers de données : **la relire** (29 migrations et 28 fichiers de données au 22/11/2026). `--skip-vault` évite d'écrire dans le coffre de secrets du projet des valeurs lues dans `supabase/config.toml` (valeurs locales). `--yes` répond à la confirmation d'une modification hébergée : ne l'ajouter qu'**après** avoir relu la simulation et obtenu l'accord du propriétaire (environments.md, section 5, étapes 3 et 4). Continuer à l'étape 2.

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
- Les tarifs des devises autres que XOF et XAF : aucun tarif n'existe pour les pays hors zones UEMOA et CEMAC ([../pricing-currency-policy.md](../pricing-currency-policy.md)) ; **un restaurateur de ces pays ne pourra pas payer son abonnement tant que le propriétaire n'a pas fixé un tarif**. À décider avant d'ouvrir ces pays au public.
- La relecture des données par une personne qui connaît chaque pays, et les points de la section 4 de [../geography-review-countries.md](../geography-review-countries.md).

## 7. Journal des exécutions

### 22/11/2026 : préproduction (cas A)

Sur accord du propriétaire (« commencer par la préproduction », puis confirmation du projet désigné). Aucune autre base n'a été touchée.

| Étape | Résultat |
| --- | --- |
| Départ | Base **vide** (aucune table, aucune migration), 0 compte. |
| Simulation | 29 migrations et 28 fichiers de données (devises, pays, tarifs, emprises, 24 géographies), identiques à ceux du dépôt. |
| Chargement | `db push --skip-vault --include-seed --yes` terminé sans erreur. |
| Contrôle (étape 2) | **24 lignes, 24 « ok »**, aucun écart ; 24 pays actifs. |
| État général | 29 migrations enregistrées ; 12 devises ; 2 tarifs (XOF, XAF) ; 0 restaurant ; seaux `menu-photos` et `restaurant-photos` **privés** ; **aucune table sans RLS** ; analyseurs de la CLI (`db advisors`) : aucun problème. |

**Constats :**

1. **L'étiquette d'environnement du projet dans Supabase est « production »**, alors que le propriétaire l'a désigné comme la préproduction. À corriger dans le tableau de bord (réglages du projet) pour éviter toute confusion, et pour que les outils (CLI, analyseurs) ne le prennent pas pour la production.
2. **Aucune ligne d'audit pour l'activation** : en cas A, les pays sont activés par le premier chargement de `002_countries.sql`, qui n'écrit rien dans `audit_logs` (0 ligne). L'activation est tracée par ce journal d'exécution et par la décision du 22/11/2026 ([../geography-review-countries.md](../geography-review-countries.md)).
3. **Non fait** : essai à la main (étape 5), réglages d'authentification du projet (environments.md, section 5, étape 2), variables Vercel, messagerie, widget Turnstile : leur état n'a pas été vérifié.
4. **Production** : non chargée.
