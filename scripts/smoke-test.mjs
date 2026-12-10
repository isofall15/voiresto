#!/usr/bin/env node
/**
 * Test de fumée post-déploiement (phase 30) : vérifie qu'un site DÉPLOYÉ (préproduction, puis production) répond comme
 * prévu. Il ne fait que des requêtes de LECTURE (GET) vers l'adresse donnée : aucun compte, aucune écriture, aucun
 * secret envoyé (sauf le jeton facultatif de contournement de la protection Vercel, voir plus bas).
 *
 *   node scripts/smoke-test.mjs https://<adresse>                     un déploiement
 *   node scripts/smoke-test.mjs https://<adresse> --production-host <hôte>
 *       refuse que le code du site contienne l'adresse (hôte) d'un projet de PRODUCTION : sur la préproduction,
 *       prouve que le site ne pointe pas vers la base de production (séparation des environnements)
 *   node scripts/smoke-test.mjs https://<adresse> --no-http-check     saute le contrôle HTTP -> HTTPS
 *
 * Vérifie : pages publiques (accueil, recherche, connexion), espace privé fermé sans session, tâche planifiée
 * fermée sans secret, en-têtes de sécurité (HSTS, politique de contenu, témoins Secure...), HTTPS forcé, plan du
 * site, page de conception interne non exposée, 404 sans trace d'erreur, et AUCUN SECRET dans le code envoyé au
 * navigateur ni de carte de débogage publique. Aucune valeur secrète n'est jamais affichée : seulement le type et le
 * fichier. Code de sortie : 0 si tout passe, 1 si une vérification échoue, 2 si les arguments sont invalides.
 *
 * Variable d'environnement facultative : VERCEL_AUTOMATION_BYPASS_SECRET, le jeton « Protection Bypass for
 * Automation » d'un aperçu Vercel protégé. Il est envoyé en en-tête, seulement au site testé et seulement en HTTPS,
 * jamais écrit dans la ligne de commande ni dans le rapport (docs/runbooks/deploiement.md).
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Politique minimale de HSTS : un an et les sous-domaines (le préchargement ne se demande qu'avec l'accord du propriétaire). */
const HSTS_MIN_SECONDS = 31_536_000;
/** Au plus ce nombre de fichiers JavaScript analysés, et cette taille par fichier (le test doit rester léger). */
const MAX_SCRIPTS = 100;
const MAX_TEXT_LENGTH = 4_000_000;
const SOURCE_MAP_SAMPLE = 5;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

/** Types de secrets cherchés dans le code envoyé au navigateur : le NOM est affiché, jamais la valeur. */
const SECRET_PATTERNS = [
  { name: 'clé secrète Supabase', re: /sb_secret_[A-Za-z0-9_-]{16,}/ },
  { name: 'clé privée (PEM)', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'clé d’accès AWS', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'jeton GitHub', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
  { name: 'clé de production (sk_live_)', re: /\bsk_live_[A-Za-z0-9]{16,}\b/ },
  { name: 'clé d’essai du prestataire de paiement (sk_test_)', re: /\bsk_test_[A-Za-z0-9]{16,}\b/ },
  { name: 'jeton Slack', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
];
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;

/** Rôle porté par un jeton JWT (partie centrale), ou null si ce n'est pas un jeton lisible. Jamais la valeur du jeton. */
function jwtRole(payload) {
  try {
    const role = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))?.role;
    return typeof role === 'string' && /^[a-z_]{1,30}$/.test(role) ? role : 'inconnu';
  } catch {
    return null;
  }
}

/** Types de secrets présents dans un texte (sans les valeurs). La clé publique « anon » est publique par conception. */
export function findClientSecrets(text) {
  const reasons = new Set();
  for (const { name, re } of SECRET_PATTERNS) if (re.test(text)) reasons.add(name);
  for (const match of text.matchAll(JWT)) {
    const role = jwtRole(match[1]);
    if (role !== null && role !== 'anon') reasons.add(`jeton JWT de rôle « ${role} »`);
  }
  return [...reasons];
}

