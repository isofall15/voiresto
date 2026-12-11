# Supervision : erreurs, alertes, disponibilité et dépendances

- **Statut :** code écrit et testé le 10/12/2026 (phase 31). **En service depuis le 11/12/2026** : adresse d'alerte active dans Vercel (section 5), deux sondes externes (section 4) et alertes de sécurité de GitHub (section 6). Reste à voir une première vraie alerte pour confirmer la chaîne complète jusqu'à la boîte de réception.
- **Documents liés :** [quotas.md](quotas.md), [restauration.md](restauration.md), [cron.md](cron.md), [email.md](email.md), [../security.md](../security.md) (sections 11 et 17), [environments.md](environments.md).

## 1. Pourquoi une solution maison

Sur l'offre gratuite de Vercel, **les journaux d'exécution ne sont gardés qu'une heure**, il n'y a **ni alerte, ni redirection des journaux** ([quotas.md](quotas.md), section 2). Une erreur survenue la nuit est donc effacée avant qu'on la lise. Décision du propriétaire (10/12/2026) : des **alertes par e-mail envoyées par l'application elle-même**, sans service tiers et sans nouvelle dépendance (le SMTP et Redis existent déjà), plus **une sonde externe gratuite** qui vérifie que le site répond.

## 2. Ce qui déclenche une alerte

Le journal de l'application ([logger.ts](../../src/lib/security/logger.ts)) est déjà expurgé : e-mails, téléphones, jetons, mots de passe, adresses IP et positions précises n'y entrent jamais. Les alertes se branchent **sur ce journal**, jamais sur les données d'origine.

