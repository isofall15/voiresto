# E-mails d'authentification : Mailpit en local, SMTP personnalisé en ligne

- **Statut :** mis en place en phase 5 (Supabase et environnements).
- **Date :** 19 novembre 2026.
- **Documents liés :** [environments.md](environments.md), [../architecture.md](../architecture.md) (ADR-002), [../security.md](../security.md) (menace M7, section 6).

## 1. Ce qui est envoyé

Supabase Auth envoie, à l'inscription, **un code à six chiffres** que l'utilisateur saisit pour confirmer son adresse e-mail (cahier des charges, partie 4.1). Le même mécanisme sert à la récupération du mot de passe.

| Réglage | Valeur | Où |
| --- | --- | --- |
| Longueur du code (`otp_length`) | 6 | `supabase/config.toml`, `[auth.email]` |
| Validité du code (`otp_expiry`) | 600 secondes (dix minutes) | idem |
| Confirmation de l'adresse avant la première connexion | Obligatoire (`enable_confirmations = true`) | idem |

**Pourquoi dix minutes.** Une validité courte limite la force brute sur un code à six chiffres (menace M7 de [../security.md](../security.md) : cinq essais par code, puis invalidation). Dix minutes laissent le temps à un e-mail lent d'arriver sur un réseau faible ; le renvoi reste possible (un par minute). Valeur modifiable dans `config.toml` (et dans le tableau de bord pour la préproduction et la production) sans toucher au code.

**Le code doit figurer dans le message.** Sans modèle personnalisé, Supabase envoie un *lien* de confirmation, pas le code. Les modèles `supabase/templates/confirmation.html` et `recovery.html` contiennent la variable `{{ .Token }}` (le code) et aucun lien. Ils sont déclarés dans `config.toml` (`[auth.email.template.confirmation]` et `[auth.email.template.recovery]`). Voir ci-dessous pour les langues.

**Les cinq langues (phase 23).** Chaque modèle contient les cinq langues et choisit la sienne d'après la métadonnée « locale » du compte (`{{ .Data.locale }}`) ; le français sert de repli (langue absente ou inconnue). L'objet suit la même règle, par une expression écrite dans `config.toml`. La métadonnée est posée à l'inscription (langue des écrans) puis recopiée à chaque enregistrement de « Mon profil » (langue préférée). **Un compte créé avant la phase 23 reçoit donc ses codes en français** tant que son profil n'a pas été enregistré. La valeur est modifiable par son titulaire : les modèles la comparent à une liste fermée et ne l'affichent jamais. Les rappels d'abonnement, eux, lisent `profiles.preferred_locale`. Vérifié en local le 04/12/2026 dans les cinq langues, objet et corps (Mailpit).

**Longueur des objets : 255 caractères au plus.** Le tableau de bord Supabase refuse un objet plus long (« Failed to validate template: subject: Too big: expected string to have <=255 characters », rencontré en production le 04/12/2026) alors que la pile locale l'accepte. D'où la forme des trois objets : la langue lue une seule fois (`$l`) et « Voiresto » écrit une seule fois, à la fin de chaque phrase. Un test vérifie la longueur et les textes.

## 2. En local : Mailpit

En local, **aucun e-mail ne part** : la pile Supabase locale embarque un serveur de courrier de test, **Mailpit** (nom de section `[local_smtp]` dans la CLI 3.x ; l'ancien nom `[inbucket]` n'est plus accepté).

| Élément | Valeur |
| --- | --- |
| Interface web | `http://127.0.0.1:54424` |
| API (lecture des messages) | `http://127.0.0.1:54424/api/v1/messages` |
| Conteneur | `supabase_inbucket_nearesto` (nom hérité de l'ancien service) |

Lire un code pendant le développement : ouvrir l'interface web, ou, pour un test automatisé, interroger l'API :

```bash
# Derniers messages reçus (JSON)
curl http://127.0.0.1:54424/api/v1/messages
```

Les tests de `tests/supabase/connection.test.ts` font ce parcours entier : inscription, lecture du message dans Mailpit, vérification que l'e-mail contient un code à six chiffres et **aucun lien**, refus d'un mauvais code, acceptation du bon, jeton d'accès d'une heure, rotation des jetons de rafraîchissement. L'utilisateur d'essai est supprimé à la fin.

Le port SMTP du courrier de test (`smtp_port = 54425`, section `[local_smtp]` de `supabase/config.toml`) est **ouvert** depuis la phase 19 : l'application y envoie ses e-mails de notification (rappels avant l'expiration, expiration), lisibles de la même façon dans Mailpit (`http://127.0.0.1:54424`) et par son API. Après avoir changé `config.toml`, **redémarrer la pile** (`supabase stop` puis `supabase start`) : les ports ne se publient qu'à la création des conteneurs.

