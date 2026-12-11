# Sauvegarde et restauration (phase 31)

Outils de la sauvegarde chiffrée de la base. Procédure complète, décisions et limites : [docs/runbooks/restauration.md](../../docs/runbooks/restauration.md).

| Fichier | Rôle |
| --- | --- |
| `backup.mjs` | Exporte la base (structure, données, migrations appliquées), écrit un manifeste (empreintes, comptages de lignes) et chiffre le tout avec la clé **publique** age. Un seul fichier en sortie : `voiresto-<horodatage>.tar.age` |
| `publish.mjs` | Dépose le fichier chiffré dans le dépôt GitHub **privé** des copies (une release par sauvegarde), relit taille et empreinte chez GitHub, puis applique la rotation (7 jours, 4 semaines, 12 mois) |
| `restore.mjs` | Déchiffre (clé **privée**), vérifie l'archive, vide puis recharge les tables, compare les comptages au manifeste |
| `photos.mjs` | Copie les **photos** (buckets du stockage) par le protocole S3 avec le client `aws`, vérifie les comptages contre ce que le stockage annonce, calcule l'empreinte de chaque fichier et chiffre le tout dans `photos-<horodatage>.tar.age` (même horodatage que la base). Ne supprime jamais rien |
| `restore-photos.mjs` | Déchiffre, vérifie l'empreinte de chaque fichier contre le manifeste, envoie les photos dans les buckets de la cible (vierge) sans jamais rien supprimer, compare les comptages. Mêmes gardes de cible que `restore.mjs` |
| `install-age.sh` | Installe `age` sur un exécuteur GitHub, version et empreinte figées |
| `lib/` | Rotation (`retention`), manifeste (`manifest`), garde de la cible (`target-guard`), expurgation des sorties (`scrub`), chiffrement (`age`), archive (`archive`), accès à la base (`database`), exécution de commandes (`exec`) |

Règles : aucune clé ni chaîne de connexion dans le dépôt ni dans un journal (toute sortie passe par `lib/scrub.mjs`) ; la restauration refuse la production sans `--allow-production` et `--confirm-target` ; le dossier de travail en clair est supprimé dans tous les cas.

Essai complet sur la base locale (pile Supabase démarrée, Docker et `age` installés) : `npm run test:backup`. **Ce test vide la base locale puis la restaure.**
