#!/usr/bin/env node
/**
 * Le dépôt GitHub est-il synchronisé ? (cahier, partie 16 ; docs/non-regression-matrix.md, NR-D05)
 *
 *   node scripts/check-repo-sync.mjs        script « npm run check:sync », à lancer après chaque envoi
 *
 * En LECTURE SEULE : la tête de la branche distante est lue avec « git ls-remote » (rien n'est téléchargé, rien n'est écrit,
 * rien n'est envoyé). Synchronisé = la branche courante a exactement la même tête que sur « origin » et aucun fichier du
 * projet n'est modifié ou nouveau. Les dossiers propres au poste de travail (ci-dessous) ne comptent pas : ils ne sont
 * jamais envoyés. Code de sortie : 0 si synchronisé, 1 sinon.
 */
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Jamais envoyés (consigne du propriétaire) : les demandes de phase et les réglages locaux de l'outil. */
export const LOCAL_ONLY = ['prompts/', '.claude/launch.json'];

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { ok: result.status === 0, out: (result.stdout ?? '').replace(/\s+$/, '') };
}

/** Vrai seulement à la RACINE d'un dépôt : un dossier placé sous un autre dépôt (dossier personnel...) n'est pas examiné. */
function isRepositoryRoot(cwd) {
  const top = git(cwd, 'rev-parse', '--show-toplevel');
  return top.ok && realpathSync.native(top.out) === realpathSync.native(cwd);
}

export function inspectRepository(cwd, remote = 'origin') {
  const branch = git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (!branch.ok || !isRepositoryRoot(cwd)) {
    return { synced: false, problems: ['Ce dossier n’est pas la racine d’un dépôt Git avec au moins un commit.'] };
  }

  const problems = [];
  const status = git(cwd, '-c', 'core.quotepath=false', 'status', '--porcelain=v1', '--untracked-files=all');
  const pending = status.out
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3).split(' -> ').at(-1))
    .filter((path) => !LOCAL_ONLY.some((local) => path === local || (local.endsWith('/') && path.startsWith(local))));
  if (pending.length > 0) problems.push(`Fichiers non enregistrés : ${pending.join(', ')}`);

  if (branch.out === 'HEAD') {
    problems.push('Aucune branche courante (tête détachée).');
  } else {
    const local = git(cwd, 'rev-parse', 'HEAD').out;
    const distant = git(cwd, 'ls-remote', '--exit-code', remote, `refs/heads/${branch.out}`);
    if (!distant.ok) problems.push(`La branche « ${branch.out} » est introuvable sur « ${remote} » (ou « ${remote} » est injoignable).`);
    else if (distant.out.split(/\s+/)[0] !== local) {
      problems.push(`La branche « ${branch.out} » diffère entre ce poste et « ${remote} » : envoyer ou récupérer les commits.`);
    }
  }
  return { synced: problems.length === 0, problems };
}

export function main(cwd = process.cwd(), log = console.log) {
  const { synced, problems } = inspectRepository(cwd);
  if (synced) log('Dépôt synchronisé : même tête que sur « origin », aucun fichier en attente.');
  else for (const problem of problems) log(problem);
  return synced ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