## 3. Préproduction et production : SMTP personnalisé obligatoire

Le service d'e-mail **intégré** de Supabase est limité à très peu de messages par heure pour tout le projet et n'est destiné qu'aux essais ([../architecture.md](../architecture.md), ADR-002). **Un service SMTP dédié est indispensable avant toute ouverture au public**, sinon les codes de vérification n'arriveront pas dès que quelques personnes s'inscrivent.

### Choisir un fournisseur

Un service d'envoi transactionnel avec SMTP (le choix du prestataire est à valider avec vous : coût, délivrabilité dans les pays visés, conformité). Critères : envoi par SMTP avec authentification, domaine d'expéditeur vérifiable (SPF et DKIM), bonne délivrabilité vers les messageries utilisées localement, tarif adapté au volume de codes envoyés.

### Préparer le domaine d'expédition

1. Utiliser une adresse d'expéditeur sur **le domaine de Voiresto** (par exemple `noreply@votre-domaine`), jamais une adresse de messagerie personnelle.
2. Publier les enregistrements DNS demandés par le fournisseur : **SPF**, **DKIM** et, de préférence, **DMARC**. Sans eux, les messages finissent en courrier indésirable.
3. Attendre la validation du domaine chez le fournisseur avant d'envoyer.

### Configurer Supabase (une fois par environnement)

Dans le tableau de bord du projet Supabase de l'environnement (**Authentication**, puis **Emails**, puis **SMTP Settings**) :

| Champ | Valeur |
| --- | --- |
| Activer le SMTP personnalisé | Oui |
| Adresse de l'expéditeur | L'adresse du domaine vérifié |
| Nom de l'expéditeur | `Voiresto` (comme le domaine ; décision du 02/12/2026) |
| Serveur (host) | Celui du fournisseur |
| Port | 465 (TLS implicite) ou 587 (STARTTLS), selon le fournisseur |
| Identifiant et mot de passe | Fournis par le fournisseur (voir ci-dessous) |

Puis :

1. **Limite d'envois** (Authentication, **Rate Limits**) : relever la limite horaire d'envoi d'e-mails, qui est très basse tant que le SMTP personnalisé n'est pas actif, à une valeur cohérente avec le trafic attendu. Les autres limites (vérifications de code, connexions) complètent celles de l'application ([../architecture.md](../architecture.md), ADR-007).
2. **Modèles d'e-mail** (Authentication, **Email Templates**) : coller le contenu de `supabase/templates/confirmation.html` dans « Confirm signup », de `supabase/templates/recovery.html` dans « Reset Password » et de `supabase/templates/password_changed_notification.html` dans la notification de sécurité « Password changed » (à **activer** : Authentication, Email Templates, « Security notifications » ; objet : celui de `config.toml`). Le code `{{ .Token }}` doit y figurer ; **ne pas utiliser** `{{ .ConfirmationURL }}`. Les trois objets sont à copier depuis `config.toml`, **en entier** (la ligne `subject`, sans les apostrophes qui l'entourent) : ce sont des expressions qui choisissent la langue. **Depuis la phase 23 (cinq langues), les trois modèles et les trois objets sont à recoller dans le tableau de bord de chaque environnement** : le dépôt ne les envoie pas lui-même. Après les avoir collés, vérifier l'objet reçu dans au moins deux langues (section 4).
3. **Durée de validité du code** et **longueur** : vérifier 600 secondes et 6 (voir [environments.md](environments.md), section 5).
4. **Tester** (voir la section 4).

### Où vivent les identifiants SMTP

Les identifiants SMTP sont des **secrets**. Ils sont saisis à **deux endroits** : le tableau de bord Supabase (codes envoyés par Supabase Auth) et, depuis la phase 19, les variables `SMTP_*` du projet Vercel (e-mails envoyés par l’application, section « E-mails de notification » ci-dessous). Ils ne sont **jamais** dans le dépôt ni dans GitHub. Un jeu d’identifiants **distinct par environnement** ; en cas de soupçon de fuite, les révoquer chez le fournisseur et en créer de nouveaux immédiatement.

