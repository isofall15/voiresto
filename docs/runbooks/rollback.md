# Retour à une version stable

- **Statut :** rédigé en phase 30. **Procédure jamais jouée en conditions réelles** : une répétition sur la préproduction est à faire (section 6).
- **Date :** 10 décembre 2026.
- **Documents liés :** [deploiement.md](deploiement.md), [environments.md](environments.md) (journal des migrations), [cron.md](cron.md).

Un déploiement a deux parties qui se défont **différemment** :

| Partie | Comment on revient | Rapidité |
| --- | --- | --- |
| **Le code** (Vercel) | On **promeut** un déploiement précédent : Vercel repointe le domaine, sans reconstruire | Quelques secondes |
| **La base** (Supabase) | On écrit une **migration corrective** (nouveau fichier) qui annule l'effet de la précédente | Le temps d'écrire, tester et appliquer |

**Règle absolue : on ne revient jamais en arrière en modifiant l'historique.** Jamais `supabase db reset` sur une base hébergée, jamais de suppression ou de modification d'un fichier de migration déjà appliqué, jamais d'effacement de l'enregistrement d'une migration pour « la rejouer », jamais de commande SQL tapée à la main dans la console. L'historique des migrations est un journal : on ne l'efface pas, on y ajoute.

## 1. Quand revenir en arrière

Revenir **tout de suite** (avant même de chercher la cause) si, après un déploiement :

- le test de fumée échoue ([deploiement.md](deploiement.md), section 5.3) ;
- l'accueil, la recherche ou la connexion sont en erreur ;
- un secret apparaît dans le code envoyé au navigateur (revenir **et** changer le secret) ;
- un comportement de sécurité a changé (accès à des données d'un autre restaurateur, page privée ouverte).

Puis chercher la cause à tête reposée, corriger, et redéployer par le chemin normal.

## 2. Le code : promouvoir un déploiement précédent (Vercel, « Promote »)

À partir de la documentation de Vercel (page « Instant Rollback », lue le 10/12/2026). Par le tableau de bord :

1. Ouvrir le projet dans Vercel. Sur la **vue d'ensemble**, la tuile **Production Deployment** porte le bouton **Instant Rollback**.
2. Dans la fenêtre, vérifier le déploiement proposé. Sur l'offre **gratuite (Hobby)**, le retour n'est possible que vers le déploiement **immédiatement précédent** ; sur Pro et Enterprise, **Choose another deployment** permet de choisir n'importe quel déploiement qui a déjà été en production.
3. **Continue**, puis **Confirm Rollback**.

Autre chemin : onglet **Deployments**, filtrer sur `main`, ⋮ à droite de la ligne voulue, **Instant Rollback**. En ligne de commande : `vercel promote <identifiant-ou-adresse-du-déploiement>` (nécessite la CLI Vercel connectée au compte du propriétaire).

Ce qu'il faut savoir :

| Point | Comportement |
| --- | --- |
| Variables d'environnement | Elles **restent celles de l'ancien déploiement** : changer une variable dans les réglages ne modifie pas un déploiement restauré |
| Tâche planifiée | Les définitions de `vercel.json` du déploiement restauré reviennent avec lui. Le réglage du projet **Disable Cron Jobs** persiste (désactivé reste désactivé) |
| **Les envois suivants sur `main` ne remplacent plus la production** | Après un retour, Vercel **désactive l'attribution automatique** du domaine de production. Une fois la correction prête, il faut **re-promouvoir** : bouton **Manage** de la tuile « Production Deployment », choisir le déploiement, **Confirm** |
| Un seul retour à la fois | Une deuxième demande pendant la première est refusée (quelques secondes) |
| Déploiement supprimé | Ne peut plus servir de cible : ne pas purger les anciens déploiements de production |

Après le retour : relancer `npm run smoke -- https://www.voiresto.com`.

## 3. La base : la migration corrective

Si le déploiement comportait une migration, trois cas :

| Cas | Que faire |
| --- | --- |
| La migration **n'a rien retiré** à l'ancien code (ajout de table, de colonne, de fonction) | Le retour du code suffit : l'ancien code ignore l'ajout. La migration reste en place |
| La migration **a retiré un droit ou une fonction** que l'ancien code utilisait (cas de la correction F7 : l'ancien code n'envoie plus de photo) | Le retour du code **ne suffit pas** : il faut, dans la même minute, une migration corrective qui rend le droit, **ou** corriger vers l'avant (préférable) |
| La migration **a transformé ou supprimé des données** | Retour de code seul si possible ; sinon migration corrective et, au besoin, restauration d'une copie (section 4) |

Écrire la migration corrective :

1. Créer un **nouveau** fichier dans `supabase/migrations/`, daté **après** la dernière migration (`AAAAMMJJHHMMSS_correctif_<sujet>.sql`). Ne jamais toucher au fichier de la migration fautive.
2. Y écrire les instructions inverses (par exemple `drop function`, `drop column`, `grant`/`revoke`, `create policy`/`drop policy`), ou la correction vers l'avant.
3. **Tester en local** : `npm run db:reset` (rejoue tout l'historique, correctif compris), puis `npm run test:db` et `npm run test:supabase`. Ajouter un test (pgTAP) qui prouve l'état attendu.
4. **Simuler** sur la cible (`npx supabase db push --remote=<référence> --dry-run --skip-vault` : une seule migration en attente, le correctif), obtenir l'accord explicite du propriétaire, **appliquer**, contrôler en lecture seule, consigner dans [environments.md](environments.md) (section 9).
5. Corriger le code pour qu'il fonctionne avec la base corrigée, et redéployer.

Attention : **revenir sur une correction de sécurité la défait**. Rendre un droit retiré par une correction de faille rouvre la faille : à n'utiliser qu'en dernier recours, le moins longtemps possible, et à consigner.

## 4. Copie avant une migration risquée

Avant toute migration qui **supprime ou transforme des données**, faire une copie de la base de production. Les sauvegardes automatiques dépendent de l'offre Supabase du projet (à lire dans la console : **Database**, **Backups**) ; l'offre actuelle n'est pas lisible depuis ce poste. À défaut, un export par `npx supabase db dump` (avec la chaîne de connexion saisie dans le terminal du propriétaire, jamais dans une conversation) donne un fichier à garder hors du dépôt. Tant que la production ne contient aucun restaurant publié, ce risque est faible ; il devient réel dès les premiers restaurants.

## 5. Se repérer : une étiquette par version en production

Après chaque déploiement de production réussi, poser une étiquette Git sur le commit : `git tag prod-AAAA-MM-JJ` (puis `git push origin prod-AAAA-MM-JJ`, avec l'accord du propriétaire). On retrouve ainsi, sans chercher, **quel code tournait quand**, et on peut le redéployer ou le comparer (`git diff prod-2026-12-10 HEAD`).

## 6. Répéter avant d'en avoir besoin

Quand la préproduction aura été mise à niveau ([deploiement.md](deploiement.md), section 2) : déployer une branche d'essai, la promouvoir, revenir en arrière, appliquer puis corriger une migration d'essai. Noter ici la date et la durée mesurée.

| Date | Exercice | Durée | Remarque |
| --- | --- | --- | --- |
| (à faire) | Retour de code sur la préproduction | | |
| (à faire) | Migration corrective sur la préproduction | | |
