# Administration : premier superadministrateur et double authentification

Guide d'exploitation de l'espace d'administration (`/{langue}/admin`, prompt 20). Les mesures de sécurité sont décrites dans [../security.md](../security.md), section 29.

## 1. Avant de commencer

- La migration `20261203100000_admin_space.sql` est appliquée sur la base visée.
- La double authentification par application (TOTP) est **activée** dans le projet Supabase : « Authentication », puis « Multi-Factor », puis « TOTP » (en local, `supabase/config.toml` le fait ; après une modification de ce fichier : `supabase stop` puis `supabase start`).
- La personne qui sera superadministrateur s'est **inscrite sur le site** et a vérifié son adresse e-mail. Le script ne crée aucun compte et ne manipule aucun mot de passe.
- Une application d'authentification est installée sur son téléphone (par exemple Google Authenticator, Microsoft Authenticator ou FreeOTP).

## 2. Créer le premier superadministrateur

Le script s'exécute **sur un poste de confiance**, jamais par une route du site. Il lit `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` dans l'environnement (à défaut, dans les fichiers `.env` du dossier) et n'affiche jamais la clé.

### Base locale

```powershell
node scripts/create-superadmin.mjs --email adresse@exemple.test
```

### Base hébergée (préproduction ou production)

1. Poser les deux variables **pour cette seule fenêtre** de terminal, sans les écrire dans un fichier. La clé secrète se lit dans Supabase : « Project Settings », puis « API Keys ». Ne la collez ni dans une discussion ni dans un message. La seconde commande la demande sans l'afficher et sans la conserver dans l'historique du terminal.

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = 'https://identifiant-du-projet.supabase.co'
```

```powershell
$env:SUPABASE_SERVICE_ROLE_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Clé secrète' -AsSecureString)).Password
```

2. Lancer le script avec `--confirm` suivi de l'hôte exact du projet visé. Sans cette confirmation, le script s'arrête et affiche l'hôte qu'il allait modifier.

```powershell
node scripts/create-superadmin.mjs --email adresse@domaine.sn --confirm identifiant-du-projet.supabase.co
```

3. Fermer la fenêtre du terminal (les variables disparaissent avec elle).

Le script refuse : une adresse sans compte, un compte suspendu, une adresse non vérifiée, ou l'existence d'un superadministrateur (les suivants se nomment dans l'espace d'administration). La base inscrit elle-même le changement dans le journal d'audit (`role.grant`, auteur « Système »).

Node peut afficher l'avertissement « Reparsing as ES module » : il est sans conséquence.

## 3. Configurer la double authentification

**Faites-le immédiatement après l'étape 2.** Tant qu'aucune application n'est configurée, la première personne qui connaît le mot de passe de ce compte pourrait configurer la sienne.

1. Se connecter sur le site avec ce compte.
2. Ouvrir « Espace administrateur » depuis l'espace privé (ou l'adresse `/fr/admin`).
3. Toucher « Configurer l'application », scanner le code QR (ou recopier la clé affichée), puis saisir le code à six chiffres.

Ensuite, le code est demandé à chaque nouvelle connexion. La session d'administration se ferme après 30 minutes sans activité.

Un compte protégé par la double authentification **ne peut plus changer son mot de passe par « Mot de passe oublié »** avec le seul code reçu par e-mail : le service d'authentification exige le second facteur. Voir la section 5.

## 4. Après le premier

- Nommer un **second superadministrateur** : ouvrir sa fiche dans « Comptes », puis « Attribuer le rôle « Superadministrateur » ». La base empêche de retirer le dernier.
- Pour un administrateur : « Attribuer le rôle « Administrateur » », puis cocher **uniquement** les permissions nécessaires. Sans permission, il ne voit rien.

## 5. Téléphone perdu ou mot de passe oublié

Le superadministrateur qui détient la clé de service réinitialise la double authentification du compte concerné :

```powershell
node scripts/create-superadmin.mjs --reset-mfa --email adresse@exemple.test
```

(ajouter `--confirm` et l'hôte pour une base hébergée). Le script retire les facteurs, inscrit `user.mfa_reset` au journal et n'agit que sur un compte d'administration actif. La personne peut alors changer son mot de passe par « Mot de passe oublié », se reconnecter, puis configurer une nouvelle application.

Avant de réinitialiser, vérifiez par un autre canal (appel, rencontre) que la demande vient bien de cette personne.

## 6. Poste de développement : se passer du second facteur

`ADMIN_MFA_DISABLED=true` dispense du second facteur **seulement quand `APP_ENV=local`** ; avec tout autre environnement, l'application refuse de démarrer. Ne configurez alors aucune application sur le compte d'essai : la base, elle, exige le second facteur dès qu'un compte en possède un.