Ne pas pousser `supabase/config.toml` vers un projet distant (`supabase config push`) : il contient des réglages locaux (adresses `localhost`, aucun SMTP) qui écraseraient ceux du projet hébergé. Les réglages distants se font dans le tableau de bord et sont consignés dans [environments.md](environments.md).

### Inscription et vérification : ce que fait l’application (phase 10)

- **Envoi du code.** `signUpAction` appelle `supabase.auth.signUp` (nom et téléphone en métadonnées) : le service envoie le code à six chiffres. L’utilisateur arrive sur `/{langue}/verify-email` ; `verifyEmailAction` appelle `supabase.auth.verifyOtp` côté serveur et ouvre la session.
- **Renvoi.** Le bouton « Renvoyer le code » est actif après 60 secondes ; le serveur impose le même délai (heure d’envoi lue dans un cookie signé) et une limite d’un renvoi par minute et par adresse e-mail (`auth.resend`).
- **« Expiré » ou « incorrect ».** Le service répond la même erreur (`otp_expired`) dans les deux cas ; l’application les distingue avec l’heure d’envoi du cookie. La constante `OTP_EXPIRY_SECONDS` (`src/features/auth/services/otp.ts`) doit rester égale à `otp_expiry` : un test la compare à `supabase/config.toml`. **Si `otp_expiry` change** (fichier ou tableau de bord), changer aussi la constante.
- **Limites de Supabase Auth en local.** `email_sent`, `sign_in_sign_ups` et `token_verifications` sont relevées à 1 000 dans `supabase/config.toml` : les tests de parcours envoient des dizaines de codes par exécution, depuis la même adresse. Ce sont les limites de l’application (par adresse IP et par adresse e-mail, [../security.md](../security.md) §6.1 et §9) qui s’appliquent et que les tests éprouvent. **En préproduction et en production**, régler dans le tableau de bord des valeurs prudentes, jamais inférieures à celles de l’application (sinon Supabase bloque avant elle) ; ces valeurs sont à fixer lors de la création des environnements.
- **Compte non vérifié qui recommence.** Le service envoie un nouveau code (un second message), mais conserve le mot de passe et les métadonnées de la première tentative : si l’utilisateur ne s’en souvient pas, « mot de passe oublié ».
- **Adresse déjà inscrite.** Aucun e-mail n’est envoyé et l’application répond comme pour une nouvelle inscription (pas de révélation de l’existence d’un compte) ; la page de vérification propose la connexion et « mot de passe oublié ».
- **Lire un code en local.** Dans Mailpit (`http://127.0.0.1:54424`) ou par son API (`/api/v1/search?query=to:adresse`), comme le font les tests de parcours (`tests/e2e/helpers/local-stack.ts`). Ces tests « vieillissent » un code en reculant d’une heure `auth.users.confirmation_sent_at` dans le conteneur de la base.

### Récupération et modification du mot de passe : ce que fait l’application (phase 12)

- **Un code, pas un lien.** `requestPasswordResetAction` appelle `supabase.auth.resetPasswordForEmail` **sans `redirectTo`** : le modèle `recovery.html` contient `{{ .Token }}` (le code) et aucun lien. La page `/{langue}/reset-password` ouvre la saisie du code ; `verifyResetCodeAction` appelle `verifyOtp` (type `recovery`), `resetPasswordAction` appelle `updateUser`. Voir [../security.md](../security.md), section 6.3.
- **L’envoi se fait après la réponse.** Pour ne pas révéler l’existence d’un compte par la durée de la réponse (mesure locale du 21/11/2026 : 36 ms pour un compte existant, 7 ms pour un inconnu), l’appel au service est fait après la réponse ; une erreur passagère est retentée une fois, les autres sont journalisées (`password_reset_email_not_sent`, à superviser) et ne sont jamais montrées à l’utilisateur. **Un code qui n’arrive pas se diagnostique donc dans les journaux du serveur et dans ceux du service d’authentification, pas dans l’application.**
- **Notification de changement de mot de passe.** Envoyée par le service d’authentification quand le mot de passe change (réinitialisation et « Mon profil »), si la notification de sécurité « Password changed » est activée (`[auth.email.notification.password_changed]` en local ; tableau de bord en ligne). L’écran de confirmation promet ce message.
- **Compte non vérifié.** Un code de récupération valable confirme aussi l’adresse (vérifié en local).
- **Lire un code de réinitialisation en local.** Dans Mailpit, message « Votre code de réinitialisation Voiresto » (compte en français) ; les tests de parcours le lisent avec `waitForResetCode` (`tests/e2e/helpers/password-reset.ts`) et vieillissent un code en reculant d’une heure `auth.users.recovery_sent_at` (`ageRecoveryCodeInDatabase`).
## 4. Tester un environnement en ligne

