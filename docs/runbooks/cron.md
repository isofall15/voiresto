# Tâche planifiée : expiration des abonnements, rappels et e-mails

- **Statut :** réalisée en phase 19 (25/11/2026). Route `GET /api/cron/expire-subscriptions`, déclenchée par Vercel Cron (`vercel.json`).
- **Documents liés :** [architecture.md](../architecture.md) (ADR-005), [security.md](../security.md) (section 28), [payments.md](../payments.md), [email.md](email.md), [environments.md](environments.md).

## 1. Ce que fait la tâche

Chaque jour, UNE exécution fait quatre étapes **indépendantes** (la panne de l'une n'empêche pas les autres) :

| Étape | Effet | Où est la logique |
| --- | --- | --- |
| 1. Expiration | Les abonnements **actifs dont l'échéance est dépassée** passent à `expired` ; le restaurant **actif** passe à `inactive` (il devient invisible : `is_publicly_visible` est recalculé par les déclencheurs de la phase 7) ; une ligne d'audit par opération ; une notification dans l'application et un e-mail en attente ; les pages publiques du restaurant sont invalidées | Fonction SQL `expire_due_subscriptions` ; boucle dans `src/features/subscriptions/services/expiration.ts` |
| 2. Mises en avant | Les mises en avant échues passent à `ended` et les paiements de mise en avant en attente depuis un jour sont abandonnés (journal d'audit). La recherche n'attend pas cette étape : elle lit déjà les dates | Fonction SQL `expire_due_sponsorships` |
| 3. Rappels | Un rappel à **J-7, J-3 et J-1** avant l'échéance (jours réglables dans les paramètres de la plateforme ; notification dans l'application et e-mail en attente) | Fonction SQL `enqueue_expiry_reminders` ; boucle dans `src/features/notifications/services/reminders.ts` |
| 4. E-mails | Envoi par SMTP des e-mails en attente (si le SMTP est configuré) | Fonctions SQL `claim_pending_emails` et `mark_email_delivery` ; envoi dans `src/features/notifications/services/email-delivery.ts` |

L'orchestration est dans `src/features/subscriptions/services/expiration-job.ts` ; la route (`src/app/api/cron/expire-subscriptions/route.ts`) est mince et la vérification du secret dans `src/features/subscriptions/services/cron-route.ts`.

