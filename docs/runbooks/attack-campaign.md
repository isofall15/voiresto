# Campagne d'attaque par des agents (prompt 29)

Des agents sans mémoire de la conception de l'application l'attaquent, **sur l'ordinateur seulement**, avec des données
inventées. Ils ne modifient rien dans le dépôt. Le rapport de chaque campagne est dans `docs/security/`.

## Les pièces

| Fichier | Rôle |
|---|---|
| `.claude/agents/attaquant-*.md` | Les six agents (authentification, autorisations, injections, paiements, fichiers, infrastructure) : outils `Read, Grep, Glob, Bash` seulement |
| `scripts/security/attack-guard.mjs` | Garde-fou appelé avant chaque outil d'un agent (testé par `tests/security/attack-guard.test.ts`) |
| `scripts/security/attack-server.mjs` | Application cible : version construite, secrets tirés au hasard, aucun service tiers |
| `scripts/security/attack-setup.mjs` | Copie du code sans secret, données inventées, fiches de mission, empreintes du dépôt |
| `scripts/security/attack-state.mjs` | État des victimes, en lecture seule |

## Déroulement

1. Ouvrir une **nouvelle** conversation Claude Code (ou relancer l'application) : les agents ne sont lus qu'au démarrage.
2. Démarrer la pile locale (`npm run db:start`), puis repartir d'une base propre (`npm run db:reset`) et construire
   (`npm run build`).
3. Choisir un dossier de travail neuf, hors du dépôt, nommé `attaque-voiresto` (un nouveau par vague, pour qu'aucun agent
   ne lise les notes d'une vague précédente).
4. Lancer les deux serveurs avec l'outil d'aperçu (`.claude/launch.json`, non versionné), configurations `attaque`
   (port 3201, avec `--turnstile`) et `attaque-auth` (port 3200) :
   `node scripts/security/attack-server.mjs <port> <dossier>/out/serveur-<port>.log [--turnstile]`.
5. Préparer le terrain : `node scripts/security/attack-setup.mjs <dossier>`.
6. Lancer les agents, trois à la fois au plus (poste de 8 Go), en leur donnant le chemin du dossier. Chacun commence par une
   commande « canari » qui doit être refusée ; sinon il s'arrête.
7. Vérifier que rien n'a bougé : `node scripts/security/attack-setup.mjs <dossier> --verify`.
8. Rassembler les rapports, vérifier chaque faille, puis arrêter les serveurs et `npm run db:reset` (les données
   d'attaque fausseraient les tests de parcours de la recherche).

## Limites

- Le garde-fou est un filet contre les fausses manœuvres, pas un bac à sable étanche.
- Les agents reçoivent, comme toute conversation ouverte dans le projet, les règles de `CLAUDE.md`.
- Les réglages des services hébergés (Supabase, Vercel, prestataires) ne sont pas éprouvés.
- Ceci ne remplace pas un test d'intrusion mené par des professionnels.