1. Créer un compte d'essai avec une adresse que vous contrôlez.
2. Vérifier que l'e-mail arrive **en moins d'une minute**, **hors du dossier des courriers indésirables**, avec l'expéditeur attendu et un **code à six chiffres** (pas de lien).
3. Saisir le code : le compte est confirmé. Redemander un code : un nouveau message arrive ; l'ancien code n'est plus valable.
4. Contrôler dans l'en-tête du message (« afficher l'original ») que **SPF**, **DKIM** et **DMARC** sont à « pass ».
5. Supprimer le compte d'essai.

## 5. Dépannage

| Symptôme | Cause probable et remède |
| --- | --- |
| Aucun e-mail en préproduction ou en production | SMTP personnalisé non activé (limite de quelques messages par heure), identifiants invalides, ou domaine d'expéditeur non vérifié chez le fournisseur |
| L'inscription affiche « Une erreur est survenue » | Lire le journal d'authentification : `npx supabase logs --remote=<référence du projet> --service auth --since 30m --search signup`, puis les trois lignes suivantes (toutes rencontrées en production le 02/12/2026) |
| Journal Auth : `context deadline exceeded` (statut 504) après dix secondes | Port SMTP faux (584 saisi au lieu de 587) : le serveur ne répond pas |
| Journal Auth : `535 5.7.8 Authentication failed` | Identifiant ou mot de passe faux. L'identifiant est le **Login SMTP** de Brevo (`…@smtp-brevo.com`), ni le nom d'expéditeur ni l'adresse du compte ; le mot de passe est une **clé SMTP** |
| Journal Auth : `525 5.7.1 Unauthorized IP address` | Brevo bloque les adresses inconnues pour les clés SMTP. Les adresses d'envoi de Supabase et de Vercel changent : désactiver ce blocage **pour les clés SMTP seulement** (Brevo : Security, Authorized IPs). Conséquence : la clé SMTP est alors la seule protection ; en cas de fuite, la supprimer et en créer une autre |
| Le message contient un lien et pas de code | Modèle d'e-mail non personnalisé dans le tableau de bord : coller le contenu de `supabase/templates/*.html` |
| Le message arrive en courrier indésirable | SPF, DKIM ou DMARC manquants ou invalides sur le domaine |
| « Code invalide ou expiré » | Plus de dix minutes écoulées, ou un renvoi a invalidé l'ancien code : demander un nouveau code |
| Aucun message dans Mailpit (local) | La pile locale n'est pas démarrée (`npm run db:start`), ou le service `[local_smtp]` est désactivé dans `supabase/config.toml` |


## 4. E-mails de notification de l’application (phase 19)

Deux circuits d'envoi **distincts** :

| Circuit | Messages | Où se règle le SMTP |
| --- | --- | --- |
| **Supabase Auth** | Codes de vérification, réinitialisation du mot de passe, notification de changement de mot de passe | Tableau de bord Supabase (section 3 ci-dessus) |
| **L'application** | Rappels J-7, J-3 et J-1 avant l'expiration d'un abonnement, expiration ([cron.md](cron.md)) | Variables d'environnement `SMTP_*` du projet Vercel (ci-dessous) |

Le même **service d'envoi** peut servir aux deux (mêmes identifiants SMTP saisis aux deux endroits). Tout service transactionnel avec authentification SMTP convient, aucun code n'en dépend : le prestataire se change en modifiant les variables `SMTP_*`.

### Prestataire retenu : Brevo (25/11/2026)

