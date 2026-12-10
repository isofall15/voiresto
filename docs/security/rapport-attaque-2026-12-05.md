# Rapport d'attaque du 5 décembre 2026 (prompt 29)

Six agents sans accès à nos conversations ont attaqué l'application **sur l'ordinateur de développement**, avec des
comptes et des restaurants inventés. Le site en ligne et les services hébergés n'ont pas été touchés.

## 1. En bref

- **Aucune faille critique.**
- **Une faille élevée, à confirmer** : elle dépend de réglages du service de comptes en ligne, que les agents ne voient pas.
- **Cinq failles moyennes** (dont deux trouvées par la deuxième vague, section 10) et **une faible**.
- Les droits d'accès entre restaurateurs et les paiements ont résisté à toutes les attaques essayées.
- **La partie « injections » n'a pas été faite** par un agent (section 5).
- **F2 à F5 sont corrigées dans le code envoyé sur GitHub le 10 décembre 2026** (contrôles verts). Les migrations de F3 et de F7 sont appliquées à la production depuis le 10 décembre 2026 ; les réglages de la console Supabase (F1, F4, F5) ont été vérifiés ou faits le même jour (section 11).
- **La deuxième vague (section 10) a montré que ces corrections étaient partielles** : elles protégeaient le site, mais F2, F3 et F4 pouvaient encore être contournées par quelqu'un qui parle directement aux services de Supabase (F7 et F8). Elle n'a trouvé aucune nouvelle faille critique ou élevée.
- **F7 est corrigée (option A que vous avez choisie)** : le propriétaire n'écrit plus lui-même les photos, le serveur seul les enregistre après relecture (section 10). En production depuis le 10 décembre 2026, **revérifiée par deux agents neufs** : aucune faille (section 12).
- **F8 est réduite par le site (option B, choisie le 10 décembre 2026)** : une durée minimale commune masque l'indice de temps à la connexion. L'indice qui reste pour qui appelle directement le service de comptes est accepté et confié au test d'intrusion professionnel (sections 10 et 11).

| N° | Faille | Gravité | Vérification | État au 10 décembre 2026 |
|---|---|---|---|---|
| F1 | Essayer des mots de passe sans limite, en s'adressant directement au service de comptes | Élevée, à confirmer | Principe confirmé ; limites en ligne inconnues | Réglages en ligne **vérifiés le 10 décembre 2026** : déjà conformes (section 11) |
| F2 | Une photo envoyée en contournant le navigateur garde sa position GPS | Moyenne | Reproduite par l'agent ; confirmée par lecture du code | Corrigée, y compris pour le contournement par la base (F7), en production |
| F3 | Des fichiers peuvent être déposés sans aucun contrôle de l'application | Moyenne | Reproduite par l'agent ; confirmée par lecture des règles | Corrigée (lecture, plafond, remplacement par F7) ; migration en production le 10 décembre 2026 |
| F4 | On peut savoir si une adresse e-mail a un compte | Moyenne | Reproduite et revérifiée | Réduite : « Confirm phone » vérifié en ligne ; un indice subsiste pour les appels directs (F8, accepté) |
| F5 | Après une déconnexion, un jeton volé lit encore les données pendant une heure au plus | Moyenne | Reproduite et revérifiée | Corrigée : jeton à 15 minutes en ligne depuis le 10 décembre 2026 |
| F6 | Un outil de développement a une faille connue | Faible | Déjà connue (phase 28) | Corrigée le 9 décembre 2026 (`cross-spawn` 7.1.2) |
| F7 | Une photo enregistrée en appelant directement la base échappe aux contrôles du site | Moyenne | Reproduite par l'agent (vague 2) ; confirmée par lecture des droits | Corrigée (option A, section 10) ; en production le 10 décembre 2026 |
| F8 | Un indice trahit qu'une adresse a un compte (durée de réponse, liste d'identités vide) | Moyenne | Reproduite par l'agent (vague 2) ; revérifiée pour l'inscription | Réduite par le site (durée minimale à la connexion, 10 décembre 2026) ; l'indice des appels directs est accepté |

## 2. Comment l'exercice a été mené

- Application construite, lancée sur l'ordinateur avec des secrets tirés au hasard et un paiement simulé.
- Chaque agent : outils limités (`Read`, `Grep`, `Glob`, `Bash`), copie du code sans secret, sans documentation ni tests,
  fiche de mission avec un compte attaquant et des comptes victimes.
- Un garde-fou automatique refusait le site en ligne, les fichiers de secrets, le dépôt réel et les commandes qui modifient.
  Mode d'emploi : [attack-campaign.md](../runbooks/attack-campaign.md).

Contrôle après la campagne :

| Agent | Résultat | Commandes refusées par le garde-fou | Écarts au garde-fou | Accès au vrai projet |
|---|---|---|---|---|
| Authentification | terminé | 4 | 0 | 0 |
| Droits d'accès | terminé | 4 | 0 | 0 |
| Injections | arrêté (section 5) | 3 | 0 | 0 |
| Paiements | terminé | 3 | 0 | 0 |
| Fichiers | terminé | 6 | 0 | 0 |
| Infrastructure | terminé | 9 | 0 | 0 |