**Ce que la tâche ne fait jamais :** toucher un restaurant suspendu, archivé, brouillon ou déjà inactif (son abonnement expire, rien d'autre, et aucune notification) ; lire une date envoyée par un navigateur (la seule horloge est celle de la base : `clock_timestamp()`).

## 2. Fréquence et limites de Vercel (relevé du 25/11/2026)

Source : documentation de Vercel (pages « Cron jobs : usage and pricing » du 15/07/2026 et « Managing cron jobs » du 11/08/2026, et limites des fonctions du 24/08/2026). **À relire avant tout changement de plan.**

| Point | Plan gratuit (Hobby) | Pro et Enterprise |
| --- | --- | --- |
| Nombre de tâches planifiées | 100 par projet | 100 par projet |
| Fréquence minimale | **une fois par jour** (une expression plus fréquente **fait échouer le déploiement**) | une fois par minute |
| Précision | **±59 minutes** (une tâche à 03:00 peut partir entre 03:00 et 03:59) | à la minute |
| Durée maximale d'une fonction | 300 secondes | 800 secondes (1 800 en bêta) |
| Nouvelle tentative après un échec (code non 2xx) | **aucune** | aucune |
| Redirections | non suivies | non suivies |
| Environnements | **production seulement** (jamais les aperçus) | production seulement |
| Doublons | une même exécution peut **parfois être déclenchée deux fois**, et une exécution longue peut chevaucher la suivante | idem |

**Décision :** `0 3 * * *` (une fois par jour, 03:00 UTC), la seule fréquence compatible avec le plan gratuit. Conséquences, toutes traitées :

- **Détection tardive (jusqu'à 24 heures plus une heure).** Le restaurant échu est déjà **invisible** avant le passage de la tâche : la recherche et les pages publiques comparent l'échéance à l'horloge de la base à chaque lecture (filet de sécurité, ADR-003). La tâche ne fait que mettre les données en cohérence (statut, notifications, pages en cache).
- **Rappels.** Une exécution par jour suffit : à chaque passage la base choisit le seuil applicable (1 jour si l'échéance est à moins de 24 h, 3 jours à moins de 72 h, 7 jours sinon). Si un jour est manqué, le seuil suivant part quand même ; un rappel périmé n'est jamais envoyé.
- **Aucune relance par Vercel :** une exécution qui échoue est reprise **le lendemain** (les données portent l'état : un abonnement non traité est toujours « actif et échu »). Pour une cadence plus fine ou une reprise plus rapide : passer au plan Pro (changer l'expression dans `vercel.json`) ou appeler la route depuis un déclencheur externe sécurisé (même secret). Aucun code à changer.
- **Doublons :** la tâche est **idempotente** et verrouillée (section 4) : deux exécutions simultanées ne traitent jamais la même ligne.
- **Durée :** la tâche vise 100 secondes au plus (`TIME_BUDGET_MS`) et la route déclare `maxDuration = 120`, sous les 300 secondes du plan gratuit. Si un très grand nombre de lignes dépasse ce budget, elle s'arrête proprement (`truncated: true`) et le reste est traité à l'exécution suivante.

## 3. Sécurité de la route

- Le seul secret est **`CRON_SECRET`** (variable d'environnement du projet Vercel, 32 caractères au moins). **Vercel l'envoie lui-même** dans `Authorization: Bearer <valeur>` quand la variable existe : aucun secret dans `vercel.json`, dans l'adresse ou dans le code.
- La comparaison est **à temps constant** (empreintes SHA-256, `timingSafeEqual`) et se fait **avant tout accès à la base**. Un secret absent, mal formé, faux, ou un secret placé dans l'adresse ou dans un autre en-tête : `401` **sans corps**. Un secret attendu absent ou de moins de 32 caractères : tout est refusé (fermé par défaut).
- **Toute autre méthode que GET : `405` sans corps**, y compris `HEAD` (déclarée explicitement : sinon Next.js la ferait répondre par `GET`, donc exécuter la tâche).
- La réponse ne contient que des **compteurs** (jamais d'identifiant, d'adresse, de nom ni de message d'erreur) et `Cache-Control: no-store`.
- Le client `service_role` n'est créé qu'**après** la vérification du secret, dans `expiration-job.ts`. Les six fonctions SQL de la tâche ne sont exécutables que par `service_role` (ni `anon`, ni `authenticated`).
- Journaux : événement, compteurs, codes d'erreur SQLSTATE. **Jamais** le secret, l'en-tête reçu, une adresse e-mail, un nom ou un message libre d'erreur. Les tentatives refusées sont journalisées (`cron_rejected`, avec le motif) mais n'écrivent rien en base (une inondation de requêtes non authentifiées ne doit pas écrire dans la base).

## 4. Fiabilité

| Exigence | Réalisation |
| --- | --- |
| Lots bornés, sans double traitement | `FOR UPDATE OF s SKIP LOCKED` : une ligne verrouillée par une autre exécution est **sautée**, jamais attendue ni retraitée ; lots de 100 au plus, 50 lots au plus par exécution |
| Idempotence totale | Un abonnement traité n'est plus « actif » : rejouer ne trouve plus rien. Chaque notification porte une **clé d'unicité** (`dedupe_key`, contrainte `UNIQUE`) : abonnement, échéance, seuil et canal. Les audits ne sont écrits qu'avec le changement de statut |
| Reprise après échec | **Point de sauvegarde par ligne** : une ligne qui échoue annule ses propres écritures seulement ; son statut n'ayant pas changé, la prochaine exécution la reprend. Dans une même exécution, elle est exclue du reste (`p_exclude`) pour ne pas bloquer les suivantes. Les lots non traités (limite de temps ou de lots) sont repris à l'exécution suivante : l'état est dans les données |
| Journal d'exécution | Table `scheduled_job_runs` : début, fin, statut (`succeeded`, `partial`, `failed`), lignes traitées, erreurs, détail par étape (compteurs et **codes** d'erreur). Une exécution restée « en cours » plus d'une heure est marquée « interrompue » à l'exécution suivante ; les lignes de plus de 90 jours sont purgées. Lecture réservée à `audit:read` |
| Panne partielle | Étape par étape : la panne de la base à l'étape 1 n'empêche pas les rappels ni les envois. Statut `failed` si une étape n'a pas pu parler à la base (réponse `500`), `partial` si des lignes seront reprises (réponse `200`, journal en niveau « error ») |
| E-mails | La ligne `notifications` du canal « email » est la **file d'envoi**. La base réserve un lot avec un **bail de 15 minutes** (`SKIP LOCKED` : pas d'envoi simultané), le serveur envoie puis consigne. Échec : **code** d'erreur (jamais le message, qui peut citer l'adresse) et attente de 30 minutes × nombre de tentatives ; au plus 5 tentatives ; un message de **plus de 3 jours n'est plus envoyé** (un rappel périmé serait trompeur). Si le serveur s'arrête entre l'envoi et la consignation, le message repart à la fin du bail : **au moins une fois**, jamais perdu |
| Arrêt sur panne d'envoi | Trois échecs d'envoi de suite : on s'arrête (serveur d'envoi indisponible) ; le bail rend les messages restants plus tard |

## 5. Statuts du restaurant et renouvellement

| Situation | Effet de l'expiration | Renouvellement |
| --- | --- | --- |
| Restaurant `active` | Passe à `inactive` ; invisible ; notifié | Le propriétaire **garde l'accès à son espace** et peut payer. À la confirmation du webhook signé, l'abonnement redevient `active` et un déclencheur remet le restaurant `active` : il est **visible** de nouveau, ses pages sont invalidées, le propriétaire est prévenu |
| Restaurant `suspended` | Reste suspendu ; l'abonnement expire ; aucune notification | Non payable (décision de l'administration) |
| Restaurant `archived` ou `draft` | Inchangé ; l'abonnement expire ; aucune notification | Non payable |
| Restaurant `inactive` **désactivé par le propriétaire** | Déjà inactif : seul l'abonnement expire | Non payable tant que l'abonnement n'est pas expiré ; une fois expiré, payable ; le paiement le **réactive** (le paiement exprime le souhait d'être visible ; le propriétaire peut le désactiver de nouveau) |
| Paiement lancé **avant** l'échéance et confirmé **après** l'expiration | Le restaurant est déjà inactif | Le webhook confirme quand même (l'argent est reçu) : abonnement actif, restaurant actif et visible |

## 6. Mise en service

1. **Variable Vercel `CRON_SECRET`** (environnement Production) : valeur aléatoire de 32 caractères au moins, propre à la production (jamais celle d'un autre environnement). Vercel ne fige le secret qu'au **déploiement suivant** : redéployer après tout changement.
2. **SMTP de l'application** (facultatif au démarrage, **obligatoire avant d'annoncer l'ouverture**) : `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` (+ `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`), voir [email.md](email.md) section 4. Sans SMTP, la tâche fonctionne, les notifications dans l'application aussi, et les e-mails restent en attente (envoyés dès que le SMTP existe, s'ils ont moins de 3 jours). La réponse de la tâche dit alors `emailsSkipped: "smtp_not_configured"`.
3. Après le déploiement : **Vercel, projet, menu « Schedules », onglet « Cron Jobs »** (page marquée « Legacy ») : la tâche `/api/cron/expire-subscriptions` y figure, active, avec son horaire (`0 3 * * *`, affiché « At 03:00 AM UTC »). **Cette page n'a pas de bouton « Run »** (constaté le 02/12/2026) : la documentation de Vercel ne décrit un lancement manuel (« Run Schedule ») que pour les « Schedules », une fonction en bêta qui doit remplacer les Cron Jobs « à l'avenir » (aucune date annoncée ; les `crons` de `vercel.json` fonctionnent toujours). **Décision du 02/12/2026 : garder les `crons`** ; une migration remplacerait `crons` par `schedules` (avec `"requestMethod": "GET"`, la méthode par défaut étant POST), **jamais les deux à la fois** : la route tournerait deux fois. Pour essayer la tâche : la commande ci-dessous, ou attendre le prochain passage de 03:00 UTC puis lire `scheduled_job_runs` (point 4).
4. Vérifier : `select job_name, status, started_at, finished_at, processed_count, error_count, details from scheduled_job_runs order by started_at desc limit 5;` (lecture seule, base de production).

**Essai manuel** (jamais coller le secret dans une conversation ni dans un fichier suivi) :

```powershell
curl.exe -s -H "Authorization: Bearer $env:CRON_SECRET" https://<domaine>/api/cron/expire-subscriptions
```

## 7. Diagnostic

| Constat | Cause probable | Que faire |
| --- | --- | --- |
| `401` dans les journaux Vercel, événement `cron_rejected` avec `reason: bad_secret` | `CRON_SECRET` différent entre le projet et le déploiement, ou non redéployé | Vérifier la variable, redéployer |
| `reason: missing_header` | Appel qui ne vient pas de Vercel (sonde, robot) | Rien (la route refuse) ; si Vercel lui-même : la variable `CRON_SECRET` n'existe pas dans l'environnement Production |
| Statut `failed` dans `scheduled_job_runs`, `details.expire.rpcError` | Panne ou délai de la base | Le lendemain la tâche reprend ; relancer à la main si urgent (section 6) |
| Statut `partial`, `error_count > 0` | Des lignes ont échoué (`details.expire.errorCodes`) | Elles sont reprises à la prochaine exécution ; si le même code revient : lire l'audit et le code SQLSTATE, corriger la donnée |
| `emailsSkipped: "smtp_not_configured"` | Variables SMTP absentes | Section 6, point 2 |
| `emailsFailed > 0` et codes `smtp_eauth`, `smtp_econnection`, `smtp_550` | Identifiants refusés, serveur injoignable, adresse refusée | Corriger la configuration ; les messages sont repris (5 tentatives, 3 jours) |
| Une exécution « en cours » depuis plus d'une heure | La fonction a été arrêtée (délai de la plateforme) | Marquée « interrompue » automatiquement à l'exécution suivante |
| Un restaurant échu apparaît encore sur une ancienne page | Page publique en cache (10 minutes) | Disparaît seule ; la tâche invalide les pages des restaurants qu'elle désactive |

Événements de journal : `cron_rejected`, `cron_failed`, `cron_expire_subscriptions` (compteurs), `cron_step_failed`, `cron_run_log_failed`, `subscription_expiration_failed`, `expiry_reminders_failed`, `notification_email_failed`, `notification_email_claim_failed`, `notification_email_mark_failed`.

## 8. Tests

Voir [non-regression-matrix.md](../non-regression-matrix.md) (lignes NR-T187 à NR-T196) : pgTAP (`33-subscription-expiration.test.sql`), intégration avec la vraie base (`tests/supabase/expiration-flow.test.ts`) et avec un vrai SMTP (`tests/supabase/email-smtp.test.ts`, Mailpit), unitaires de chaque service, parcours Playwright (`tests/e2e/expiration.spec.ts`) où le test « avance l'horloge » en reculant l'échéance et appelle la vraie route avec le secret. L'étape des mises en avant (phase 22) : pgTAP `37-sponsored-restaurants.test.sql` et `expiration-job.test.ts` (NR-T237).
