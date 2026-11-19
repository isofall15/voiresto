# Matrice de non-régression

Cette matrice relie chaque exigence du cahier des charges (partie 16, « Exigences de qualité et critères de validation ») aux tests qui la protègent. Règles (CLAUDE.md, section 6) :

- une ligne par fonctionnalité : exigence, fichiers de test, date ;
- la colonne « Fichiers de test » est **vide tant que le test n'existe pas** ; elle est remplie au fil des prompts, dans la même livraison que la fonctionnalité ;
- aucune ligne n'est supprimée ni affaiblie pour faire passer un test, sauf justification écrite et validée ;
- chaque bug corrigé ajoute un test (et, si besoin, une ligne).

« Niveau de test visé » indique les types de tests prévus : Vitest (unitaires), Testing Library (composants), Playwright (parcours), pgTAP (base de données et RLS), tests de sécurité et de performance (dossiers `tests/security` et `tests/performance`). « Référence » renvoie au document de conception concerné.

| ID | Catégorie | Fonctionnalité | Exigence (cahier, partie 16) | Phase du cahier | Niveau de test visé | Référence | Fichiers de test | Date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| NR-F01 | Fonctionnalités | Comptes | Un utilisateur peut créer et vérifier son compte. | 4 | Vitest (schémas), Playwright (inscription, vérification), pgTAP (profil créé par déclencheur) | [database.md](database.md) §4.1 ; [security.md](security.md) §6 | | |
| NR-F02 | Fonctionnalités | Restaurants | Un restaurateur peut créer plusieurs restaurants. | 6 | Vitest, Playwright, pgTAP | [database.md](database.md) §4.5 | | |
| NR-F03 | Fonctionnalités | Abonnements | Chaque restaurant possède son abonnement indépendant. | 9 | pgTAP (unicité par restaurant, création par déclencheur), Vitest | [database.md](database.md) §4.9 | | |
| NR-F04 | Fonctionnalités | Géographie | Les formulaires géographiques respectent les dépendances. | 5 | Testing Library, Playwright, pgTAP (cohérence parent et niveau) | [geography-strategy.md](geography-strategy.md) §3 | | |
| NR-F05 | Fonctionnalités | Menus | Chaque restaurant peut créer au maximum quinze menus par catégorie. | 7 | pgTAP (déclencheur, accès concurrents), Vitest, Playwright | [database.md](database.md) §4.8 | | |
| NR-F06 | Fonctionnalités | Menus | Les horaires sont correctement affichés. | 7 | Vitest (fuseau, traversée de minuit), Playwright | [database.md](database.md) §1 et §4.7 | | |
| NR-F07 | Fonctionnalités | Abonnements | Les restaurants expirés deviennent invisibles. | 9 | pgTAP (éligibilité), test de la tâche d'expiration, Playwright | [architecture.md](architecture.md) ADR-003 et ADR-005 | | |
| NR-F08 | Fonctionnalités | Recherche | Les restaurants proches apparaissent en priorité. | 8 | pgTAP (ordre par distance), Vitest, Playwright | [architecture.md](architecture.md) ADR-003 | | |
| NR-F09 | Fonctionnalités | Contact | Le bouton WhatsApp fonctionne. | 8 | Testing Library (lien et libellé), Playwright | CLAUDE.md §7 | | |
| NR-F10 | Fonctionnalités | Pages publiques | Les pages publiques sont accessibles sans authentification. | 8 et 11 | Playwright | [rendering-strategy.md](rendering-strategy.md) §2.1 | | |
| NR-S01 | Sécurité | Isolation des données | Un restaurateur ne peut pas consulter les données privées d'un autre. | 3 | pgTAP, `tests/security` | [security.md](security.md) M1 | | |
| NR-S02 | Sécurité | Administration | Les utilisateurs non autorisés ne peuvent pas accéder à l'administration. | 10 | pgTAP, Playwright, `tests/security` | [security.md](security.md) M2 ; [roles-permissions.md](roles-permissions.md) | | |
| NR-S03 | Sécurité | Validation serveur | Les API valident toutes les données côté serveur. | 3, puis chaque phase | Vitest (schémas stricts), `tests/security` | [security.md](security.md) §3 | | |
| NR-S04 | Sécurité | Secrets | Les clés secrètes ne sont pas exposées. | 2 | Contrôle de l'intégration continue, test du bundle, Vitest (schéma des variables) | [security.md](security.md) §7 | | |
| NR-S05 | Sécurité | Paiements | Les paiements sont vérifiés côté serveur. | 9 | Vitest, `tests/security` (webhooks forgés, rejoués, montants falsifiés), pgTAP | [security.md](security.md) M3 ; [architecture.md](architecture.md) ADR-004 | | |
| NR-S06 | Sécurité | RLS | Les politiques RLS sont testées. | 3 | pgTAP (accès autorisés et interdits par rôle), contrôle de l'intégration continue | [database.md](database.md) §8 ; [roles-permissions.md](roles-permissions.md) §7 | | |
| NR-P01 | Performance | Recherche | Dix restaurants maximum sont chargés lors de la première recherche. | 8 | pgTAP, Vitest, Playwright | [architecture.md](architecture.md) ADR-003 | | |
| NR-P02 | Performance | API publiques | Les réponses API sont optimisées. | 8 | Vitest (champs minimaux), `tests/performance` | [rendering-strategy.md](rendering-strategy.md) §2.5 | | |
| NR-P03 | Performance | Images | Les images sont compressées. | 6 | Vitest, `tests/security` (téléversement), Playwright | [security.md](security.md) M5 ; [scalability.md](scalability.md) §6 | | |
| NR-P04 | Performance | Pages publiques | Les pages publiques restent rapides sur mobile. | 12 | `tests/performance` (budgets), Playwright (réseau lent émulé) | [scalability.md](scalability.md) §9 | | |
| NR-P05 | Performance | Hors connexion | L'interface essentielle reste accessible hors connexion après une première visite. | 11 | Playwright (hors connexion) | [architecture.md](architecture.md) ADR-010 | | |
| NR-D01 | Déploiement | Compilation | Le projet compile sans erreur. | 2 | Intégration continue : lint, vérification des types, tests, build | CLAUDE.md §8 | | |
| NR-D02 | Déploiement | Vercel | Le déploiement Vercel fonctionne. | 2 et 13 | Vérification du déploiement de prévisualisation et de production | [architecture.md](architecture.md) §4 | | |
| NR-D03 | Déploiement | Variables d'environnement | Les variables d'environnement sont correctement configurées. | 2 | Vitest (schéma des variables), script de vérification de l'environnement | [security.md](security.md) §7 | | |
| NR-D04 | Déploiement | Migrations | Les migrations de base de données sont reproductibles. | 3 | Intégration continue : reconstruction de la base locale depuis les migrations puis tests pgTAP | [database.md](database.md) §1 | | |
| NR-D05 | Déploiement | Dépôt | Le dépôt GitHub est synchronisé. | 2 et 13 | Vérification de l'état du dépôt distant avant chaque livraison | [architecture.md](architecture.md) §4 | | |

D'autres lignes seront ajoutées au fil des prompts : une par fonctionnalité livrée (par exemple la récupération du mot de passe, le rendu de droite à gauche, la conformité des jetons du design system).