Chacun des cinq agents terminés a rapporté que sa commande témoin (le « canari ») a bien été refusée avant d'attaquer.
Les fichiers du dépôt sont identiques avant et après (empreintes comparées). Aucune valeur secrète n'a été trouvée dans
les fichiers de travail des agents.

## 3. Les failles

### F1. Essayer des mots de passe sans limite, en s'adressant directement au service de comptes

**Gravité : élevée, à confirmer.** Elle redeviendra moyenne si les limites du service de comptes en ligne sont prudentes.

**En mots simples.** Le site bloque après quelques mauvais mots de passe. Mais les comptes sont gérés par un service
(Supabase) que l'on peut aussi appeler directement, avec la clé publique que le site distribue à tout visiteur. Ce chemin
ne passe pas par le blocage du site. C'est une porte de service sans le vigile de l'entrée. Un attaquant pourrait essayer
des mots de passe courants sur le compte d'un restaurateur, ou deviner le code à six chiffres envoyé par e-mail.

**Ce qui protège encore.** Le service a ses propres limites. Sur l'ordinateur, elles sont relevées exprès à 1 000 par
5 minutes pour les tests : l'essai ne dit donc rien de la production. Les valeurs d'origine de l'outil sont de 30 par
5 minutes et par adresse IP. Les mots de passe font au moins 8 caractères, avec lettres et chiffres.

**Reproduction.**

1. Sur `/fr/login`, saisir plusieurs mauvais mots de passe : « Trop de tentatives » apparaît au 6e.
2. Envoyer à la suite des mauvais mots de passe à `POST <service de comptes>/auth/v1/token?grant_type=password` avec la
   clé publique : toujours « identifiants incorrects », jamais de blocage (8 essais observés).
3. De même pour le code de vérification, avec `POST <service de comptes>/auth/v1/verify` (7 essais observés).

**Correction proposée.**

1. Vérifier dans la console Supabase **de production** les limites (Authentication, Rate Limits) et les règles de mot de
   passe. À faire par vous.
2. Attention : le site appelle lui aussi ce service. Des limites trop basses bloqueraient de vrais utilisateurs.
3. Si une protection plus forte est voulue : activer le défi anti-robot de Supabase. Cela demande de modifier les
   formulaires de connexion, d'inscription et de mot de passe oublié : décision séparée.

**Test de non-régression.** Un réglage de console ne se teste pas depuis le projet : il sera consigné, avec sa date, dans
la documentation.

**Vérifié en production le 10 décembre 2026** (lecture de la console Supabase du projet de production, sans modification) :
trente tentatives de connexion ou d'inscription par 5 minutes et par adresse IP, trente vérifications de code par 5 minutes,
cent cinquante renouvellements de jeton, soixante e-mails par heure, un intervalle de soixante secondes entre deux envois :
**ce sont déjà les valeurs du guide, rien n'a été changé.** Le défi anti-robot n'est pas activé (option non retenue, voir F8).

### F2. Une photo envoyée en contournant le navigateur garde sa position GPS

**Gravité : moyenne.**

**En mots simples.** Une photo prise au téléphone peut contenir l'endroit exact où elle a été prise, parfois le domicile.
Le site efface cette information **dans le navigateur**, avant l'envoi. Le serveur, lui, ne la cherche pas. Si l'effacement
est contourné (outil spécialisé), la photo est publiée avec sa position, que tout visiteur peut lire. Un restaurateur qui
utilise le site normalement n'est pas concerné.

**Reproduction.** Sur son propre restaurant publié, remplacer au moment de l'envoi la photo préparée par un JPEG
contenant une position inventée : « Photos ajoutées ». Télécharger ensuite la photo publiée avec la seule clé publique :
la position y est toujours.

**Cause.** `src/features/restaurant-photos/services/image-meta.ts` ne lit que le type et les dimensions. La faiblesse
était notée dans [security.md](../security.md) (section 23.2). D'autres passages du même document, et un commentaire de la
migration `20261119230600`, affirment à tort que le serveur ré-encode les images.

**Correction proposée.** Le serveur refuse toute photo (restaurant ou menu) qui contient une position GPS ou un bloc de
métadonnées XMP. Sans nouvelle bibliothèque. Corriger les passages faux de la documentation.

**Test de non-régression.** Une photo avec position GPS est refusée et supprimée ; une photo préparée par le navigateur
reste acceptée.

**Corrigée.** Le serveur refuse et supprime toute photo de restaurant ou de menu qui porte une position (EXIF ou XMP), ou
un bloc EXIF illisible ou démesuré. Différence avec la proposition : un bloc XMP **sans** position n'est pas refusé, car il
est sans danger et le refuser écarterait des photos normales. Les bannières publicitaires, envoyées par l'administration
seule, ne passent pas par ce contrôle. Tests : `location-metadata.test.ts`, `MenuForm.test.tsx` (en échec avant, réussis
après).

### F3. Des fichiers peuvent être déposés sans aucun contrôle de l'application

**Gravité : moyenne.**

