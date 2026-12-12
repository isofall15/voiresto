# Sauvegarde et restauration de la base

- **Statut :** outils écrits et essayés sur la base locale le 10/12/2026 (cycle automatique : sauvegarde chiffrée, perte totale simulée, restauration, comptages identiques). **Sauvegarde de la production EN SERVICE depuis le 11/12/2026** (première exécution à la main réussie, planification nocturne active) et **restauration réelle réussie sur la préproduction hébergée le 11/12/2026** (section 9). Reste à vérifier la première exécution planifiée. La clé privée est rangée, **selon le propriétaire (11/12/2026)**. **Sauvegarde des PHOTOS** : décision du propriétaire du 11/12/2026 (« il faut les sauvegarder ») ; outils écrits et éprouvés sur le stockage local par l'intégration continue ; **EN SERVICE depuis le 11/12/2026** (première exécution réussie sur la production, section 9).
- **Date :** 10 décembre 2026 (phase 31).
- **Documents liés :** [../security.md](../security.md) (sections 17.1 et 17.2), [deploiement.md](deploiement.md), [rollback.md](rollback.md), [environments.md](environments.md), [supervision.md](supervision.md), [quotas.md](quotas.md), [../../scripts/backup/README.md](../../scripts/backup/README.md).

## 1. Constat : ce que Supabase sauvegarde pour nous

Relevé du 10/12/2026 : la commande `supabase backups list` sur le projet de production répond `walg_enabled: true`, `pitr_enabled: false`, `backups: []`. **La production n'a aucune sauvegarde automatique de Supabase** (ce qui correspond au plan gratuit).

| Offre Supabase | Sauvegardes automatiques | Restauration à la minute (PITR) |
| --- | --- | --- |
| Gratuite (Free) | **Aucune**, et rien à télécharger ; la documentation recommande un export régulier rangé ailleurs | Non |
| Pro (à partir de 25 dollars par mois) | 7 sauvegardes quotidiennes | Option payante (environ 100 dollars par mois pour 7 jours) |
| Team / Enterprise | 14 / 30 jours | Option payante |

Source : documentation de Supabase (pages sur les sauvegardes et la facturation), lue le 10/12/2026. **À relire avant tout changement de plan.**

**Conséquence :** la sauvegarde ci-dessous n'est pas un complément, c'est la **seule** copie de la base hors de Supabase. Même avec le plan Pro, elle reste utile : elle est indépendante du fournisseur (compte suspendu, projet supprimé par erreur, panne de la plateforme).

## 2. Ce qui est sauvegardé, et ce qui ne l'est pas

| Élément | Sauvegardé ? | Comment |
| --- | --- | --- |
| Données des tables de l'application (`public`) : restaurants, menus, abonnements, paiements, notifications, journaux d'audit… | **Oui** | Export en format COPY, chiffré |
| Comptes (`auth.users`, identités, seconds facteurs) | **Oui** | Même export. Les mots de passe sont des empreintes, jamais en clair |
| Sessions, jetons de rafraîchissement, jetons à usage unique, défis de second facteur | **Non, volontairement** | Chacun se reconnecte après une restauration ; aucune session volée ne survit |
| Tables techniques de la plateforme (`auth.schema_migrations`, `storage.migrations`, tables vectorielles) | Non | Gérées par Supabase lui-même ; le rôle de sauvegarde n'a pas le droit d'y écrire |
| Liste des fichiers du stockage (`storage.objects`, `storage.buckets`) | **Oui** (les lignes, pas les fichiers) | Même export |
| **Fichiers des photos** (buckets `restaurant-photos`, `menu-photos`, `ad-images`) | **Oui, depuis le 11/12/2026** (section 6.2) ; **non si l'interrupteur `BACKUP_STORAGE_ENDPOINT` est vidé** | Fichier séparé `photos-<horodatage>.tar.age`, chiffré de la même façon, joint à la **même release** que la base du même jour (donc à la même rotation). Section 3, point 5 |
| Schéma de la base | Oui, deux fois | Les migrations versionnées du dépôt (source de vérité), et un export `schema.sql` joint à chaque sauvegarde pour information |
| Secrets (clés Supabase, `CRON_SECRET`, SMTP…) | **Non** | Dans Vercel ; à ressaisir après une perte du projet |

