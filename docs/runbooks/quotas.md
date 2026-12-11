# Coûts, quotas et plafonds de dépense

- **Statut :** relevé du 10 décembre 2026 (phase 31), à partir de la documentation officielle de chaque service. Les chiffres **non vérifiés** sont marqués « à vérifier ». **À relire avant tout changement de plan ou d'ouverture au public.**
- **Documents liés :** [supervision.md](supervision.md), [restauration.md](restauration.md), [cron.md](cron.md), [email.md](email.md), [../scalability.md](../scalability.md).

**Principe :** sur une offre gratuite, dépasser un plafond **coupe** le service (ou le met en attente) au lieu de facturer. C'est protecteur pour le budget, mais dangereux pour la disponibilité. D'où deux réflexes : surveiller l'usage **avant** le plafond (seuil d'alerte à 70 %), et savoir **quoi faire** si le plafond est atteint (colonne « Si c'est dépassé »).

## 1. Supabase (base, comptes, fichiers)

| Plafond du plan gratuit | Valeur | Seuil d'action (70 %) | Si c'est dépassé |
| --- | --- | --- | --- |
| Taille de la base | 500 Mo | 350 Mo | Risque de blocage des écritures (comportement exact à vérifier chez Supabase) ; passer au plan Pro (25 dollars par mois) |
| Stockage de fichiers (photos) | 1 Go | 700 Mo | Envois de photos probablement refusés (à vérifier) ; passer au plan Pro, ou réduire les images (elles sont déjà compressées) |
| Taille maximale d'un fichier | 50 Mo | n/a | Déjà bien plus que la limite de l'application |
| Trafic sortant | 5 Go par mois | 3,5 Go | Service restreint (à vérifier) ; la mise en cache des pages publiques limite l'usage |
| Utilisateurs actifs par mois | 50 000 | 35 000 | Passer au plan Pro |
| Inactivité | Projet **mis en pause après une semaine sans activité** | n/a | Le trafic normal suffit à l'éviter ; la sauvegarde nocturne s'y ajoute |
| Projets actifs | 2 | n/a | n/a |

- **Où voir l'usage :** console Supabase, organisation, page **Usage** (`supabase.com/dashboard/org/_/usage`). Je n'ai trouvé **aucune alerte automatique d'usage** dans la documentation : le contrôle est **manuel, chaque mois** (liste de la section 7).
- **Plafond de dépense :** le « Spend Cap » est actif **par défaut sur le plan Pro** : tant qu'il l'est, rien n'est facturé au-delà des quotas inclus (le service est limité à la place). Ne le désactiver que par décision écrite du propriétaire. Sur le plan gratuit, aucune facturation n'est possible.
- **Sauvegardes :** aucune sur le plan gratuit (voir [restauration.md](restauration.md)) ; 7 jours sur Pro.
- **Taille de la sauvegarde nocturne :** elle suit la taille de la base ; le fichier chiffré reste très inférieur à celle-ci. Si la base approche 500 Mo, la sauvegarde approchera plusieurs dizaines de Mo : sans problème pour GitHub (2 Gio par fichier).
- **Photos dans la sauvegarde (à partir de la mise en service, runbook de restauration, section 6.2) :** le fichier chiffré des photos fait environ la taille du stockage (au plus 1 Go sur le plan gratuit) et s'ajoute à la sauvegarde de la base dans **chaque** release. Avec 23 sauvegardes conservées (7 jours, 4 semaines, 12 mois), le dépôt privé des copies peut atteindre une vingtaine de Go : GitHub ne fixe pas de plafond de stockage pour les fichiers joints aux releases, mais **à surveiller**. Une photo copiée par GitHub utilise des minutes d'exécution (une copie de 1 Go prend quelques minutes) : négligeable pour un dépôt public. Au-delà de 1,9 Gio chiffrés, la sauvegarde s'arrête avec un message (limite de 2 Gio par fichier de GitHub) : décision à prendre avant un passage au plan Pro.

## 2. Vercel (hébergement, tâches planifiées)

| Plafond du plan Hobby (gratuit) | Valeur | Seuil d'action (70 %) |
| --- | --- | --- |
| Transfert rapide de données | 100 Go par mois | 70 Go |
| Transfert d'origine rapide | 10 Go par mois | 7 Go |
| Requêtes au réseau de diffusion | 1 000 000 par mois | 700 000 |
| Invocations de fonctions | 1 000 000 par mois | 700 000 |
| Temps de processeur actif | 4 heures par mois | 2 h 48 |
| Mémoire des fonctions | 360 Go-heures par mois | 252 |
| Durée maximale d'une fonction | 300 s | n/a (la tâche d'expiration vise 100 s) |
| Déploiements | 100 par jour | n/a |
| Tâches planifiées | 100 par projet, **une fois par jour au plus**, précision de ± 59 minutes | n/a |

- **Si un plafond est dépassé :** sur l'offre gratuite, **la fonctionnalité concernée est suspendue pendant 30 jours** (aucune facturation). Une montée de trafic imprévue peut donc couper le site : surveiller la page **Usage** du projet chaque mois, et passer à l'offre Pro **avant** une campagne de lancement.
- **Ce que Hobby n'offre pas :** pas d'alertes d'usage, pas de redirection des journaux (Log Drains), **pas de « Spend Management »** (réservé à Pro et Enterprise). Les **journaux d'exécution ne sont gardés qu'une heure** : d'où les alertes par e-mail ([supervision.md](supervision.md)), qui sont le seul moyen de savoir qu'une erreur a eu lieu une heure plus tard.
- **Usage commercial : à vérifier avant d'ouvrir les paiements.** Les pages lues le 10/12/2026 ne disent pas si l'offre Hobby permet un usage **commercial**. Les conditions d'utilisation de Vercel peuvent le réserver à l'offre Pro. À contrôler dans les conditions de Vercel avant la première vraie transaction.
- **Où voir l'usage :** projet Vercel, onglet **Usage**.