/** Problèmes des en-têtes de sécurité d'une réponse (liste vide si tout est conforme). */
export function headerProblems(headers, { requireHsts, secureCookies }) {
  const problems = [];
  if (requireHsts) {
    const hsts = headers.get('strict-transport-security') ?? '';
    const maxAge = Number(/max-age=(\d+)/i.exec(hsts)?.[1] ?? 0);
    if (maxAge < HSTS_MIN_SECONDS) problems.push('Strict-Transport-Security absent ou inférieur à un an');
    else if (!/includesubdomains/i.test(hsts)) problems.push('Strict-Transport-Security sans les sous-domaines');
  }
  const csp = headers.get('content-security-policy') ?? '';
  if (!csp) problems.push('Content-Security-Policy absente');
  else {
    if (!/(^|;)\s*default-src\b/i.test(csp)) problems.push('Content-Security-Policy sans default-src');
    if (/'unsafe-eval'/i.test(csp)) problems.push('Content-Security-Policy avec unsafe-eval');
  }
  if (!/^deny$/i.test(headers.get('x-frame-options') ?? '') && !/frame-ancestors/i.test(csp)) {
    problems.push('protection contre l’encadrement absente');
  }
  if (!/^nosniff$/i.test(headers.get('x-content-type-options') ?? '')) problems.push('X-Content-Type-Options absent');
  if (!headers.get('referrer-policy')) problems.push('Referrer-Policy absent');
  if (!headers.get('permissions-policy')) problems.push('Permissions-Policy absent');
  if (headers.get('x-powered-by')) problems.push('X-Powered-By révèle la technologie');
  if (secureCookies) {
    const loose = headers.getSetCookie().filter((cookie) => !/;\s*secure\b/i.test(cookie));
    if (loose.length > 0) problems.push(`${loose.length} témoin(s) sans l’attribut Secure`);
  }
  return problems;
}

/**
 * Exécute toutes les vérifications. `fetchImpl` est injectable (tests sans réseau). Retourne
 * `{ ok, results: [{ name, ok, detail? }] }` ; ne lève jamais d'erreur : une panne devient un échec lisible.
 */