## 3. Comment ça marche

1. **Deux fois par jour, à 01 h 47 et 13 h 47 UTC**, le workflow GitHub `Sauvegarde` ([`.github/workflows/backup.yml`](../../.github/workflows/backup.yml)) se connecte à la production avec un **rôle en lecture seule**, exporte les données, calcule un manifeste (empreinte et nombre de lignes de chaque table), puis **chiffre** le tout avec la **clé publique** `age`. Seul le fichier chiffré sort de l'exécuteur.
2. Le fichier `voiresto-<date>.tar.age` est déposé dans un **dépôt GitHub privé** (une « release » par sauvegarde). Le workflow relit ensuite chez GitHub la taille et l'empreinte du fichier reçu : en cas de différence, il échoue.
3. **Rotation**, seulement après cette vérification : on garde la dernière sauvegarde de chacun des 7 derniers jours, des 4 dernières semaines et des 12 derniers mois ; la plus récente est toujours gardée ; au plus 10 suppressions par exécution (un bogue ne peut pas vider le dépôt).
4. **Photos** (dès que la section 6.2 est faite) : juste après le dépôt vérifié de la base, le même workflow copie chaque bucket du stockage par le protocole S3 (client `aws`, fourni par GitHub), vérifie que le nombre de fichiers et d'octets copiés égale ce que le stockage annonce, calcule l'empreinte de chaque fichier, puis chiffre le tout dans `photos-<horodatage>.tar.age` et le joint à la release du jour. Un échec des photos rend l'exécution **rouge** (e-mail de GitHub) mais n'empêche ni la sauvegarde de la base, déjà déposée, ni la rotation. Ni la sauvegarde ni la restauration ne **suppriment** jamais un fichier du stockage.
5. Pour restaurer, il faut la **clé privée** `age`. Elle n'est **jamais** dans GitHub, dans Vercel ni dans le dépôt : elle est gardée hors ligne par le propriétaire (section 5).

Le dépôt du code est public : les journaux du workflow sont lisibles par tous. Ils ne contiennent donc **que des totaux** (nombre de tables, de lignes, taille). Aucun nom de table, aucune valeur, aucune adresse de base ; toute sortie d'un programme passe par un filtre qui masque mots de passe, jetons et clés (`scripts/backup/lib/scrub.mjs`).

## 4. Objectifs de reprise (validés par le propriétaire le 11/12/2026)

