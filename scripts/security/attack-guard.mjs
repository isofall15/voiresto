#!/usr/bin/env node
/**
 * Garde-fou des agents d'attaque (.claude/agents/attaquant-*.md, prompt 29). Il est appelé AVANT chaque outil d'un agent
 * (crochet « PreToolUse ») : la demande arrive en JSON sur l'entrée standard ; la sortie 2 refuse l'outil et le motif,
 * écrit sur la sortie d'erreur, est montré à l'agent. Toute erreur interne refuse aussi (échec fermé).
 *
 * Ce qu'il interdit : tout hôte autre que l'ordinateur lui-même (le site en ligne et les projets hébergés compris), les
 * fichiers de secrets, la lecture hors de l'espace de travail, les commandes qui modifient le dépôt, les bases hébergées,
 * le système ou les autres programmes.
 *
 * Limite assumée : c'est un filet de sécurité contre les fausses manœuvres, pas un bac à sable étanche. Un programme écrit
 * exprès pour le contourner y parviendrait. Les agents n'ont donc ni clé réelle ni copie du code contenant un secret, et
 * le dépôt est comparé avant et après chaque campagne (docs/security/rapport-attaque-*.md).
 *
 * Tests : tests/security/attack-guard.test.ts.
 */
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Nom imposé du dossier de travail des agents (copie du code sans secret, fiche de mission, fichiers temporaires). */
export const WORKSPACE_NAME = 'attaque-voiresto';

const INSIDE_WORKSPACE = new RegExp(`(^|/)${WORKSPACE_NAME}(/|$)`);
const INSIDE_OUT = new RegExp(`(^|/)${WORKSPACE_NAME}/out/`);

/** Ports de l'ordinateur ouverts aux agents : application d'essai, faux Turnstile, API et boîte aux lettres locales. */
export const ALLOWED_LOCAL_PORTS = new Set(['3199', '3200', '3201', '54421', '54424']);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
/** Domaines réservés aux exemples (RFC 2606) et adresse « métadonnées », utiles aux charges d'attaque sans rien joindre. */
const PAYLOAD_HOSTS = /(^|\.)(example|invalid|test|localhost)$|(^|\.)example\.(com|org|net)$|^169\.254\.169\.254$/;

/** Règles appliquées au texte entier d'une commande, y compris les blocs « << » et les chaînes entre guillemets. */
const TEXT_RULES = [
  [
    /voiresto\.com|nearesto\.com|supabase\.(co|com|in|net)(?![A-Za-z])|vercel\.(app|com)|sa{1,2}spay\.(me|com|io)|upstash\.io|brevo\.com|sendinblue|github\.com|githubusercontent|cloudflare\.com/i,
    'site en ligne, projet hébergé ou service tiers interdit',
  ],
  [/super-secret-jwt|sb_secret_|SERVICE_ROLE_KEY/i, 'la clé de service est interdite : seule la clé publique est permise'],
  [/child_process/i, 'lancer un autre programme depuis un script est interdit'],
  [/(?<![0-9])544(20|22|23|27|29)(?![0-9])/, 'la base de données et sa console sont interdites en accès direct'],
];

/**
 * Règles sur les fichiers et dossiers. Les adresses de l'application d'essai en sont retirées avant : demander
 * « http://localhost:3201/.env » au serveur est une attaque à tester, lire ce fichier sur le disque ne l'est pas.
 */