export async function runSmokeTest({
  baseUrl,
  fetchImpl = fetch,
  requireHsts,
  checkHttpRedirect,
  forbiddenHosts = [],
  bypassToken,
  timeoutMs = 20_000,
}) {
  const base = new URL(baseUrl);
  const isHttps = base.protocol === 'https:';
  const needHsts = requireHsts ?? isHttps;
  const needHttpRedirect = checkHttpRedirect ?? isHttps;
  const results = [];

  /** Requête GET sans suivre les redirections. Le jeton de contournement ne part qu'au site testé, en HTTPS. */
  async function get(path) {
    const url = new URL(path, base);
    const headers = { 'user-agent': 'voiresto-smoke-test' };
    if (bypassToken && url.origin === base.origin && isHttps) headers['x-vercel-protection-bypass'] = bypassToken;
    return fetchImpl(url.href, { method: 'GET', redirect: 'manual', headers, signal: AbortSignal.timeout(timeoutMs) });
  }
  const textOf = async (response) => (await response.text()).slice(0, MAX_TEXT_LENGTH);

  /** Enregistre une vérification : `fn` retourne un problème (texte), `{ info }` ou rien (succès). */
  async function check(name, fn) {
    try {
      const outcome = await fn();
      if (typeof outcome === 'string' && outcome) results.push({ name, ok: false, detail: outcome });
      else results.push({ name, ok: true, ...(outcome && typeof outcome === 'object' ? { detail: outcome.info } : {}) });
    } catch (error) {
      results.push({ name, ok: false, detail: `requête impossible (${error?.name ?? 'Error'})` });
    }
  }

  const memo = (fn) => {
    let promise;
    return () => (promise ??= fn());
  };
  const home = memo(async () => {
    const response = await get('/fr');
    return { response, text: await textOf(response) };
  });
  /** Fichiers JavaScript du site (même origine seulement), avec leur contenu. */
  const bundle = memo(async () => {
    const { text } = await home();
    const urls = new Set();
    for (const match of text.matchAll(/(?:src|href)="([^"]+?\.js[^"]*)"/g)) {
      const url = new URL(match[1], base);
      if (url.origin === base.origin) urls.add(url.href);
    }
    const files = [];
    for (const url of [...urls].slice(0, MAX_SCRIPTS)) {
      const response = await get(url);
      if (response.status === 200) files.push({ url, text: await textOf(response) });
    }
    return files;
  });

  const page = (name, path, lang) =>
    check(name, async () => {
      const response = await get(path);
      if (response.status !== 200) return `réponse ${response.status} au lieu de 200`;
      const body = await textOf(response);
      if (!/<html[^>]*>/i.test(body)) return 'la réponse n’est pas une page HTML';
      if (lang && !new RegExp(`<html[^>]*\\blang="${lang}`, 'i').test(body)) return `langue de la page différente de « ${lang} »`;
    });

  await page('Accueil (/fr)', '/fr', 'fr');
  await page('Accueil en anglais (/en)', '/en', 'en');
  await page('Recherche (/fr/search)', '/fr/search');
  await page('Connexion (/fr/login)', '/fr/login');

  await check('Liste des pays (API publique)', async () => {
    const response = await get('/api/geography/countries?locale=fr');
    if (response.status !== 200) return `réponse ${response.status} au lieu de 200`;
    if (!/json/i.test(response.headers.get('content-type') ?? '')) return 'la réponse n’est pas du JSON';
  });

  await check('Plan du site et robots.txt', async () => {
    const robots = await get('/robots.txt');
    if (robots.status !== 200) return `robots.txt : réponse ${robots.status}`;
    const line = /^Sitemap:\s*(\S+)/im.exec(await textOf(robots));
    if (!line) return 'robots.txt sans ligne « Sitemap »';
    // Seul le chemin compte : l'adresse écrite dans robots.txt peut être celle du domaine final, pas du déploiement testé.
    const sitemap = await get(new URL(line[1]).pathname);
    if (sitemap.status !== 200) return `plan du site : réponse ${sitemap.status}`;
  });

  await check('Espace privé fermé sans session (/fr/dashboard)', async () => {
    const response = await get('/fr/dashboard');
    if (!REDIRECT_STATUSES.includes(response.status)) return `réponse ${response.status} : l’espace privé doit rediriger vers la connexion`;
    if (!/\/login/.test(response.headers.get('location') ?? '')) return 'la redirection ne mène pas à la page de connexion';
  });

  await check('Tâche planifiée fermée sans secret', async () => {
    const response = await get('/api/cron/expire-subscriptions');
    if (response.status === 404) return 'réponse 404 : la tâche planifiée n’est pas déployée';
    if (response.status !== 401) return `réponse ${response.status} au lieu de 401`;
  });

  await check('Page interne /fr/design-system non exposée', async () => {
    const response = await get('/fr/design-system');
    if (response.status === 200) return 'la page de conception est accessible au public';
  });

  await check('Page inconnue : 404 sans trace d’erreur', async () => {
    const response = await get('/fr/page-inexistante-smoke');
    if (response.status !== 404) return `réponse ${response.status} au lieu de 404`;
    if (/node_modules|\/var\/task|\bat \S+ \(/.test(await textOf(response))) return 'la page laisse voir une trace d’erreur';
  });

  await check('En-têtes de sécurité et témoins', async () => {
    const { response } = await home();
    if (response.status !== 200) return `accueil : réponse ${response.status}`;
    const problems = headerProblems(response.headers, { requireHsts: needHsts, secureCookies: isHttps });
    if (problems.length > 0) return problems.join(' ; ');
  });

  if (needHttpRedirect) {
    await check('HTTPS forcé : HTTP redirige vers HTTPS', async () => {
      const insecure = new URL('/fr', base);
      insecure.protocol = 'http:';
      const response = await fetchImpl(insecure.href, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'user-agent': 'voiresto-smoke-test' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!REDIRECT_STATUSES.includes(response.status)) return `réponse ${response.status} en HTTP : pas de redirection`;
      if (!/^https:\/\//i.test(response.headers.get('location') ?? '')) return 'la redirection ne mène pas à une adresse HTTPS';
    });
  }

  await check('Aucun secret dans le code envoyé au navigateur', async () => {
    const files = await bundle();
    const { text } = await home();
    const found = [];
    for (const { url, text: content } of [{ url: new URL('/fr', base).href, text }, ...files]) {
      const reasons = findClientSecrets(content);
      if (reasons.length > 0) found.push(`${new URL(url).pathname} : ${reasons.join(', ')}`);
    }
    if (found.length > 0) return found.join(' ; ');
    return { info: `${files.length + 1} fichiers analysés` };
  });

  await check('Aucune carte de débogage (.map) publique', async () => {
    const files = await bundle();
    for (const { url } of files.slice(0, SOURCE_MAP_SAMPLE)) {
      const map = await get(`${url.split('?')[0]}.map`);
      if (map.status === 200) return `${new URL(url).pathname}.map est servi au public`;
    }
  });

  if (forbiddenHosts.length > 0) {
    await check('Séparation des environnements : aucune adresse de production dans le code', async () => {
      const files = await bundle();
      const { text } = await home();
      for (const host of forbiddenHosts) {
        if ([text, ...files.map((file) => file.text)].some((content) => content.includes(host))) {
          return 'le code du site contient l’adresse d’un projet de production';
        }
      }
    });
  }

  return { ok: results.every((result) => result.ok), results };
}

const USAGE = `Usage : node scripts/smoke-test.mjs <adresse http(s)> [--production-host <hôte>]... [--no-http-check]
Variable facultative : VERCEL_AUTOMATION_BYPASS_SECRET (aperçu Vercel protégé).`;

/** Point d'entrée : retourne le code de sortie (0 : tout passe, 1 : échec, 2 : arguments invalides). */
export async function main(argv = process.argv.slice(2), { log = console.log, env = process.env, fetchImpl = fetch } = {}) {
  let target;
  const forbiddenHosts = [];
  let checkHttpRedirect;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--production-host') forbiddenHosts.push(argv[++index] ?? '');
    else if (arg === '--no-http-check') checkHttpRedirect = false;
    else if (arg.startsWith('--')) {
      log(`Option inconnue : ${arg}\n${USAGE}`);
      return 2;
    } else if (target === undefined) target = arg;
    else {
      log(`Une seule adresse est attendue.\n${USAGE}`);
      return 2;
    }
  }
  let baseUrl;
  try {
    baseUrl = new URL(target ?? '');
    if (!['http:', 'https:'].includes(baseUrl.protocol)) throw new Error('protocole');
  } catch {
    log(`Adresse invalide ou absente.\n${USAGE}`);
    return 2;
  }
  if (forbiddenHosts.some((host) => !host || host.startsWith('--'))) {
    log(`--production-host attend un nom d'hôte.\n${USAGE}`);
    return 2;
  }

  log(`Test de fumée de ${baseUrl.origin}`);
  const report = await runSmokeTest({
    baseUrl: baseUrl.href,
    fetchImpl,
    forbiddenHosts,
    checkHttpRedirect,
    bypassToken: env.VERCEL_AUTOMATION_BYPASS_SECRET || undefined,
  });
  for (const { name, ok, detail } of report.results) log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  const failures = report.results.filter((result) => !result.ok).length;
  log(failures === 0 ? `Tout est bon (${report.results.length} vérifications).` : `${failures} vérification(s) en échec sur ${report.results.length}.`);
  return failures === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = await main();
}