Choix fait par l'assistant, décision déléguée par le propriétaire (question ouverte 22 de [../architecture.md](../architecture.md)), d'après une comparaison des offres relevées le 25/11/2026 (chiffres à reconfirmer sur la page des tarifs au moment de l'inscription) :

| Offre | Gratuit | Limite | SMTP | Remarques |
| --- | --- | --- | --- | --- |
| **Brevo** (retenu) | Sans limite de durée | **300 e-mails par jour** | Oui, relais SMTP inclus | Société française, serveurs dans l'Union européenne (France, Allemagne, Belgique) ; guide d'intégration avec Supabase ; payant dès environ 9 $ par mois, sans plafond quotidien |
| Mailjet | Sans limite de durée | 6 000 par mois, **200 par jour** | Oui | Société française ; payant dès environ 9 $ (8 000 par mois) ; plafond quotidien plus bas |
| Resend | Oui | **100 par jour** (environ 3 000 par mois) | Oui | Plafond bas, payant à 20 $ par mois pour 50 000 ; plus orienté interface de programmation |
| Amazon SES | Pas de quota gratuit fixe | 0,10 $ les 1 000 (tarification à la carte) | Oui | Le moins cher à grande échelle, mais compte AWS, **bac à sable au départ** (200 messages par 24 heures, destinataires vérifiés) et demande d'accès à la production (24 à 96 heures) : plus technique |

**Pourquoi Brevo :** le plafond gratuit le plus haut (300 par jour) suffit largement au départ (rappels, expiration, codes de vérification), l'offre payante d'entrée est peu chère et sans plafond quotidien, hébergement et société dans l'Union européenne (comme la base de production), interface et assistance en français, et un guide officiel pour Supabase. **Solution de repli :** Mailjet (même principe) ou Amazon SES (plus tard, à fort volume). **Points à vérifier à l'inscription** (non confirmés par une page officielle lue pendant la comparaison) : validation éventuelle du compte avant le premier envoi, présence ou non d'un pied de page Brevo sur les e-mails transactionnels du plan gratuit. **Limite à surveiller :** les 300 e-mails par jour sont **partagés** entre les codes de vérification de Supabase et les e-mails de l'application ; au-delà, passer au plan payant ou séparer les deux circuits (deux comptes ou deux prestataires).

**Réglages Brevo** (relevés dans la documentation officielle de Brevo) : relais `smtp-relay.brevo.com`, port **587** (ou 2525) en STARTTLS ou **465** en TLS dès la connexion ; identifiant = l'**identifiant SMTP** affiché dans « SMTP et API » (onglet SMTP), jamais le nom du relais ; mot de passe = une **clé SMTP** (pas une clé d'API), **affichée une seule fois** à sa création. Variables : `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` (adresse du domaine authentifié). **Authentification du domaine** (page « Domaines » de Brevo) : un enregistrement TXT « code Brevo » sur la racine, la clé **DKIM** (deux enregistrements CNAME `brevo1._domainkey` et `brevo2._domainkey`, ou un TXT, selon l'écran) et un enregistrement **DMARC** TXT sur `_dmarc` (un seul par domaine : si le domaine en a déjà un, ne pas le remplacer automatiquement). Brevo ne demande pas d'ajouter un SPF pour l'authentification du domaine. Les valeurs exactes sont affichées dans votre compte.

**Supabase Auth** (codes de vérification) : Authentication, **SMTP Settings** : mêmes hôte, port, identifiant et clé, adresse d'expéditeur et nom. **Dès que le SMTP personnalisé est activé, Supabase limite l'envoi à 30 messages par heure** : relever la valeur dans la page **Rate Limits** du projet. Supabase recommande de séparer les domaines d'envoi d'authentification et de marketing, et de configurer SPF, DKIM et DMARC.

Variables (voir [environments.md](environments.md)) : `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` (**ensemble**), `SMTP_USER` et `SMTP_PASSWORD` (**ensemble**), `SMTP_SECURE` (facultative : `true` si le port est 465). Hors serveur local, le **chiffrement est exigé** (TLS dès la connexion, ou STARTTLS obligatoire, TLS 1.2 au moins).

- **Texte seul**, dans la langue du restaurateur (`profiles.preferred_locale`), sujet sur une ligne, lien vers la page « Abonnements » ; l'adresse du destinataire n'est jamais écrite dans un journal.
- **Sans SMTP**, aucun e-mail ne part et la tâche le dit (`emailsSkipped: "smtp_not_configured"`) ; les notifications dans l'application fonctionnent. Les e-mails restent en attente et partent dès que le SMTP est configuré, **s'ils ont moins de trois jours**.
- **Avant l'ouverture au public** : domaine d'expéditeur vérifié chez le prestataire (SPF, DKIM, DMARC), adresse `SMTP_FROM` sur ce domaine, essai réel vers une vraie boîte (spams compris), limites d'envoi du compte adaptées.