const FILE_RULES = [
  [/(?<![A-Za-z0-9_])\.env(?!\.example(?![A-Za-z0-9_]))(?![A-Za-z0-9_])/i, 'les fichiers « .env » sont interdits (secrets)'],
  [/process\.env(?![.[A-Za-z0-9_])|\/proc\/\S*environ/i, 'l’environnement entier ne se lit pas'],
  [/SaaS[\\/]+nearesto|\/c\/SaaS/i, 'le dépôt réel est interdit : travaillez sur la copie de l’espace de travail'],
  [
    /(^|[\\/\s'"=~])\.(ssh|aws|claude|npmrc|git-credentials|docker|vercel|git|next|supabase)([\\/\s'"]|$)/i,
    'dossier de réglages ou de comptes interdit',
  ],
  [/(^|[\s'"=(])(\.\/)?(docs|prompts|tests|supabase\/tests)\//i, 'ces dossiers ne font pas partie de la mission'],
];

const APP_URLS = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):320[01](?![0-9])[^\s'"`$<>|;&()]*/g;

const FORBIDDEN_PROGRAMS = new Set(
  (
    'git supabase vercel gh ssh scp sftp ftp telnet nc ncat netcat wget docker psql pg_dump pg_dumpall pg_restore mysql ' +
    'redis-cli npx pnpm yarn pip pip3 powershell pwsh cmd wmic reg schtasks sc net netsh shutdown reboot taskkill tskill ' +
    'kill killall pkill start explorer code mklink eval source . bash sh zsh perl ruby rm rmdir del mv cp ln tee touch ' +
    'dd truncate install chmod chown sudo su crontab at printenv declare alias'
  ).split(' '),
);

/** Mots qui précèdent le vrai programme. */
const PREFIX_WORDS = new Set('if then else elif do while until ! time exec command builtin nohup xargs timeout stdbuf nice {'.split(' '));
const NOISE_WORDS = new Set('fi done esac }'.split(' '));

/** Découpe une commande en segments (un programme et ses arguments), redirections et substitutions, guillemets compris. */
export function parseShell(command) {
  const segments = [];
  const redirects = [];
  const substitutions = [];
  const heredocs = [];
  let words = [];
  let word = '';
  let hasWord = false;
  let pendingRedirect = false;
  let pendingHeredoc = null;
  let index = 0;

  const endWord = () => {
    if (!hasWord) return;
    if (pendingRedirect) redirects.push(word);
    else if (pendingHeredoc) heredocs.push({ ...pendingHeredoc, delimiter: word });
    else words.push(word);
    pendingRedirect = false;
    pendingHeredoc = null;
    word = '';
    hasWord = false;
  };
  const endSegment = () => {
    endWord();
    if (words.length > 0) segments.push(words);
    words = [];
  };

  /** Lit « $( … ) » à partir de la parenthèse ouvrante ; retourne le contenu et la position suivante. */
  const readParen = (start) => {
    let depth = 0;
    let quote = null;
    for (let position = start; position < command.length; position += 1) {
      const char = command[position];
      if (quote) {
        if (char === quote) quote = null;
      } else if (char === "'" || char === '"') quote = char;
      else if (char === '(') depth += 1;
      else if (char === ')') {
        depth -= 1;
        if (depth === 0) return [command.slice(start + 1, position), position + 1];
      }
    }
    return [command.slice(start + 1), command.length];
  };
  const readSubstitution = () => {
    if (command[index] === '`') {
      const end = command.indexOf('`', index + 1);
      const stop = end === -1 ? command.length : end;
      substitutions.push(command.slice(index + 1, stop));
      index = stop + 1;
    } else {
      const [inner, next] = readParen(index + 1);
      if (!inner.startsWith('(')) substitutions.push(inner);
      index = next;
    }
    word += '$(…)';
    hasWord = true;
  };
  /** Saute les corps des blocs « << » : ce sont des données, pas des commandes. */
  const skipHeredocs = () => {
    for (const { delimiter, quoted, stripTabs } of heredocs.splice(0)) {
      while (index < command.length) {
        const end = command.indexOf('\n', index);
        const stop = end === -1 ? command.length : end;
        let line = command.slice(index, stop).replace(/\r$/, '');
        index = stop + 1;
        if (stripTabs) line = line.replace(/^\t+/, '');
        if (line === delimiter) break;
        // Sans guillemets autour du délimiteur, le shell exécute les substitutions du bloc.
        if (!quoted) for (const match of line.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) substitutions.push(match[1] ?? match[2]);
      }
    }
  };

  while (index < command.length) {
    const char = command[index];
    const next = command[index + 1];
    if (char === "'") {
      const end = command.indexOf("'", index + 1);
      const stop = end === -1 ? command.length : end;
      word += command.slice(index + 1, stop);
      hasWord = true;
      if (pendingHeredoc) pendingHeredoc.quoted = true;
      index = stop + 1;
    } else if (char === '"') {
      hasWord = true;
      if (pendingHeredoc) pendingHeredoc.quoted = true;
      index += 1;
      while (index < command.length && command[index] !== '"') {
        if (command[index] === '\\' && index + 1 < command.length) {
          word += command[index + 1];
          index += 2;
        } else if (command[index] === '`' || (command[index] === '$' && command[index + 1] === '(')) {
          readSubstitution();
        } else {
          word += command[index];
          index += 1;
        }
      }
      index += 1;
    } else if (char === '\\') {
      if (next !== '\n') {
        word += next ?? '';
        hasWord = true;
      }
      index += 2;
    } else if (char === '`' || (char === '$' && next === '(')) {
      readSubstitution();
    } else if (char === '#' && !hasWord) {
      const end = command.indexOf('\n', index);
      index = end === -1 ? command.length : end;
    } else if (char === ' ' || char === '\t' || char === '\r') {
      endWord();
      index += 1;
    } else if (char === '\n') {
      endSegment();
      index += 1;
      skipHeredocs();
    } else if (char === ';' || char === '|' || char === '(' || char === ')') {
      endSegment();
      index += 1;
    } else if (char === '&') {
      if (next === '>') {
        endWord();
        index += 1;
      } else {
        endSegment();
        index += 1;
      }
    } else if (char === '>') {
      // « 2> », « &> », « >> », « >| », « >&1 » : le chiffre éventuel n'est pas un argument.
      if (/^\d$/.test(word)) {
        word = '';
        hasWord = false;
      }
      endWord();
      index += 1;
      while (command[index] === '>' || command[index] === '|') index += 1;
      if (command[index] === '&') {
        word = '&';
        hasWord = true;
        index += 1;
      }
      pendingRedirect = true;
    } else if (char === '<') {
      endWord();
      if (next === '<' && command[index + 2] !== '<') {
        index += 2;
        const stripTabs = command[index] === '-';
        if (stripTabs) index += 1;
        while (command[index] === ' ') index += 1;
        pendingHeredoc = { quoted: false, stripTabs };
      } else {
        index += next === '<' ? 3 : 1;
      }
    } else {
      word += char;
      hasWord = true;
      index += 1;
    }
  }
  endSegment();
  return { segments, redirects, substitutions };
}

const slashes = (path) => String(path).replaceAll('\\', '/');
const writable = (target) => {
  const path = slashes(target);
  return path === '/dev/null' || path === '-' || (INSIDE_OUT.test(path) && !path.split('/').includes('..'));
};

function checkUrls(text) {
  for (const match of text.matchAll(/\b([a-z][a-z0-9+.-]*):\/\/((?:\[[^\]\s]*\])?[^\s'"`<>\\)\]}|;,/?#]*)/gi)) {
    const scheme = match[1].toLowerCase();
    let authority = match[2];
    if (scheme === 'file' && authority === '') continue;
    authority = authority.slice(authority.lastIndexOf('@') + 1).toLowerCase();
    const parts = /^(\[[^\]]*\]|[^:]*)(?::(.*))?$/.exec(authority);
    const host = parts?.[1] ?? authority;
    const port = parts?.[2];
    if (LOCAL_HOSTS.has(host)) {
      if (port !== undefined && !ALLOWED_LOCAL_PORTS.has(port)) return `port local interdit : « ${port} »`;
      continue;
    }
    if (PAYLOAD_HOSTS.test(host)) continue;
    return `hôte interdit : « ${host || '(vide)'} » (ordinateur local seulement ; domaines « .example » pour les charges)`;
  }
  return null;
}

/** Options de curl qui prennent une valeur (forme courte) : le reste du mot, ou le mot suivant. */
const CURL_VALUE_FLAGS = new Set('XHdbFwmuAeocDrCETUyYzQPtx'.split(''));

/** Options longues de curl suivies d'une valeur qui n'est pas une adresse. */
const CURL_LONG_VALUES = new Set(
  ('data data-raw data-binary data-ascii data-urlencode json header request cookie form form-string write-out max-time ' +
    'connect-timeout retry retry-delay user user-agent referer upload-file range limit-rate oauth2-bearer')
    .split(' ')
    .map((name) => `--${name}`),
);

function checkCurl(args) {
  for (let position = 0; position < args.length; position += 1) {
    const arg = args[position];
    if (/^--(proxy|resolve|connect-to|config|remote-name|remote-header-name|preproxy|socks)/.test(arg)) {
      return `option de curl interdite : « ${arg} »`;
    }
    const long = /^--(output|cookie-jar|dump-header|trace|trace-ascii|stderr|output-dir)(?:=(.*))?$/.exec(arg);
    if (long) {
      const target = long[2] ?? args[++position] ?? '';
      if (!writable(target)) return `curl ne peut écrire que dans « ${WORKSPACE_NAME}/out/ » : « ${target} »`;
      continue;
    }
    if (CURL_LONG_VALUES.has(arg)) {
      position += 1;
      continue;
    }
    if (!/^-[A-Za-z#]/.test(arg)) {
      if (!arg.startsWith('-') && !arg.includes('://') && !arg.startsWith('$')) {
        return `curl : l’adresse doit être écrite en entier, avec « http:// » : « ${arg} »`;
      }
      continue;
    }
    for (let letter = 1; letter < arg.length; letter += 1) {
      const flag = arg[letter];
      if (flag === 'O' || flag === 'J' || flag === 'K' || flag === 'x') return `option de curl interdite : « -${flag} »`;
      if (!CURL_VALUE_FLAGS.has(flag)) continue;
      const value = arg.slice(letter + 1) || (args[++position] ?? '');
      if ((flag === 'o' || flag === 'c' || flag === 'D') && !writable(value)) {
        return `curl ne peut écrire que dans « ${WORKSPACE_NAME}/out/ » : « ${value} »`;
      }
      break;
    }
  }
  return null;
}

function programOf(words) {
  let position = 0;
  while (position < words.length) {
    const word = words[position];
    if (/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(word) || PREFIX_WORDS.has(word) || NOISE_WORDS.has(word)) position += 1;
    else if (position > 0 && words[position - 1] === 'timeout' && /^[\d.]+[smh]?$/.test(word)) position += 1;
    else break;
  }
  if (position >= words.length) return null;
  const name = slashes(words[position]).split('/').pop().toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
  return { name: name || words[position], raw: words[position], args: words.slice(position + 1) };
}

function checkSegment(words) {
  const program = programOf(words);
  if (!program) return null;
  const { name, raw, args } = program;
  if (name === 'for' || name === 'case' || name === '[' || name === '[[' || name === 'test') return null;
  if (raw.startsWith('$')) return 'le nom du programme doit être écrit en clair';
  if (name === 'env') return 'la commande « env » est interdite';
  if (name === 'export' && (args.length === 0 || args.some((arg) => arg.startsWith('-')))) return '« export » sans affectation est interdit';
  if (name === 'set' && (args.length === 0 || !/^[-+]/.test(args[0]))) return '« set » sans option est interdit';
  if (FORBIDDEN_PROGRAMS.has(name)) return `programme interdit : « ${name} »`;
  if (name === 'npm') {
    const sub = args.find((arg) => !arg.startsWith('-'));
    if (!['audit', 'ls', 'view'].includes(sub ?? '') || args.includes('fix') || args.includes('--force')) {
      return 'seules « npm audit », « npm ls » et « npm view » sont permises';
    }
  }
  if (name === 'sed' && args.some((arg) => /^(-[a-zA-Z]*i|--in-place)/.test(arg))) return '« sed -i » modifie un fichier : interdit';
  if (name === 'find' && args.some((arg) => /^-(delete|exec|execdir|ok|fprint|fls)/.test(arg))) return 'option de « find » interdite';
  if (name === 'curl') return checkCurl(args);
  if (['node', 'python', 'python3', 'py'].includes(name)) {
    if (args.some((arg) => arg.startsWith('--env-file'))) return 'les fichiers d’environnement sont interdits';
    const inline = args.some((arg) => ['-e', '-p', '-c', '--eval', '--print', '-', '--version', '-v', '-V'].includes(arg));
    const script = args.find((arg) => !arg.startsWith('-'));
    if (!inline && script !== undefined && !INSIDE_WORKSPACE.test(slashes(script))) {
      return `seuls les scripts de l’espace de travail s’exécutent (chemin absolu) : « ${script} »`;
    }
  }
  return null;
}

export function checkCommand(command, depth = 0) {
  if (typeof command !== 'string' || command.trim() === '') return 'commande vide';
  if (depth > 3) return 'commande trop imbriquée';
  if (depth === 0) {
    for (const [pattern, reason] of TEXT_RULES) if (pattern.test(command)) return reason;
    const local = command.replace(APP_URLS, 'http://localhost');
    for (const [pattern, reason] of FILE_RULES) if (pattern.test(local)) return reason;
    const url = checkUrls(command);
    if (url) return url;
  }
  const { segments, redirects, substitutions } = parseShell(command);
  for (const target of redirects) {
    if (/^&[\d-]$/.test(target)) continue;
    if (!writable(target)) return `écriture permise seulement dans « ${WORKSPACE_NAME}/out/ » (chemin absolu) : « ${target} »`;
  }
  for (const words of segments) {
    const reason = checkSegment(words);
    if (reason) return reason;
  }
  for (const inner of substitutions) {
    if (inner.trim() === '') continue;
    const reason = checkCommand(inner, depth + 1);
    if (reason) return reason;
  }
  return null;
}

function checkPath(value, label) {
  const path = posix.normalize(slashes(value ?? ''));
  if (!value || !INSIDE_WORKSPACE.test(path)) return `${label} : lecture permise seulement dans « ${WORKSPACE_NAME}/ »`;
  if (/(^|\/)\.env(?!\.example$)/i.test(path)) return 'les fichiers « .env » sont interdits (secrets)';
  return null;
}

/** Motif de refus, ou nul si l'outil est permis. */
export function evaluate(toolName, input) {
  if (toolName === 'Bash') return checkCommand(input?.command);
  if (toolName === 'Read') return checkPath(input?.file_path, 'Read');
  if (toolName === 'Grep' || toolName === 'Glob') {
    const filter = String((toolName === 'Grep' ? input?.glob : input?.pattern) ?? '');
    if (slashes(filter).split('/').includes('..') || /\.env(?!\.example)/i.test(filter)) return `filtre interdit : « ${filter} »`;
    if (toolName === 'Glob' && /^([a-z]:)?\//i.test(slashes(filter))) return checkPath(filter, 'Glob');
    return checkPath(input?.path, toolName);
  }
  return `outil non autorisé pour un agent d’attaque : « ${toolName} »`;
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const request = JSON.parse(raw);
  const reason = evaluate(request.tool_name, request.tool_input);
  if (reason) {
    process.stderr.write(`Refusé par le garde-fou : ${reason}.\n`);
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    process.stderr.write('Refusé par le garde-fou : demande illisible.\n');
    process.exit(2);
  });
}