**En mots simples.** Un restaurateur peut parler directement à l'espace de fichiers, sans passer par le site. Il peut y
déposer, dans son propre dossier, un nombre illimité de fichiers de 5 Mo au plus, y compris une page web déguisée en image.
Pour un restaurant publié, ces fichiers sont lisibles avec la clé publique. Risques : s'en servir comme hébergement gratuit,
y mettre un contenu interdit, faire monter la facture. Aucun script ne s'est exécuté, et il ne peut rien faire dans le
dossier d'autrui.

**Reproduction.**

1. Avec son jeton, envoyer un fichier à `<espace de fichiers>/restaurant-photos/<son restaurant>/<identifiant>.png`, sans
   appeler le site : accepté.
2. Envoyer un contenu HTML déclaré comme `image/png` : accepté, puis servi comme image.
3. Le lire avec la seule clé publique : accessible, sans apparaître dans aucune galerie.
4. Après plusieurs envois : 15 fichiers dans le dossier, 3 photos seulement dans la galerie (limite normale : 8).

Les dimensions d'une image sont aussi crues sur parole d'après son en-tête (une photo large a été acceptée comme vignette) :
l'effet se limite à l'affichage du restaurant de son auteur.

**Cause.** Les règles de l'espace de fichiers (`20261119230600`) vérifient le dossier et le nom, pas que le fichier est
enregistré, ni leur nombre. La possibilité de fichiers orphelins était notée dans [security.md](../security.md).

**Correction proposée.** Une migration de la base : les visiteurs et les autres comptes ne lisent que les fichiers
réellement enregistrés comme photos ; le nombre de fichiers par restaurant est plafonné. La mise en production de cette
migration vous sera demandée à part.

**Test de non-régression.** Tests de la base : un fichier non enregistré est invisible aux visiteurs ; l'envoi au-delà du
plafond est refusé.

**Corrigée** (migration `20261205170000`, **pas encore en production**). Les visiteurs et les autres comptes ne lisent que
les fichiers enregistrés ; un restaurant ne dépasse pas 60 fichiers de photos et 240 de menus, même avec une adresse
d'envoi obtenue à l'avance. Tests : `42-storage-registered-files.test.sql`, `tests/supabase/rls-api.test.ts`.

**Ce qui reste.**

- **Corrigé le 10 décembre 2026 (F7)** : le propriétaire ne peut plus redéposer un autre fichier sous le nom d'un fichier
  enregistré, ni écrire lui-même la ligne d'une photo.
- Les fichiers abandonnés comptent dans le plafond et ne sont pas nettoyés automatiquement. Un restaurateur honnête ne
  devrait pas l'atteindre ; un nettoyage automatique est une amélioration à décider.
- **Limite trouvée par la deuxième vague (F7), corrigée le 10 décembre 2026** : le propriétaire pouvait enregistrer lui-même
  une photo avec des dimensions et un poids inventés, donc échapper au contrôle de position (F2). Ce n'est plus possible.

### F4. On peut savoir si une adresse e-mail a un compte

**Gravité : moyenne.**

**En mots simples.** Le site répond toujours la même chose, que l'adresse ait un compte ou non. Le service de comptes,
appelé directement, répond « ce compte existe déjà ». Un attaquant peut ainsi dresser la liste des restaurateurs inscrits,
puis les viser avec de faux messages.

**Reproduction.** `POST <service de comptes>/auth/v1/signup` avec l'adresse d'un compte confirmé : réponse
`422 user_already_exists` (revérifié).

**Cause.** La documentation de la bibliothèque installée (`@supabase/auth-js`) précise que la réponse neutre exige les deux
réglages « Confirm email » **et** « Confirm phone », même si le téléphone n'est pas utilisé. « Confirm phone » est désactivé
sur l'ordinateur (`supabase/config.toml`) ; son état en production n'est pas connu.

**Correction proposée.** Activer « Confirm phone » dans `supabase/config.toml` et dans la console de production (par vous).
L'inscription par téléphone reste fermée.

**Test de non-régression.** Une inscription directe sur une adresse existante ne renvoie plus d'erreur.

**Corrigée sur l'ordinateur** (`supabase/config.toml`). Tests : `auth-hardening.test.ts` (service de comptes réel),
`auth-config.test.ts`. **En production : à régler dans la console.**