## 3. Upstash Redis (limitation de débit, anti-doublons des alertes)

| Plafond du plan gratuit | Valeur | Seuil d'action (70 %) |
| --- | --- | --- |
| Commandes | 500 000 par mois | 350 000 |
| Taille des données | 250 Mo | 175 Mo (très loin : on ne garde que des compteurs qui expirent) |
| Bande passante | 10 Go par mois | 7 Go |
| Bases | 1 | n/a |

- **Consommation :** chaque requête soumise à une limite coûte **quelques commandes** (fenêtre glissante) ; les alertes en ajoutent quelques-unes **seulement** quand un événement grave a lieu. Ordre de grandeur **estimé, à mesurer** : une dizaine de milliers de requêtes limitées par jour consomment la moitié du plafond mensuel. La sonde de santé ajoute environ 9 000 requêtes par mois (une toutes les cinq minutes).
- **Si le plafond est dépassé :** le comportement exact (refus, ralentissement ou facturation) n'est **pas indiqué** dans les pages lues : **à vérifier** auprès d'Upstash. Côté application, les règles en mode « fermé » (connexion, inscription, paiement) **refusent** les requêtes si le magasin est indisponible, et celles en mode « ouvert » (lecture publique) les laissent passer : une panne d'Upstash coupe donc la connexion, pas la consultation. Chaque incident est journalisé (`rate_limit_store_unavailable`) et **déclenche une alerte**.
- **Où voir l'usage :** console Upstash, la base, onglet **Usage**. Aucune alerte d'usage n'a été trouvée dans la documentation lue : contrôle manuel mensuel.

## 4. Brevo (e-mails)

- **Plafond gratuit :** 300 e-mails par jour (chiffre du guide [email.md](email.md), **à revérifier** : la page officielle des tarifs n'a pas pu être lue le 10/12/2026). **Partagé** entre les codes de vérification de Supabase et les e-mails de l'application (rappels d'expiration, alertes).
- **Alertes :** au plus **6 e-mails d'alerte par heure** (plafond de l'application), donc au pire 144 par jour en cas de panne généralisée : à surveiller si le quota est serré.
- **Si c'est dépassé :** les e-mails sont refusés par Brevo ; les codes de vérification n'arrivent plus. Surveiller l'usage dans la console Brevo ; l'offre payante d'entrée supprime le plafond quotidien.

## 5. GitHub (code, intégration continue, sauvegardes)

- **Intégration continue et sauvegarde nocturne :** dépôt **public**, donc exécuteurs standards gratuits (conditions de GitHub, **à relire** si le dépôt devenait privé : le quota de minutes gratuites s'appliquerait).
- **Dépôt privé des copies chiffrées :** pas de plafond de volume total ni de bande passante indiqué pour les « releases » ; chaque fichier doit faire moins de 2 Gio et chaque release peut porter 1 000 fichiers au plus. La rotation (7 jours, 4 semaines, 12 mois) borne le nombre de copies à une vingtaine.
- **Planification :** un workflow planifié d'un dépôt public est **désactivé après 60 jours sans activité** dans le dépôt, et peut partir en retard : contrôle mensuel de [restauration.md](restauration.md).

## 6. Domaine

Le renouvellement annuel du nom de domaine est **à échéance fixe** : sans lui, le site disparaît. Noter la date dans l'agenda du propriétaire ; le prestataire du domaine envoie ses rappels à l'adresse du compte.

## 7. Contrôle mensuel (10 minutes)

| ☐ | Où | Quoi regarder |
| --- | --- | --- |
| ☐ | Supabase, Usage | Taille de la base, stockage, utilisateurs actifs, trafic : tout est sous 70 % ? |
| ☐ | Vercel, Usage | Transfert, requêtes, invocations, temps de processeur : tout est sous 70 % ? |
| ☐ | Upstash, Usage | Commandes du mois sous 350 000 ? |
| ☐ | Brevo, Statistiques | Pic quotidien d'e-mails sous 210 (70 % de 300) ? |
| ☐ | GitHub, Actions | Dernière sauvegarde réussie de moins de 48 heures ? (voir [restauration.md](restauration.md)) |
| ☐ | Boîte du propriétaire | Alertes reçues ce mois-ci : chacune a-t-elle été comprise et traitée ? |
| ☐ | Dependabot | Demandes de mise à jour en attente : lesquelles accepter ? ([supervision.md](supervision.md), section 6) |

**Si un seuil de 70 % est franchi :** noter la date, regarder la tendance sur le mois, et décider (avec l'assistant) d'optimiser ou de changer de plan **avant** d'atteindre 100 %.

## 8. Coût d'un passage aux offres payantes (repères du 10/12/2026)

| Service | Offre | Prix | Ce que ça apporte |
| --- | --- | --- | --- |
| Supabase | Pro | à partir de 25 dollars par mois | Sauvegardes quotidiennes (7 jours), plus de quotas, plafond de dépense, pas de mise en pause |
| Supabase | Restauration à la minute (option) | environ 100 dollars par mois pour 7 jours | RPO de quelques minutes |
| Vercel | Pro | voir la page de tarifs de Vercel (non relevée) | Alertes d'usage, Spend Management, journaux plus longs, usage commercial |
| Brevo | Offre payante d'entrée | environ 9 dollars par mois ([email.md](email.md)) | Plus de plafond quotidien |

Ces montants sont des repères, pas un devis : les confirmer sur les pages de tarifs avant toute décision.