| Famille | Événements du journal | Règle |
| --- | --- | --- |
| **Erreur du serveur** | `server_error` (toute erreur de rendu, de route ou d'action non gérée), `request_failed` | Alerte à chaque **première** occurrence de l'heure |
| **Tâche d'expiration** | `cron_failed`, `cron_step_failed`, `cron_run_log_failed`, `subscription_expiration_failed`, `expiry_reminders_failed` | Idem. La tâche tourne une fois par jour : un échec est signalé le jour même |
| **Paiements** | `payment_webhook_apply_failed`, `payment_webhook_rate_limit_failed`, `payment_provider_failed`, `payment_begin_failed`, `payment_reference_failed`, `payment_mark_failed_error`, `admin.refund_uncertain` | Idem |
| **Signatures de paiement refusées** | `payment_webhook_rejected`, `payment_webhook_malformed` | **En pic** : 5 en 10 minutes |
| **Secret de la tâche refusé** | `cron_rejected` | **En pic** : 3 en 10 minutes |
| **Limitation de débit** | `rate_limited` (chaque refus) | **En pic** : 100 refus en 10 minutes (attaque par force brute ou par volume) |
| **Limiteur indisponible** | `rate_limit_store_unavailable` (Redis injoignable) | Alerte à la première occurrence |
| **Origine refusée** | `api_origin_rejected` | **En pic** : 30 en 10 minutes |
| **Base injoignable** | `health_database_unreachable` (la route de santé n'a pas pu lire la base) | Alerte à la première occurrence |
| **Journal d'audit** | `audit_write_failed`, `audit_entry_invalid` | Alerte à la première occurrence |

**Règle générale :** tout événement de niveau **erreur** envoie une alerte ; les avertissements ordinaires n'en envoient jamais, sauf ceux de la liste « en pic » ci-dessus. Les seuils sont des **propositions à calibrer** après quelques semaines de trafic réel ([rules.ts](../../src/lib/monitoring/rules.ts)).

**Garde-fous contre l'inondation :** au plus **une alerte par événement et par heure**, et **six au total par heure** (les alertes partagent le quota d'envoi, [quotas.md](quotas.md), section 4). Un événement qui dépasse le plafond horaire est noté dans le journal (`alert_budget_exceeded`) sans e-mail de plus. Les événements du système d'alerte lui-même ne déclenchent jamais d'alerte (aucune boucle).

## 3. Ce que contient une alerte (et ce qu'elle ne contient jamais)

Exemple d'objet : `[Voiresto] Alerte (paiement) : payment_webhook_apply_failed`. Le corps donne : le nom de l'événement, le domaine, l'heure (UTC), puis **une liste blanche de champs techniques** : identifiant de requête, identifiant d'erreur (celui que la page d'erreur montre à la personne), chemin sans paramètres, méthode, tâche, étape, prestataire, règle de limitation, code SQL, nom et code de l'erreur à l'origine.

**Jamais :** adresse e-mail, téléphone, nom, adresse IP (même condensée), identifiant d'utilisateur, position, corps de requête, mot de passe, jeton, **message ou trace de l'erreur**. Trois protections cumulées, toutes testées ([alert-message.test.ts](../../src/lib/monitoring/__tests__/alert-message.test.ts) et l'essai réel de bout en bout `tests/supabase/alert-mail.test.ts`) :

1. le journal expurge déjà tout ;
2. le message n'emploie qu'une **liste blanche** de champs (un champ inconnu est ignoré, même inoffensif) ;
3. chaque valeur repasse par le filtre de données personnelles, sur une seule ligne, tronquée à 200 caractères.

Pour comprendre une alerte : Vercel, le projet, onglet **Logs**, chercher l'identifiant ou le nom de l'événement **dans l'heure** (les journaux ne sont gardés qu'une heure). Passé ce délai, il ne reste que l'alerte : d'où l'intérêt d'y lire l'heure, le chemin et le code.

## 4. Disponibilité : la route de santé et la sonde externe

**Route :** `GET https://www.voiresto.com/api/health` ([health-route.ts](../../src/features/health/api/health-route.ts)).

| Réponse | Signification |
| --- | --- |
| `200` et `{ "status": "ok" }` | Le site répond et la base répond (lecture d'une ligne du référentiel public des pays, avec la clé publique) |
| `503` et `{ "status": "degraded" }` | Le site répond mais la base ne répond pas : alerte `health_database_unreachable` |
| `429` | Plus de 30 appels par minute depuis la même adresse |
| Pas de réponse | Le site (Vercel) est en panne ou injoignable : **seule la sonde externe le voit** |

Elle **ne révèle aucun détail** (ni version, ni nom de table, ni message d'erreur, ni état d'un prestataire), n'utilise **aucune clé de service**, n'est jamais mise en cache, refuse tout paramètre, et la base reçoit au plus une lecture toutes les 20 secondes par instance (résultat gardé en mémoire).

**Sonde externe (en service depuis le 11/12/2026).** Un service gratuit qui appelle l'adresse ci-dessus toutes les **5 minutes** et envoie un e-mail (ou un message sur téléphone) quand elle ne répond pas `200` deux fois de suite. Candidats usuels : UptimeRobot, Better Stack, Freshping (offres gratuites ; **vérifier les conditions et la fréquence minimale actuelles** avant de choisir, je n'ai pas relevé leurs pages). Réglages :

| Réglage | Valeur |
| --- | --- |
| Adresse | `https://www.voiresto.com/api/health` |
| Méthode et fréquence | GET, toutes les 5 minutes |
| Succès | Code `200` (et, si l'outil le permet, le texte `"status":"ok"` dans la réponse) |
| Alerte | Deux échecs de suite, vers l'e-mail du propriétaire **et** son téléphone |
| Compte | Compte propre au propriétaire ; n'y mettre **aucun secret** (l'adresse est publique) |

Une seconde sonde sur la **page d'accueil** (`https://www.voiresto.com/fr`) est conseillée : elle prouve que les pages se construisent, pas seulement que l'API répond.

**Mise en place du 11/12/2026** (par le propriétaire, guidé pas à pas) : service UptimeRobot, offre gratuite (50 sondes, vérification toutes les 5 minutes ; les pages officielles du prestataire autorisent l'usage commercial, plusieurs blogs disent le contraire : relire les conditions à chaque changement d'offre). Deux sondes HTTP, « Voiresto santé » (`/api/health`) et « Voiresto accueil » (`/fr`), méthode HEAD (GET est payante ; la route répond `200` à HEAD), alerte par **e-mail** seulement (SMS et appels demandent un numéro de téléphone et ne sont pas branchés). Les deux sondes affichent « Up » à 100 % ; l'essai « Test Notification » est arrivé en boîte de réception, hors courriers indésirables.

**Ce que ne voit aucune des deux :** une panne limitée à une fonction (le paiement, par exemple). C'est le rôle des alertes de la section 2.

## 5. Mise en service des alertes

1. **Vercel**, projet, Settings, Environment Variables, portée **Production** (puis **Preview** si on veut tester) : ajouter `ALERT_EMAIL_TO` avec **une à trois adresses** séparées par des virgules. Ce n'est pas un secret, mais une adresse personnelle : la saisir soi-même, ne pas la coller dans une conversation. Prérequis : `SMTP_HOST`, `SMTP_PORT` et `SMTP_FROM` déjà renseignés ([email.md](email.md)). Sans eux, l'application **refuse de démarrer** avec un message clair (la variable ne va pas sans le SMTP).
2. **Redéployer** (les variables ne s'appliquent qu'au déploiement suivant).
3. **Vérifier** : au démarrage, le journal contient `alerting_enabled` (ou `alerting_not_configured` si la variable manque). Un essai réel d'alerte demande de provoquer une erreur : sur la préproduction, appeler une route avec une base volontairement indisponible n'est pas souhaitable ; **le test automatique `tests/supabase/alert-mail.test.ts` prouve déjà l'envoi réel, jusqu'à la boîte de réception du courrier de test local**, et la première vraie alerte confirmera la chaîne complète.
4. **Boîte de réception :** vérifier que les alertes ne tombent pas dans les courriers indésirables (domaine d'expéditeur vérifié : SPF, DKIM, [email.md](email.md)).

**Mise en service du 11/12/2026 :** `ALERT_EMAIL_TO` posée dans Vercel (portée Production, trois adresses), redéploiement, puis `alerting_enabled` relevé dans les journaux d'exécution de Vercel (et non plus `alerting_not_configured`). La première vraie alerte confirmera la chaîne complète.

**Limite assumée :** si le SMTP lui-même est en panne, l'alerte ne part pas (l'échec est journalisé : `alert_delivery_failed`, sans nouvelle alerte). C'est la raison d'être de la sonde externe, indépendante de l'application.

## 6. Dépendances : Dependabot

[`.github/dependabot.yml`](../../.github/dependabot.yml) : chaque **lundi**, Dependabot cherche les mises à jour des paquets npm et des actions GitHub et ouvre des **demandes de fusion** (cinq au plus pour npm, trois pour les actions). Les mises à jour mineures et correctives sont **regroupées** ; chaque version **majeure** a sa propre demande. Une version publiée depuis **moins de sept jours** n'est pas proposée (même délai que `.npmrc`, protection contre les paquets piégés).

- Dependabot **ne fusionne jamais** rien : chaque demande passe par les **trois contrôles obligatoires** de `main`, dont `npm run check:dependencies` (le paquet existe, son éditeur est reconnu, versions exactes) et `npm audit --audit-level=high`. Le propriétaire relit, et dit « oui » avant chaque fusion.
- Les **failles de sécurité** connues sont signalées en dehors de ce calendrier (onglet Security du dépôt, e-mail de GitHub). **Geste du propriétaire :** dans GitHub, Settings, Code security, vérifier que « Dependabot alerts » et « Dependabot security updates » sont **activés** (le fichier de configuration ne règle que les mises à jour de version). **Fait le 11/12/2026** : « Dependabot alerts » et « Dependabot security updates » sont activés, ainsi que « Secret scanning » et « Push protection » (état relu par l'interface de programmation de GitHub).
- Les demandes de Dependabot n'ont **accès à aucun secret** : l'intégration continue n'en emploie aucun ([tests/security/ci-workflow.test.ts](../../tests/security/ci-workflow.test.ts)). L'auteur d'un commit de Dependabot est le compte de service de GitHub (adresse « noreply »), pas le propriétaire : le contrôle de l'identité après fusion en tient compte.
- **Nouvelle dépendance** (jamais proposée par Dependabot, qui ne fait que mettre à jour) : règles de CLAUDE.md, section 2 (justification écrite, vérification avec `npm view`, poids et maintenance).
- Si un lundi la liste devient trop longue : fermer les demandes sans importance ; Dependabot ne les rouvre pas avant la version suivante.

## 7. Ce que la supervision ne couvre pas

- Une fuite de données ou une intrusion silencieuse : aucun détecteur d'intrusion ; seuls les journaux, l'audit et les pics de refus donnent des indices. Test d'intrusion professionnel conseillé avant l'ouverture au public ([../security.md](../security.md), section 19).
- La lenteur : aucune mesure de temps de réponse en continu. Le contrôle de performance existe en intégration continue ([../performance.md](../performance.md)) ; la sonde externe donne le temps de réponse de la route de santé dans son tableau de bord.
- La panne simultanée de Vercel et du SMTP : la sonde externe, qui est hors de notre infrastructure, la signalerait.

## 8. Tableau de reprise rapide

| Alerte ou symptôme | Première chose à faire |
| --- | --- |
| `server_error` en rafale juste après un déploiement | **Retour à la version précédente** ([rollback.md](rollback.md)), puis chercher la cause |
| `cron_failed` / `cron_step_failed` | Lire la ligne du jour dans la table `scheduled_job_runs` (compteurs et codes) ; la tâche reprend seule le lendemain ([cron.md](cron.md)) |
| `payment_webhook_apply_failed` | **Ne rien rejouer à la main** : le prestataire réessaie (réponse 500 voulue) ; vérifier ensuite que l'abonnement concerné est bien actif ([../payments.md](../payments.md)) |
| `payment_webhook_rejected` en pic | Soit une tentative de fraude (rien à faire : les requêtes sont refusées), soit le secret de signature a changé chez le prestataire ([deploiement.md](deploiement.md)) |
| `rate_limited` en pic | Attaque par volume probable : regarder la règle citée ; envisager le défi anti-robot ([../security.md](../security.md)) |
| `rate_limit_store_unavailable` | Vérifier Upstash (console, quota : [quotas.md](quotas.md)) ; les connexions sont refusées tant que le magasin est en panne |
| `health_database_unreachable` | Vérifier Supabase (page de statut, projet en pause ?, quota : [quotas.md](quotas.md)) |
| Sonde externe : plus de réponse | Vérifier Vercel (page de statut, dernier déploiement), puis le domaine ([dns.md](dns.md)) |