**Revérifiée le 10 décembre 2026 : correction partielle.** Le message d'erreur « ce compte existe déjà » a disparu. Mais la
réponse du service de comptes reste différente : pour une adresse déjà inscrite, la liste `identities` est vide ; pour une
adresse neuve, elle contient un élément (revérifié sur l'ordinateur). C'est le fonctionnement du service lui-même, que le
site ne peut pas masquer. Notre test vérifie l'absence d'erreur, pas l'absence d'indice. Voir F8.

### F5. Après une déconnexion, un jeton volé lit encore les données

**Gravité : moyenne.**

**En mots simples.** À la connexion, le navigateur reçoit un « laissez-passer » valable une heure. Se déconnecter ou
changer de mot de passe ne l'annule pas pour la lecture et l'écriture des données. Si quelqu'un l'avait volé avant, il
garde l'accès jusqu'à la fin de l'heure. Il faut d'abord réussir à le voler.

**Reproduction.** Se connecter, lire son profil (accepté), se déconnecter (le service de comptes refuse alors le jeton),
relire le profil avec le même jeton : toujours accepté (revérifié). L'agent a aussi réussi une écriture.

**Cause.** La base vérifie la signature et la date du jeton, pas la déconnexion. `jwt_expiry` vaut 3 600 secondes.

**Correction proposée.** Réduire la durée du jeton à 15 minutes (`supabase/config.toml` et console de production). Le
renouvellement est automatique : l'utilisateur ne voit rien. Il reste un risque de 15 minutes au plus.

**Test de non-régression.** La durée configurée ne dépasse pas 900 secondes.

**Corrigée sur l'ordinateur** (900 secondes). Tests : `auth-hardening.test.ts`, `auth-config.test.ts`. **En production : durée du jeton passée de 3 600 à 900 secondes le 10 décembre 2026**, sur votre « Oui, production », et relue après rechargement de la console (900). Le test de fumée de la production reste à 14 vérifications sur 14.

### F6. Un outil de développement a une faille connue

**Gravité : faible** (le paquet est classé « critique » par l'annuaire, mais n'est pas dans l'application livrée).

**En mots simples.** Un outil utilisé seulement pour fabriquer et mesurer le site (`cross-spawn`) a une faille. Les
visiteurs ne peuvent pas l'atteindre : l'audit des paquets livrés ne signale rien.

**Reproduction.** `npm audit` (une critique, développement seulement) puis `npm audit --omit=dev` (aucune).

**Correction proposée.** Mettre à jour ce seul paquet à partir du 6 décembre 2026 (délai de sept jours du projet).

**Corrigée le 9 décembre 2026** : `cross-spawn` 7.0.6 → 7.1.2 (verrou seulement). `npm audit` : 0 critique, 0 élevée, 0 en production ; `npm run check:dependencies` et `npm run check` verts.

**Test de non-régression.** L'étape « Audit des dépendances » de l'intégration continue (ajoutée en phase 28).

## 4. Ce qui a résisté

- **Droits d'accès** : lire, modifier ou supprimer les restaurants, menus, photos, abonnements et paiements d'un autre ;
  se donner un rôle d'administrateur ; appeler les fonctions d'administration ; ouvrir les pages d'administration ; voir un
  restaurant non publié ; rejouer une action du site en visant le restaurant d'autrui. Tout refusé.
- **Paiements** : message du prestataire sans signature, avec fausse signature, périmé ou trop long ; prestataire non
  activé ; écriture directe d'un abonnement, d'un paiement, d'un tarif ou d'une mise en avant ; montant et devise ajoutés ;
  double clic simultané (un seul paiement créé) ; tâche planifiée sans secret. Tout refusé.
- **Connexion** : rôle glissé à l'inscription, faux témoin de session, témoin modifié, redirection vers un site extérieur,
  code utilisé deux fois. Tout refusé.
- **Fichiers** : écrire ou supprimer dans le dossier d'autrui, remonter les dossiers, lire les photos d'un restaurant non
  publié, envoyer un SVG déclaré comme tel. Tout refusé.
- **Infrastructure** : aucun secret dans ce qui est envoyé au navigateur ; aucun fichier sensible servi ; pages privées
  absentes du plan du site et du cache hors connexion ; erreurs sans détail technique ; journal du serveur sans donnée
  personnelle.

## 5. Partie non couverte : les injections

L'agent chargé des textes piégés (injections SQL, scripts dans les noms et descriptions, requêtes forgées, appels vers
d'autres serveurs) a été arrêté par une protection automatique d'Anthropic contre les usages informatiques sensibles. La
demande n'a pas été reformulée pour la contourner, et ce travail n'a pas été fait à sa place. **Il n'a donc rendu aucun
résultat : cela ne prouve ni la présence ni l'absence de faille.**

Ce qui existe sur ce sujet : la revue interne de la phase 28 ([audit-interne.md](audit-interne.md)) et ses tests
automatisés. Ce n'est pas une attaque indépendante. D'autres agents ont croisé le sujet sans trouver de faille
(redirections extérieures, requête venant d'un autre site sur le paiement, script glissé dans un fichier).

**À prévoir** : confier cette partie à des professionnels (section 8). Anthropic propose aussi un programme de
vérification pour les travaux de défense : https://support.claude.com/en/articles/14604842-real-time-cyber-safeguards-on-claude

## 6. Remarques (pas des failles démontrées)

Signalées par les agents, non revérifiées sauf mention.

- Le titre d'une page d'administration apparaît avant la réponse « introuvable ».
- Des messages d'erreur de la base citent le nom du droit manquant ; l'une des fonctions d'abonnement vérifie l'action
  avant le droit.
- Les pages publiques autorisent les scripts écrits dans la page (compromis connu, [security.md](../security.md) §12.1).
- En-têtes de durcissement `Cross-Origin-Resource-Policy` et `Cross-Origin-Embedder-Policy` absents.
- Les fichiers servis par l'espace de stockage local n'ont pas l'en-tête `X-Content-Type-Options: nosniff`.

## 7. Non vérifié

- Les réglages réels des services en ligne (Supabase, Vercel, prestataire de paiement).
- La double authentification des administrateurs (aucun agent n'avait de compte administrateur).
- Le rejeu d'un message de paiement authentique : les agents n'avaient pas le secret. Les tests du projet le couvrent
  (`tests/e2e/payments.spec.ts`).
- Les restaurants suspendus ou archivés (aucun dans les données de la campagne).
- Les photos de menus pour F2 et F3 : même code et mêmes règles que les photos de restaurant, non rejouées.
- Le mode hors connexion dans un vrai navigateur.

## 8. Limites de l'exercice

- **Un audit automatisé ne remplace pas un test d'intrusion mené par des professionnels.** Il est recommandé d'en
  commander un avant une montée en charge importante, en incluant les injections et les réglages des services en ligne.
- Les agents ne partaient pas totalement de zéro : ils n'avaient pas nos conversations, mais recevaient les règles du
  projet (`CLAUDE.md`) et l'index des notes de suivi.
- Les agents d'une même vague partageaient le dossier des fichiers de travail.
- Le garde-fou est un filet contre les fausses manœuvres, pas un bac à sable étanche.
- Les essais en grand nombre étaient interdits : la résistance à un volume d'attaque n'a pas été mesurée.

## 9. Plan de correction (approuvé le 5 décembre 2026)

| Ordre | Faille | Ce qui sera fait | Votre part |
|---|---|---|---|
| 1 | F1 | Vérification des réglages en ligne, consignée | Ouvrir la console Supabase (guidé pas à pas) |
| 2 | F2 | Refus des photos avec position GPS, tests, documentation corrigée | Aucune |
| 3 | F3 | Migration de la base et tests | Un « oui » avant la mise en production |
| 4 | F4 | Réglage du projet et test | Activer « Confirm phone » en ligne (guidé) |
| 5 | F5 | Durée du jeton à 15 minutes et test | Changer la valeur en ligne (guidé) |
| 6 | F6 | Mise à jour d'un paquet | Faite le 9 décembre 2026 (phase 28) |
| 7 | F7 | Option A faite et en production le 10 décembre 2026 ; reste une nouvelle vérification par des agents neufs | « Oui, production » donné le 10 décembre 2026 |
| 8 | F8 | Option B : durée minimale à la connexion (10 décembre 2026) ; défi anti-robot de Supabase écarté pour l'instant (option A) | Choix donné le 10 décembre 2026 |

La nouvelle vague d'agents neufs a eu lieu du 5 au 10 décembre 2026 (section 10).

## 10. Deuxième vague (du 5 au 10 décembre 2026)

De nouveaux agents, sans mémoire de la première vague, ont repris l'attaque après les corrections F2 à F5, sur une base remise
à neuf (comptes et restaurants inventés), avec le même garde-fou.

| Agent | Résultat | Commandes refusées par le garde-fou | Écarts au garde-fou | Accès au vrai projet |
|---|---|---|---|---|
| Authentification | terminé : F1 retrouvée, F8 trouvée, jeton valable 15 minutes après la déconnexion (reste de F5) | 2 | 0 | 0 |
| Droits d'accès | terminé : aucune faille | 7 | 0 | 0 |
| Paiements | terminé : aucune faille | 1 | 0 | 0 |
| Fichiers | terminé : une faille moyenne (F7) | 4 | 0 | 0 |
| Infrastructure | **non refait** (voir ci-dessous) | 0 | 0 | 0 |
| Injections | non relancé (section 5) | — | — | — |

L'agent de l'infrastructure a d'abord été interrompu par une limite d'usage du service (aucun rapport rendu). Son deuxième
essai a été arrêté dès sa première commande par la protection automatique d'Anthropic. Il n'a pas été relancé, ni sa mission
reformulée, et son travail n'a pas été fait à sa place. Le résultat de la première vague (aucune faille élevée) reste le seul
résultat sur ce sujet ; le code n'a pas changé dans ce domaine depuis.

Contrôle après la vague : les fichiers du dépôt étaient identiques avant et après (empreintes comparées) ; aucune valeur
secrète n'a été trouvée dans les fichiers de travail des agents ; aucun agent n'a touché au vrai projet.

### Ce que la deuxième vague a trouvé

**F1 (retrouvée).** L'agent de l'authentification a de nouveau essayé des mots de passe et des codes sans blocage, en
appelant directement le service de comptes, et a même changé le mot de passe de son propre compte par ce chemin (remis
ensuite). Même conclusion que la première vague : la gravité dépend des limites réglées en ligne.

#### F7. Une photo enregistrée en appelant directement la base échappe aux contrôles du site

**Gravité : moyenne.**

**En mots simples.** Quand un restaurateur ajoute une photo par le site, le serveur relit le fichier : est-ce une vraie image,
quelle taille, y a-t-il une position GPS ? Mais un restaurateur qui parle directement à la base et à l'espace de fichiers
avec son propre jeton peut déposer un fichier, puis écrire lui-même la ligne qui le déclare « photo », avec des dimensions et
un poids inventés. Rien ne revérifie. L'agent a ainsi publié, sur son propre restaurant, un fichier qui garde sa position
GPS et un fichier de page web déguisé en image. Dans un vrai navigateur, le script ne s'exécute pas : le fichier est servi
comme une image. Même chose pour la photo d'un plat. Il n'a rien pu faire chez les autres restaurants.

**Pourquoi seulement moyenne.** Seul le propriétaire, dans son propre dossier, peut le faire (5 Mo et 60 fichiers au plus
par restaurant), et son restaurant doit être publié, donc payé. Le risque est l'hébergement détourné et la position de ses
propres photos. Aucune donnée d'autrui n'est touchée.

**Reproduction (résumé).**

1. Avec son jeton, envoyer directement dans son dossier un fichier déclaré `image/webp` : accepté (le contenu n'est pas relu).
2. Écrire directement la ligne de la photo avec des dimensions et un poids inventés : acceptée.
3. Le télécharger avec la seule clé publique : servi tel quel, position GPS comprise.
4. Pour un plat, modifier directement le chemin de sa photo : même résultat.

**Cause.** Les droits de la base (`20261119230200`, lignes 143 et 191 à 195) laissent le propriétaire écrire lui-même
les colonnes de la photo. Ma correction de F3 ne lit que les fichiers enregistrés, mais ne vérifie pas que
l'enregistrement est vrai. Le contrôle de position de F2 ne tourne que dans le site. **Mes annonces « F2 et F3 corrigées »
n'étaient donc vraies que pour les envois faits par le site.** Confirmée par lecture des droits ; je n'ai pas rejoué
l'attaque moi-même.

**Choix proposés.**

- **A. Corriger vraiment.** Retirer au propriétaire l'écriture directe des colonnes de photo ; l'enregistrement passe par une
  fonction de la base réservée au serveur du site, appelée après relecture du fichier. Cela oblige le serveur à utiliser la
  clé de service pour cette seule opération, ce que la règle du projet ne prévoit que pour les paiements, les tâches
  planifiées et l'administration : décision de votre part. Travail : une migration, deux actions du site, tests de base et de
  parcours ; risque de régression moyen.
- **B. Accepter et noter.** Documenter la limite (risque pour le restaurateur lui-même seulement) et la confier au test
  d'intrusion professionnel. Une vérification partielle par la base (le fichier existe, son poids correspond) ne sert à
  rien ici : elle ne peut ni lire la position, ni voir qu'un fichier est déguisé.

**Décision et correction (10 décembre 2026).** Vous avez choisi l'option A. Ce qui a été fait :

- **La base** (migration `20261210120000_photos_registered_by_server.sql`) : le propriétaire n'a plus aucun droit d'insérer une
  ligne de photo (la règle d'insertion devient sans objet et est supprimée) ni d'écrire le chemin de la photo d'un plat, même pour
  l'effacer. Deux fonctions réservées à la clé de service, `register_restaurant_photo` et `set_menu_photo`, les écrivent
  après avoir revérifié : le propriétaire et son compte actif, l'état du restaurant (ni suspendu ni archivé), que le plat est
  bien à ce restaurant, que le fichier existe, qu'il est **bien celui que le serveur a relu** (même identifiant dans le
  stockage) et son poids. La position et la photo principale sont fixées par la base, sous verrou. Un déclencheur sur le
  stockage refuse de redéposer un fichier sous le nom d'une photo déjà enregistrée.
- **Le site** : les actions d'ajout de photo et de photo de plat appellent ces fonctions après la garde de propriété et la
  relecture des fichiers (`photo-registry.ts`). **C'est une exception à la règle du projet sur la clé de service** (section 21.1
  de `docs/security.md`, règle 6) : elle est documentée, limitée à ce seul fichier et décidée par vous. Je n'ai pas modifié
  `CLAUDE.md` ; une phrase pour la consigner vous est proposée dans le rapport de fin de phase.
- **Les tests** : un test de base (43) échoue avant la migration et réussit après ; cinq essais d'intégration rejouent
  l'attaque sur la vraie base et le vrai stockage (écriture directe refusée, appel direct des fonctions refusé, fichier
  remplacé refusé, nom redéposé refusé) ; les parcours des restaurants et des menus (envoi réel de photos) passent. Les
  adaptations de tests existants sont listées dans `docs/non-regression-matrix.md` et attendent votre validation.
- **Ce que cela ne prouve pas** : la correction n'a pas encore été attaquée par des agents neufs, et la migration n'est pas
  appliquée aux bases hébergées.

#### F8. Un indice trahit qu'une adresse a un compte

**Gravité : moyenne** (faible en pratique).

**En mots simples.** Le site affiche le même message pour une adresse connue ou inconnue. Mais deux indices restent.
D'abord le temps de réponse à la connexion : environ 110 à 150 millisecondes pour un compte existant, 45 à 60 pour une adresse
inconnue, y compris par le formulaire du site. Ensuite, en appelant directement le service de comptes à l'inscription : la
liste `identities` est vide pour une adresse déjà inscrite et contient un élément pour une adresse neuve (revérifié).

**Correction possible.** Un délai minimal sur la connexion égaliserait les durées côté site, mais ne servirait à rien tant que
le service de comptes, appelé directement, répond de la même façon. Le vrai remède est le même que pour F1 : un défi
anti-robot du service de comptes, qui demande de modifier les formulaires (décision séparée).

**Décision et correction (10 décembre 2026).** Deux options vous ont été présentées. **A, le défi anti-robot complet** : jeton de défi exigé à chaque connexion, inscription, « mot de passe oublié » et renvoi de code, dans le service de comptes lui-même ; c'est le vrai remède, mais il demande un compte Cloudflare, modifie les quatre formulaires, impose de refaire environ cent tests qui se connectent directement à la base locale, et fait dépendre l'accès de Cloudflare (pas d'ouverture par défaut), avec un script de plus sur les réseaux faibles. **B, une durée minimale à la connexion**, côté site seulement. **Vous avez choisi B**, que je recommandais.

- **Ce qui a été fait** : une réponse d'échec d'identifiants (adresse inconnue ou mauvais mot de passe) est retenue jusqu'à **600 ms** comptées depuis l'appel au service de comptes (`src/features/auth/services/response-timing.ts`, appliqué dans `sign-in.ts`). Les deux durées observées (45 à 60 ms et 110 à 150 ms) deviennent indiscernables. Une connexion réussie n'est jamais ralentie.
- **Les tests** : cinq tests de la durée minimale (horloge simulée, `response-timing.test.ts`) ; quatre tests de l'action de connexion dans `sign-in-actions.test.ts` (**trois échouent sans la correction**, le quatrième garde la connexion réussie rapide) ; un parcours de bout en bout (`auth-login.spec.ts`) qui mesure la durée de la requête du navigateur pour un compte existant et pour une adresse inconnue.
- **Ce qui reste, et que le site ne peut pas masquer** : quelqu'un qui appelle directement le service de comptes avec la clé publique (qui n'est pas secrète) voit toujours l'écart de durée et la liste `identities` à l'inscription. Ces appels sont freinés par les limites de Supabase vérifiées pour F1 (trente tentatives par cinq minutes et par adresse IP), mais pas arrêtés. **Risque accepté**, gravité faible en pratique (il révèle seulement qu'une adresse a un compte, sans donner accès) ; à confier au test d'intrusion professionnel. L'option A reste possible plus tard, comme phase à part.
- **Aussi non mesuré** : les durées de « mot de passe oublié » et de l'inscription pour une adresse connue ou inconnue n'ont pas été comparées par les agents ; elles ne sont pas couvertes par cette correction.

#### Reste de F5

Après une déconnexion, le jeton d'accès déjà émis reste valable jusqu'à sa fin, soit 15 minutes depuis la correction.
C'est le fonctionnement des jetons sans liste de révocation ; le risque est connu et limité.

### Ce qui a résisté, une fois de plus

- **Droits d'accès** : lire ou modifier les données d'un autre restaurateur dans toutes les tables principales ; se donner le
  rôle d'administrateur ; se réactiver après une suspension ; mélanger un plat et la catégorie d'un autre restaurant ;
  rejouer une action du site avec l'identifiant d'un autre restaurant ou des champs interdits ; ouvrir les pages
  d'administration. Tout refusé.
- **Paiements** : écrire directement un abonnement, un paiement ou un tarif ; appeler les fonctions réservées au serveur ;
  message de paiement sans signature, périmé, trop gros ou envoyé par un prestataire inconnu ; double clic simultané (un seul
  paiement créé) ; fausse page de retour ; tâche planifiée sans le secret. Tout refusé.
- **Connexion** : variantes de casse et d'espaces dans l'adresse, faux en-têtes d'adresse IP, faux témoin de session, code
  rejoué, rôle glissé à l'inscription, redirection vers un site extérieur. Tout refusé.
- **Fichiers** : écrire dans le dossier d'un autre restaurant, remonter les dossiers, supprimer la photo d'un autre, lire
  la photo d'un restaurant non publié, envoyer un SVG ou un type `text/html`. Tout refusé. L'agent des droits d'accès a
  aussi constaté qu'un fichier non enregistré n'est plus lisible par les visiteurs (la correction de F3 tient).

### Ce que cette vague ne prouve pas

- Elle ne dit rien des réglages en ligne (limites du service de comptes, secrets, double authentification de
  l'administration) : les agents n'ont ni la clé de service, ni les fichiers de secrets, ni compte administrateur.
- Le remboursement, la mise en avant gratuite et le rejeu d'un vrai message de paiement signé n'ont pas été éprouvés.
- Les injections et l'infrastructure n'ont pas de résultat dans cette vague.
- **Aucune faille critique ni élevée n'a été démontrée, mais F1 reste « élevée à confirmer » tant que les réglages en ligne
  ne sont pas vérifiés.** Le critère « aucune faille élevée ouverte » ne sera atteint qu'après cette vérification.

## 11. État de fin de phase au 10 décembre 2026

| Faille | État | En ligne | Reste |
|---|---|---|---|
| F1 | Réglages vérifiés conformes | Oui (lecture de la console) | Rien |
| F2 | Corrigée | Oui | Rien |
| F3 | Corrigée | Oui (migration appliquée le 10 décembre 2026) | Rien |
| F4 | Réduite | Oui (« Confirm phone » vérifié) | Indice des appels directs (F8, accepté) |
| F5 | Corrigée | Oui (jeton à 900 secondes depuis le 10 décembre 2026) | Rien (jeton valable 15 minutes après déconnexion : connu) |
| F6 | Corrigée | Oui | Rien |
| F7 | Corrigée (option A), **revérifiée par deux agents neufs le 10 décembre 2026 : aucune faille** (section 12) | Oui (migration appliquée le 10 décembre 2026) | Rien |
| F8 | Réduite par le site (option B) | Oui (fusionnée le 10 décembre 2026, test de fumée de la production 14 sur 14) | Indice des appels directs accepté ; option A possible plus tard |

**Critère « aucune faille élevée ouverte » : atteint.** F1, la seule élevée, était « à confirmer » : la console de production est
conforme au guide.

**Ce que cet exercice ne prouve pas, et qui reste à faire** :

- **Les injections et l'infrastructure n'ont pas été attaquées** par un agent (arrêtées par la protection de l'outil, jamais relancées). **Je recommande un test d'intrusion professionnel**, qui couvre aussi la résistance à un volume d'attaque et les appels directs aux services de Supabase.
- **F7 a été revérifiée** par deux agents neufs le 10 décembre 2026 (section 12) : aucune faille. Ces agents n'ont pas rejoué les actions du site depuis un vrai navigateur ni les plafonds de huit photos et de soixante fichiers jusqu'au bout (code relu et tests de base).
- **La règle du projet sur la clé de service** (CLAUDE.md, section 5) ne prévoit pas l'exception de F7 (enregistrement des photos par le serveur, `photo-registry.ts`). Je n'ai pas modifié CLAUDE.md : une phrase est proposée dans le rapport de fin de phase, à votre validation.

## 12. Troisième vague : revérification de F7 (10 décembre 2026)

Deux agents neufs, sans mémoire des vagues précédentes, ont attaqué la correction de F7 sur l'ordinateur seulement (terrain neuf, base remise à neuf, comptes et restaurants inventés, même garde-fou : la commande « canari » a été refusée chez les deux). L'un visait les photos de restaurant, les miniatures et les plats (fichiers), l'autre les droits d'un restaurateur sur ses propres données en appelant directement la base (droits d'accès). Les agents « injections » et « infrastructure » n'ont **pas** été relancés. Après la campagne, le dépôt est resté strictement identique (empreintes vérifiées) et l'état de la victime aussi.

| Agent | Essais | Résultat |
|---|---|---|
| Fichiers | Écriture directe des lignes et des colonnes de photo ; appel direct des deux fonctions d'enregistrement ; écrasement d'un fichier enregistré (remplacement, `x-upsert`) ; suppression puis redépôt sous le même nom ; dossier d'un autre restaurant, adresse d'envoi signée pour ce dossier, remontée de dossier, nom hors format, extension `.svg` ; lecture de la photo d'un restaurant non publié | **Aucune faille.** Tout refusé (403, « existe déjà », ligne non touchée, « introuvable ») |
| Droits d'accès | Environ 65 essais directs (API, fonctions, stockage, vues publiques, recherche géographique, énumération) : lecture et écriture des données d'un autre, activation ou publication de son propre restaurant, suspension, rôle d'administrateur, changement de propriétaire, fonctions réservées au serveur, fonctions d'administration | **Aucune faille.** Tout refusé ou sans ligne touchée |

**Ce qui n'a pas pu être éprouvé** (limites déclarées par les agents) : les actions du site rejouées depuis un vrai navigateur avec un en-tête falsifié ; les plafonds de huit photos par restaurant et de soixante fichiers, non rejoués jusqu'au bout (code relu : navigateur, action du serveur et déclencheur de la base) ; la lecture, par un compte de modération ou d'administration, de fichiers non enregistrés (aucun compte d'administration pour le rejouer) ; le canal de temps réel.

**Remarques de durcissement, sans conséquence prouvée, et décisions** :

- **L'en-tête `X-Content-Type-Options: nosniff` est absent des réponses du stockage.** Ces réponses viennent du service hébergé de Supabase, que le site ne peut pas configurer. Sans conséquence démontrée : seul un fichier relu et enregistré par le serveur devient public. **Accepté** ; à confier au test d'intrusion professionnel.
- **Le seau n'accepte un dépôt que d'après le type annoncé, jamais le contenu réel.** Un propriétaire peut donc garder, dans son propre dossier, des octets qui ne sont pas une image (jusqu'au plafond de fichiers). Ils ne sont jamais lisibles par le public tant que le serveur ne les a pas relus et enregistrés. **Accepté.**
- **Retirer le droit d'exécution des fonctions d'administration (`admin_*`) au rôle des utilisateurs connectés** : **non retenu.** Le site les appelle avec la session de l'administrateur lui-même, donc le retirer casserait l'administration. Leur protection est le contrôle de permission fait à l'intérieur de chaque fonction, que les agents ont vérifié (refus sans la permission exacte) et que les tests de base couvrent déjà.
- **`payment_transactions` répond 403 à une lecture de toutes les colonnes** (la colonne `payload` n'est pas lisible) : comportement voulu, sans conséquence de sécurité.
- **Un fichier supprimé directement dans le stockage laisse une photo cassée** : droit normal du propriétaire sur ses propres données ; le site supprime les deux ensemble.

**Conclusion** : la correction de F7 tient face à des agents neufs. Aucune faille critique, élevée ou moyenne ouverte à ce jour dans le périmètre attaqué. Les injections et l'infrastructure restent à couvrir par un test d'intrusion professionnel.
