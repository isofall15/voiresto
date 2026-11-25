#!/usr/bin/env node
/**
 * Analyse des secrets oubliés dans le dépôt Git : l'HISTORIQUE COMPLET (toutes les branches, toutes les
 * révisions, y compris les lignes supprimées depuis) et l'arbre de travail (fichiers suivis et non suivis,
 * hors fichiers ignorés par Git). Aucune valeur n'est jamais affichée : seulement le type de secret, le
 * fichier, la ligne et la révision. Code de sortie : 0 si rien n'est trouvé, 1 sinon.
 *
 *   node scripts/scan-secrets.mjs               historique et arbre de travail (script « npm run scan:secrets »)
 *   node scripts/scan-secrets.mjs --worktree    arbre de travail seulement
 *
 * Les valeurs d'essai des tests commencent par « essai » ou « placeholder » (convention du dépôt) : elles ne
 * sont pas signalées. Voir docs/security.md, section 7.2, et docs/runbooks/environments.md.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PATTERNS = [
  {
    name: 'jeton JWT (clé Supabase héritée)',
    re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  {
    name: 'clé secrète Supabase (sb_secret_)',
    re: /(sb_secret_[A-Za-z0-9_-]{16,})/,
    allowValue: /^sb_secret_essai/i,
  },
  { name: 'clé privée (PEM)', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'clé d’accès AWS', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'jeton GitHub', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
  { name: 'clé Stripe de production', re: /\bsk_live_[A-Za-z0-9]{16,}\b/ },
  {
    name: 'clé d’essai SasPay (sk_test_)',
    re: /\b(sk_test_[A-Za-z0-9]{16,})\b/,
    // Les valeurs d'essai des tests (« sk_test_essai… ») sont tolérées ; une vraie clé du bac à sable ne l'est jamais.
    allowValue: /^sk_test_essai/i,
  },
  { name: 'jeton Slack', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  {
    name: 'valeur d’un secret du projet',
    re: /\b(?:SUPABASE_SERVICE_ROLE_KEY|UPSTASH_REDIS_REST_TOKEN|CRON_SECRET|SECURITY_HMAC_KEY|PAYMENT_MOCK_WEBHOOK_SECRET|SAASPAY_API_KEY|SAASPAY_WEBHOOK_SECRET|SMTP_PASSWORD)\s*[:=]\s*["']?([A-Za-z0-9+/_=-]{16,})/,
    // Le groupe capturé est la valeur : les valeurs d'essai sont tolérées.
    allowValue: /^(sb_secret_|sk_test_)?(essai|placeholder|ci-placeholder|exemple)/i,
  },
];

/** Fichiers binaires ou volumineux et sans intérêt : jamais analysés dans l'arbre de travail. */
const SKIPPED_FILES =
  /\.(png|jpe?g|webp|avif|ico|gif|ai|pdf|svg|woff2?|ttf|zip|gz)$|(^|\/)package-lock\.json$/i;

/** Analyse un texte ; retourne les types de secrets trouvés (jamais leur valeur). */
export function scanLine(line) {
  const found = [];
  for (const { name, re, allowValue } of PATTERNS) {
    const match = re.exec(line);
    if (!match) continue;
    if (allowValue && match[1] && allowValue.test(match[1])) continue;
    found.push(name);
  }
  return found;
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });
  if (result.status !== 0)
    throw new Error(`git ${args[0]} a échoué : ${(result.stderr || '').trim()}`);
  return result.stdout;
}

/** Arbre de travail : fichiers suivis et non suivis, hors fichiers ignorés. */
export function scanWorktree(cwd) {
  const findings = [];
  const files = git(cwd, ['ls-files', '-co', '--exclude-standard', '-z'])
    .split('\0')
    .filter(Boolean);
  for (const file of files) {
    if (SKIPPED_FILES.test(file)) continue;
    let content;
    try {
      content = readFileSync(join(cwd, file), 'utf8');
    } catch {
      continue; // fichier supprimé mais encore suivi, ou illisible
    }
    content.split(/\r?\n/).forEach((line, index) => {
      for (const kind of scanLine(line))
        findings.push({ where: 'arbre de travail', file, line: index + 1, kind });
    });
  }
  return findings;
}

/** Historique : toutes les lignes ajoutées par toutes les révisions de toutes les branches. */
export function scanHistory(cwd) {
  const findings = [];
  const hasCommits =
    spawnSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], { cwd }).status === 0;
  if (!hasCommits) return findings;

  const log = git(cwd, [
    'log',
    '--all',
    '-p',
    '--no-color',
    '--no-textconv',
    '--format=@@commit %H',
  ]);
  let commit = '';
  let file = '';
  for (const line of log.split('\n')) {
    if (line.startsWith('@@commit ')) commit = line.slice(9, 16);
    else if (line.startsWith('+++ ')) file = line.slice(4).replace(/^b\//, '');
    else if (line.startsWith('+') && !SKIPPED_FILES.test(file)) {
      for (const kind of scanLine(line.slice(1)))
        findings.push({ where: `historique (${commit})`, file, kind });
    }
  }
  return findings;
}

export function main(argv = process.argv.slice(2), cwd = process.cwd()) {
  const findings = [...scanWorktree(cwd), ...(argv.includes('--worktree') ? [] : scanHistory(cwd))];

  if (findings.length > 0) {
    console.error(
      `Analyse des secrets : ${findings.length} trouvaille(s) (valeurs non affichées).`,
    );
    for (const f of findings) {
      console.error(` - ${f.kind} : ${f.file}${f.line ? `:${f.line}` : ''} [${f.where}]`);
    }
    console.error(
      'Remplacer le secret (nouvelle clé), puis nettoyer l’historique si besoin : voir docs/security.md.',
    );
    return 1;
  }
  console.log(
    argv.includes('--worktree')
      ? 'Analyse des secrets : aucune trouvaille dans l’arbre de travail.'
      : 'Analyse des secrets : aucune trouvaille (historique complet et arbre de travail).',
  );
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    process.exit(main());
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  }
}