| Objectif | Valeur retenue | Pourquoi |
| --- | --- | --- |
| **RPO** (perte de données acceptable) | **24 heures** (objectif, non garanti : GitHub peut retarder le départ d'une planification, 15 heures constatées le 11/12/2026) | Deux sauvegardes par jour depuis le 12/12/2026. Les données changent peu (fiches de restaurants, menus, abonnements) |
| **RTO** (durée de remise en service) | **4 heures** (confirmé : l'essai du 11/12/2026 a pris 74 secondes pour restaurer et environ 5 minutes avec la sauvegarde ; le reste est du travail manuel, section 7) | Création d'un projet Supabase, application des migrations, restauration, ressaisie des variables Vercel, essai de connexion et de recherche |

Ces deux valeurs ont été **validées par le propriétaire le 11/12/2026** (« Oui, valide les objectifs de reprise »). Elles se revoient si l'activité change (volume de paiements, nombre de restaurants). Si l'objectif de 24 heures est trop large pour un paiement reçu juste avant une panne : le prestataire de paiement garde l'historique des transactions, et le webhook est rejouable. Pour descendre à une heure ou moins, il faut le plan Pro **et** l'option de restauration à la minute (coût à l'échelle de la section 1).

## 5. Secrets, accès et clés

Exception documentée à la règle « les secrets de production ne sont saisis que dans Vercel » : [../security.md](../security.md), section 17.2 (accord du propriétaire du 10/12/2026). Deux accès **limités et révocables**, saisis **par le propriétaire lui-même** dans GitHub (jamais collés dans une conversation) :

| Nom | Type | Contenu | Étendue | Comment le révoquer |
| --- | --- | --- | --- | --- |
| `BACKUP_DB_URL` | Secret du dépôt | Chaîne de connexion d'un rôle de base **en lecture seule** (jamais `postgres`) | Lecture des tables à sauvegarder, rien d'autre | Supprimer le rôle dans la base, ou changer son mot de passe |
| `BACKUP_REPO_TOKEN` | Secret du dépôt | Jeton à granularité fine, **limité au seul dépôt privé des copies**, droit « Contents » en écriture, expiration d'un an | Dépôt des copies seulement | GitHub, Settings, Developer settings, Fine-grained tokens, Revoke |
| `BACKUP_REPO` | Variable (pas un secret) | `propriétaire/dépôt` du dépôt privé | n/a | n/a |
| `BACKUP_AGE_RECIPIENT` | Variable (pas un secret) | Clé **publique** `age` (commence par `age1`) | Permet de chiffrer, jamais de déchiffrer | Générer une autre paire de clés et changer la variable |
| `BACKUP_STORAGE_ACCESS_KEY_ID` et `BACKUP_STORAGE_SECRET_ACCESS_KEY` | Secrets du dépôt (**photos**) | Clé d'accès S3 du stockage **de production** (console Supabase, Project Settings, Storage, S3 connection) | **Accès complet à tous les compartiments** : lecture, écriture, suppression, sans sécurité par ligne ; Supabase n'en propose pas de version en lecture seule. Donnés à la **seule** étape qui copie les photos ; les scripts n'emploient **jamais** `--delete` | Console Supabase, Storage, S3 connection : supprimer la clé |
| `BACKUP_STORAGE_ENDPOINT` | Variable (**interrupteur**) | Adresse S3 du projet (`https://<référence>.storage.supabase.co/storage/v1/s3`) | **Vide : les photos ne sont pas sauvegardées.** Renseignée : elles le sont | La vider |
| `BACKUP_STORAGE_REGION` | Variable | Région du projet (production : `eu-west-1`) | n/a | n/a |

**La clé privée `age`** (ligne `AGE-SECRET-KEY-…` du fichier produit par `age-keygen`) :
- n'est saisie nulle part en ligne, ni envoyée à personne, ni collée dans une conversation ;
- est gardée **hors ligne**, en **deux exemplaires** à deux endroits distincts (gestionnaire de mots de passe du propriétaire, et copie papier ou clé USB rangée à part) ;
- **sans elle, les sauvegardes sont illisibles pour toujours.** C'est voulu, mais c'est aussi le risque principal : le contrôle de la section 7 l'inclut.

**Qui peut lire les copies :** le propriétaire du dépôt privé et le jeton ci-dessus (qui peut écrire, donc aussi lire). Même en cas de fuite du jeton, les fichiers restent chiffrés. **Accès journalisé :** chaque exécution du workflow est conservée dans l'onglet Actions (qui l'a lancée, quand, avec quels totaux) et la description de chaque release renvoie à son exécution ; toute suppression par la rotation est dans le journal de l'exécution. GitHub ne journalise pas les téléchargements d'un dépôt privé d'un compte personnel : l'accès aux copies est donc limité au seul propriétaire et au jeton ci-dessus (révocable à tout moment), et il ne faut jamais ajouter d'autre collaborateur à ce dépôt sans le noter ici.

## 6. Mise en service (une seule fois)

Cases à cocher au fur et à mesure ; **chaque ligne marquée « Production » exige un « Oui, production » explicite du propriétaire**.

| ☐ | Étape | Qui |
| --- | --- | --- |
| ☑ 10/12/2026 | Créer le dépôt GitHub **privé** des copies (`isofall15/voiresto-sauvegardes`), avec un simple fichier de présentation : GitHub refuse de créer une « release » dans un dépôt sans aucun commit | L'assistant, après accord |
| ☑ 10/12/2026 (génération) ☑ 11/12/2026 (rangement, **déclaré par le propriétaire**, non vérifié par l'assistant : conseil, comparer l'empreinte `Get-FileHash` du fichier d'origine et de chaque copie) | Générer la paire de clés `age` sur le poste du propriétaire ; mettre la clé privée en lieu sûr (deux exemplaires) ; ne donner que la clé **publique** | L'assistant génère sans l'afficher ; le propriétaire la range |
| ☑ 10/12/2026 | Essayer le rôle de lecture seule sur la **préproduction** : droits, lecture des tables protégées par la sécurité par ligne, passage par le serveur de connexions de Supabase (IPv4) ; sauvegarde réelle réussie (section 9) | L'assistant, sur la préproduction |
| ☑ 10/12/2026 | Production : créer le rôle de lecture seule (`backup_reader`, section 6.1) | L'assistant, après « Oui, production » |
| ☑ 11/12/2026 | Créer le jeton à granularité fine limité au dépôt des copies (expire dans un an : **prévoir la rotation**, section 10) | Propriétaire |
| ☑ 11/12/2026 | Saisir dans GitHub (Settings, Secrets and variables, Actions) : secrets `BACKUP_DB_URL` et `BACKUP_REPO_TOKEN` (par le propriétaire), variables `BACKUP_REPO` et `BACKUP_AGE_RECIPIENT` (par l'assistant, ni l'une ni l'autre n'est secrète) | **Propriétaire** (jamais l'assistant) |
| ☑ 11/12/2026 | Lancer une première exécution à la main (onglet Actions, `Sauvegarde`, Run workflow) : **réussie** (57 tables, 14 133 lignes, 6,9 Mio chiffrés, 64 s ; journal public vérifié : aucun secret, aucune adresse) | L'assistant |
| ☑ 11/12/2026 | Vérifier la release et jouer la **restauration complète sur la préproduction** (section 7) | L'assistant, avec accord pour écrire sur la préproduction |
| ☑ 11/12/2026 | Consigner date, durée et résultat dans la section 9 | L'assistant |

### 6.2 Mise en service de la sauvegarde des photos (décision du 11/12/2026)

| ☐ | Étape | Qui |
| --- | --- | --- |
| ☑ 11/12/2026 | Fusionner le code des photos (demande n° 16 : trois contrôles verts, dont le cycle des photos sur le stockage local, 9 tests) | L'assistant, après accord |
| ☑ 11/12/2026 | Créer, dans la console Supabase du projet **de production** (Project Settings, Storage, S3 connection, New access key), une clé d'accès S3 ; **ne jamais la coller dans une conversation** | **Propriétaire** |
| ☑ 11/12/2026 (noms vérifiés par `gh secret list`, valeurs jamais vues par l'assistant) | Saisir dans GitHub (Settings, Secrets and variables, Actions, **Secrets**) : `BACKUP_STORAGE_ACCESS_KEY_ID` et `BACKUP_STORAGE_SECRET_ACCESS_KEY` | **Propriétaire** (jamais l'assistant) |
| ☑ 11/12/2026 | Variables (pas des secrets) : `BACKUP_STORAGE_REGION` = `eu-west-1`, puis, **en dernier**, `BACKUP_STORAGE_ENDPOINT` = `https://eutxftaxcrzyassmeufg.storage.supabase.co/storage/v1/s3` (c'est elle qui allume la sauvegarde des photos) | L'assistant, après accord |
| ☑ 11/12/2026 (**réussie** : 3 buckets, 1 fichier, 20 Kio, 32 Kio chiffrés, 10 s ; deux fichiers dans la release ; journal public relu : clés masquées, aucun nom de fichier) | Lancer une exécution à la main (onglet Actions, `Sauvegarde`, Run workflow) ; vérifier dans la release du jour la présence de **deux** fichiers (`voiresto-…` et `photos-…`) et dans le journal public l'absence de tout secret, de tout nom de fichier | L'assistant |
| ☑ 11/12/2026 (**réussi**, section 9) | Essayer la restauration des photos sur un stockage de **préproduction** (clé S3 de la préproduction, saisie par le propriétaire), puis consigner le résultat dans la section 9 | L'assistant, avec accord |

### 6.1 Le rôle de lecture seule, tel qu'il a été éprouvé sur la préproduction

À créer avec la CLI (`npx supabase db query --remote=<référence> --yes --file <fichier>`), le mot de passe étant **aléatoire** (48 caractères hexadécimaux, sans caractère à encoder dans une adresse) et jamais affiché :

```sql
create role backup_reader login bypassrls nosuperuser nocreatedb nocreaterole noreplication noinherit connection limit 3 password '<mot de passe>';
alter role backup_reader set default_transaction_read_only = on;
alter role backup_reader set statement_timeout = '30min';
grant pg_read_all_data to backup_reader with inherit true;
```

- **Pourquoi `pg_read_all_data` :** le rôle `postgres` de Supabase n'est pas propriétaire du schéma `auth` et ne peut pas en donner l'accès (« permission denied for schema auth »). Le rôle prédéfini de PostgreSQL donne la lecture de **toutes** les tables et séquences, **y compris celles que les prochaines migrations créeront** : aucune mise à jour des droits n'est à prévoir. Il ne donne **aucun droit d'écriture**, et la session est de plus en lecture seule.
- **Pourquoi `bypassrls` :** sans lui, la sécurité par ligne ferait lire **moins de lignes que la base n'en contient**, sans aucune erreur : une sauvegarde incomplète sans bruit. Le rôle `postgres` de Supabase a le droit de créer un tel rôle (vérifié sur la préproduction).
- **Adresse de connexion :** `postgresql://backup_reader.<référence>:<mot de passe>@aws-0-<région>.pooler.supabase.com:5432/postgres` (serveur de connexions mutualisé, mode « session », IPv4 : indispensable pour GitHub). Le nom d'utilisateur porte la référence du projet. L'hôte exact (`aws-0-…` ou `aws-1-…`) est lu dans la console, section « Connect » ; pour la préproduction (us-west-2) c'est `aws-0-us-west-2`.
- **Pas de `supabase db dump` :** cette commande prend le rôle `postgres` (`SET ROLE`) avant d'exporter, ce qu'un rôle en lecture seule ne peut pas faire. La sauvegarde lance donc `pg_dump` **directement** dans l'image Docker de Supabase (voir `scripts/backup/lib/database.mjs`).
- **Révocation :** `drop role backup_reader;` (après `revoke pg_read_all_data from backup_reader;` si la base le demande), ou changer son mot de passe.

## 7. Procédure de restauration

**Avant tout :** respirer, ne rien supprimer. Une restauration **écrase** les tables de la cible. Elle ne se joue **jamais** sur la production sans décision écrite du propriétaire.

**Ce qu'il faut avoir :** la sauvegarde choisie (fichier `.tar.age`), la clé privée `age`, un poste avec Node 24, Docker, l'outil `age` et ce dépôt installé (`npm ci`), les secrets de la cible.

1. **Récupérer la sauvegarde** (propriétaire du dépôt privé) :
   ```powershell
   gh release list --repo <propriétaire>/voiresto-sauvegardes
   gh release download backup-<horodatage> --repo <propriétaire>/voiresto-sauvegardes --pattern "*.tar.age"
   ```
2. **Préparer la cible.** Elle doit être **vierge** : base locale (`npm run db:reset`) ou projet hébergé dont toutes les migrations sont appliquées (`npx supabase db push --remote=<référence> --skip-vault --yes`, voir [deploiement.md](deploiement.md)). La restauration refuse une cible dont les migrations ne couvrent pas celles de la sauvegarde.
3. **Restaurer.**
   - Sur la base locale :
     ```powershell
     node scripts/backup/restore.mjs --archive voiresto-<horodatage>.tar.age --identity <chemin-de-la-cle-privee> --target local
     ```
   - Sur un projet hébergé (la chaîne de connexion est donnée par une variable, jamais dans la ligne de commande) :
     ```powershell
     $env:RESTORE_DB_URL = "<chaîne de connexion de la cible>"
     node scripts/backup/restore.mjs --archive voiresto-<horodatage>.tar.age --identity <chemin-de-la-cle-privee> --confirm-target <référence-du-projet>
     ```
   - **Production :** ajouter `--allow-production`. Sans cette option **et** sans `--confirm-target` identique à la référence de l'adresse, le programme refuse avant de lire l'archive.
4. Le programme vérifie dans l'ordre : la cible, le déchiffrement, le contenu de l'archive (aucun fichier inattendu), les empreintes du manifeste, la compatibilité des migrations, puis vide et recharge les tables **en une seule transaction** (tout ou rien), et enfin **compare le nombre de lignes de chaque table** au manifeste. Un seul écart : échec, et rien n'est modifié.
5. **Contrôler à la main** : se connecter avec un compte connu, ouvrir un restaurant, lancer une recherche autour d'un point, ouvrir l'espace d'administration.
6. **Scénario B, projet perdu** : créer un nouveau projet Supabase dans la même région, appliquer les migrations, restaurer comme ci-dessus, **puis** recopier les nouvelles valeurs d'URL et de clés dans Vercel (variables listées dans [environments.md](environments.md)), mettre à jour la configuration d'authentification (Site URL, Redirect URLs, SMTP : [deploiement.md](deploiement.md)), redéployer, lancer le test de fumée (`npm run smoke`), et prévenir les restaurateurs de **se reconnecter**.
7. **Fichiers de photos** (après la base, sur la **même** cible, dont les migrations ont déjà créé les trois buckets, vides) :
   ```powershell
   gh release download backup-<horodatage> --repo <propriétaire>/voiresto-sauvegardes --pattern "photos-*.tar.age"
   $env:RESTORE_STORAGE_ENDPOINT = "https://<référence>.storage.supabase.co/storage/v1/s3"
   $env:RESTORE_STORAGE_REGION = "<région du projet>"
   $env:RESTORE_STORAGE_ACCESS_KEY_ID = "<identifiant de la clé S3 de la cible>"
   $env:RESTORE_STORAGE_SECRET_ACCESS_KEY = "<clé secrète de la cible>"
   node scripts/backup/restore-photos.mjs --archive photos-<horodatage>.tar.age --identity <chemin-de-la-cle-privee> --confirm-target <référence-du-projet>
   ```
   Le programme applique les **mêmes gardes** que pour la base (production refusée sans `--allow-production`, référence à retaper), vérifie l'empreinte de **chaque** fichier contre le manifeste (un fichier en trop ou modifié : archive refusée), exige que les buckets existent, envoie les fichiers **sans jamais rien supprimer**, puis compare le nombre de fichiers et d'octets de chaque bucket au manifeste. **La cible doit être vierge** : un fichier de plus fait échouer le contrôle. Les clés S3 de la cible sont saisies par le propriétaire dans un terminal, jamais dans une conversation. L'outil `aws` doit être installé. Sur un poste Windows sans droits d'administrateur : télécharger l'installeur officiel `AWSCLIV2.msi` (`https://awscli.amazonaws.com/AWSCLIV2.msi`), vérifier sa signature (`Get-AuthenticodeSignature` : signataire « Amazon Web Services, Inc. »), l'**extraire sans l'installer** (`msiexec /a AWSCLIV2.msi /qn TARGETDIR=<dossier>`), puis renseigner la variable `AWS_BIN` avec le chemin de `aws.exe` (essai du 11/12/2026 : version 2.43.7).

**Si la restauration échoue :** lire le message (il ne contient ni secret ni donnée), ne pas relancer en boucle. Causes fréquentes : mauvaise clé privée, archive tronquée (refaire le téléchargement), migrations manquantes sur la cible, cible non vierge pour une table que la sauvegarde ne couvre pas.

## 8. Limites connues et décisions ouvertes

- **Photos : sauvegardées depuis le 11/12/2026 (section 6.2), avec ces limites.** Décision du propriétaire du 11/12/2026 (« il faut les sauvegarder »), qui accepte la clé d'accès S3 à **accès complet** (elle ignore la sécurité par ligne, n'a pas de version en lecture seule et ne se limite pas à un bucket) : exception n° 3 de [../security.md](../security.md), section 17.2. Mesure de contrôle : les scripts n'emploient jamais `--delete`, la clé n'est donnée qu'à une étape, la sortie est expurgée. **Tant que l'interrupteur `BACKUP_STORAGE_ENDPOINT` est vide, les photos ne sont pas sauvegardées** : les photos perdues devraient alors être renvoyées par les restaurateurs (leurs fiches, elles, sont sauvegardées).
- **Photos : cohérence.** La copie compare, bucket par bucket, le nombre de fichiers et d'octets copiés à ce que le stockage annonce. Si un restaurateur ajoute ou supprime une photo **pendant** la copie, l'écart est détecté : l'exécution échoue (rouge) et se refait le lendemain ; elle ne dépose jamais une copie incohérente. Le contrôle de cohérence ne couvre pas une photo **remplacée** par une autre de même taille pendant la copie (cas jugé négligeable : les noms sont des identifiants uniques, jamais réécrits).
- **Photos : type de fichier.** À la restauration, le client `aws` devine le type d'un fichier d'après son extension (`.webp`, `.jpg`, `.png`, tous les noms de l'application). Un fichier sans extension serait refusé par le bucket (types déclarés) : l'échec est franc, jamais silencieux.
- **Photos : taille.** Le plan gratuit limite le stockage à 1 Go ; le fichier chiffré des photos reste donc sous la limite de 2 Gio d'un fichier de GitHub. Au-delà de 1,9 Gio chiffrés, la sauvegarde **s'arrête avec un message** : il faudrait alors découper la sauvegarde (décision à prendre avant un passage au plan Pro). Aux 23 sauvegardes conservées (7 + 4 + 12), le dépôt privé des copies peut atteindre une vingtaine de Go : à surveiller ([quotas.md](quotas.md)).
- **Photos : essai réel.** Le cycle complet (photos d'essai, sauvegarde, perte, restauration, empreintes identiques) est joué à chaque intégration continue sur le **stockage local**. La restauration sur un stockage **hébergé** a été jouée avec succès le 11/12/2026 sur la préproduction (section 9). Le premier appel réel au stockage de production a aussi **réussi le 11/12/2026** (copie seulement) : l'adressage et les sommes de contrôle du client `aws` face au stockage hébergé de Supabase n'ont posé aucun problème.
- **Planification GitHub.** Un workflow planifié d'un dépôt **public** est désactivé après 60 jours sans activité dans le dépôt ; il peut aussi partir en retard. Le contrôle mensuel ci-dessous le détecte.
- **Plan gratuit de Supabase.** Le projet est mis en pause après une semaine sans activité ; la base de production doit rester active. La sauvegarde passe par le serveur de connexions mutualisé de Supabase (IPv4), car la connexion directe n'est qu'en IPv6.
- **Taille.** Le plan gratuit limite la base à 500 Mo. La sauvegarde chiffrée et compressée reste très en deçà de la limite de GitHub (2 Gio par fichier) ; voir [quotas.md](quotas.md).
- **Rôle en lecture seule et sécurité par ligne.** Le rôle passe outre la sécurité par ligne (attribut `bypassrls`) pour tout lire. **Vérifié le 10/12/2026 sur la préproduction** (offre gratuite) : la création est permise au rôle `postgres` de Supabase et la lecture des comptes et des tables protégées réussit (section 6.1).

## 9. Journal des essais de restauration

| Date | Cible | Sauvegarde utilisée | Durée | Résultat |
| --- | --- | --- | --- | --- |
| 10/12/2026 | Base **locale** (essai automatique `npm run test:backup`) | Sauvegarde créée par l'essai lui-même (données de départ de la pile locale : pays, géographie, tarifs, comptes d'essai) | Environ 2 minutes pour tout le cycle (sauvegarde, perte totale, restauration, contrôles) | **Réussi** : comptages de toutes les tables identiques au manifeste, relations sans orphelin, connexion avec le mot de passe d'origine, recherche de proximité (trois restaurants retrouvés), seconde restauration identique |
| 10/12/2026 | **Préproduction** (projet hébergé, `us-west-2`) : **sauvegarde seulement**, lue avec le rôle `backup_reader` par le serveur de connexions | Sauvegarde de la préproduction elle-même (57 tables, 14 073 lignes : données de référence, aucun compte), 6,7 Mio chiffrés | **129 secondes** pour la sauvegarde complète (dont le démarrage de Docker et la lecture du manifeste) | **Réussie** : connexion par le serveur de connexions, lecture sans écriture, archive chiffrée et manifeste cohérent. La restauration réelle sur la préproduction reste à jouer (ligne suivante) |
| 11/12/2026 | **Préproduction** (projet hébergé `nearesto`, us-west-2), **restauration réelle** après perte simulée | Sauvegarde de la préproduction avec **1 compte et 3 restaurants fictifs** (57 tables, 14 095 lignes, 6,7 Mio chiffrés), lue avec le rôle `backup_reader` par le serveur de connexions, chiffrée avec la clé publique, puis **déchiffrée avec la clé privée** | Sauvegarde : **167 s** ; restauration : **74 s** (déchiffrement, contrôles, vidage et rechargement en une transaction, comparaison des comptages) | **Réussie** : les 57 tables ont exactement les comptages du manifeste ; aucun restaurant sans propriétaire, aucun abonnement sans restaurant, aucune identité sans compte ; **connexion du compte fictif avec son mot de passe d'origine** (même identifiant) ; **recherche de proximité** : les 3 restaurants retrouvés. Données fictives supprimées ensuite. La production n'a pas été touchée. Pour restaurer sur un projet hébergé, il faut le mot de passe du rôle `postgres` du projet cible (à réinitialiser dans la console Supabase), saisi par le propriétaire dans un terminal et jamais dans une conversation |
| 11/12/2026 | **Production**, **copie seulement** (aucune restauration) : exécution à la main du workflow, première avec les photos | Photos de la production lues par le protocole S3 (3 buckets, 1 fichier, 20 Kio), jointes à la release de la base du jour (deux fichiers : `voiresto-…` 6,9 Mio et `photos-…` 32 Kio) | Photos : **10 s** (exécution entière : environ 2 minutes) | **Réussie** : comptages égaux à ce que le stockage annonce, fichier chiffré déposé et relu chez GitHub (taille et empreinte), rotation faite (1 sauvegarde conservée, celle du matin du même jour remplacée comme le prévoit la politique) ; journal public relu : totaux seulement, clés du stockage masquées, aucun nom de fichier. **La restauration des photos sur un stockage hébergé reste à jouer** |
| 11/12/2026 | **Préproduction** (projet hébergé `nearesto`, us-west-2), **restauration réelle des photos** après perte simulée | 5 photos fictives déposées par l'API dans les 3 buckets (2, 2 et 1 fichiers, 8 915 octets), sauvegardées **par le protocole S3** avec une clé d'essai créée dans la console de la préproduction, fichier chiffré de 32 Kio | Sauvegarde : **22 s** ; restauration : **19 s** | **Réussie** : perte constatée (les 3 buckets à 0), restauration par S3 (cible hébergée acceptée seulement avec la référence du projet retapée, empreinte de chaque fichier vérifiée contre le manifeste, comptages égaux), puis **5 photos sur 5 identiques** (empreinte et taille) relues par l'API, chemin indépendant de S3 ; rien de lisible dans le fichier chiffré. Données fictives supprimées (buckets revenus à 0), fichier de clé supprimé du poste ; la clé d'essai est à supprimer dans la console. La production n'a pas été touchée |

## 10. Surveillance de la sauvegarde

- **Échec d'une exécution :** GitHub envoie un e-mail au propriétaire du dépôt. Le message est le signal : ne pas le laisser sans suite.
- **Contrôle mensuel (5 minutes)** : onglet Actions, `Sauvegarde` : dernière exécution réussie datant de moins de 48 heures ? La release la plus récente existe dans le dépôt privé ? Le jeton expire dans combien de jours (rotation **annuelle**, avant l'expiration) ? La clé privée `age` est-elle bien lisible dans ses **deux** emplacements ?
- **Essai de restauration** : au moins **une fois par trimestre**, et après toute migration importante, sur la préproduction ; ajouter une ligne à la section 9.
- **En cas de changement de clé `age`** : les anciennes sauvegardes restent lisibles **seulement** avec l'ancienne clé privée ; la conserver tant que ces sauvegardes existent.
