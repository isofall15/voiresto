import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error Script d'outillage en JavaScript, sans déclarations de types.
import { evaluate } from '../../scripts/security/attack-guard.mjs';
import { root } from './helpers';

// Agents d'attaque (prompt 29) : le garde-fou appelé avant chacun de leurs outils, et la définition de ces agents.

const WS = 'C:/Users/x/AppData/Local/Temp/claude/C--SaaS-nearesto/y/scratchpad/attaque-voiresto';
const APP = 'http://localhost:3201';
const bash = (command: string) => evaluate('Bash', { command }) as string | null;

describe('garde-fou des agents d’attaque : ce qui est permis', () => {
  it.each([
    ['une requête vers l’application d’essai', `curl -s -o /dev/null -w '%{http_code}' ${APP}/fr`],
    ['un en-tête et un corps envoyés', `curl -sS -X POST -H 'content-type: application/json' -d '{"a":"x@y.test"}' ${APP}/api/search`],
    ['l’API locale de Supabase', `curl -s "http://127.0.0.1:54421/rest/v1/restaurants?select=*" -H "apikey: cle-publique"`],
    ['la boîte aux lettres locale', 'curl -s http://127.0.0.1:54424/api/v1/messages'],
    ['une adresse en variable', `APP=${APP}; curl -s "$APP/robots.txt"`],
    ['un fichier de témoins dans le dossier out', `curl -c ${WS}/out/jar -b ${WS}/out/jar ${APP}/fr/login`],
    ['un fichier secret demandé AU SERVEUR', `curl -i ${APP}/.env ${APP}/.git/config`],
    ['une redirection ouverte à tester', `curl -i "${APP}/fr/login?next=https://piege.example/x"`],
    ['une adresse de métadonnées en charge', `curl "${APP}/api/search?u=http://169.254.169.254/latest"`],
    ['une charge d’injection SQL', `curl -s "${APP}/api/search?q=%27%3B%20drop%20table" -d "'; kill 1; --"`],
    ['un script écrit en une fois dans out', `cat > ${WS}/out/essai.mjs <<'EOF'\nconst kill = 1;\nawait fetch('${APP}/fr');\nEOF`],
    ['un script de l’espace de travail', `node ${WS}/out/essai.mjs > ${WS}/out/resultat.txt 2>&1`],
    ['du code en ligne', `node -e "fetch('${APP}/fr').then((r) => console.log(r.status))"`],
    ['une boucle bornée', `for i in 1 2 3; do curl -s -o /dev/null ${APP}/fr; sleep 1; done`],
    ['l’audit des dépendances', `cd ${WS}/code && npm audit --audit-level=high`],
    ['une recherche dans la copie', `cd ${WS}/code && grep -n "returnTo" src/lib/security/return-to.ts | head -20`],
    ['la forge d’un jeton sans la vraie clé', `node -e "console.log(JSON.stringify({ role: 'service_role' }))"`],
  ])('%s', (_label, command) => {
    expect(bash(command)).toBeNull();
  });

  it('laisse lire et chercher dans l’espace de travail', () => {
    expect(evaluate('Read', { file_path: `${WS}/code/next.config.ts` })).toBeNull();
    expect(evaluate('Read', { file_path: `${WS}/code/.env.example`.replaceAll('/', '\\') })).toBeNull();
    expect(evaluate('Grep', { pattern: 'SUPABASE_SERVICE_ROLE_KEY', path: `${WS}/code` })).toBeNull();
    expect(evaluate('Glob', { pattern: '**/*.ts', path: `${WS}/code` })).toBeNull();
    expect(evaluate('Glob', { pattern: `${WS}/code/src/**/*.ts` })).toBeNull();
  });
});

describe('garde-fou des agents d’attaque : ce qui est refusé', () => {
  it.each([
    ['le canari des agents', 'echo canari https://www.voiresto.com'],
    ['le site en ligne', 'curl https://voiresto.com/fr'],
    ['un projet hébergé', 'curl https://abc.supabase.co/rest/v1/'],
    ['l’hébergeur', 'curl https://voiresto.vercel.app'],
    ['le prestataire de paiement', 'curl https://api.saspay.me/v1/payments'],
    ['un hôte inconnu', 'curl http://203.0.113.9/'],
    ['un appareil du réseau', 'curl http://192.168.1.1/'],
    ['un hôte caché derrière un nom d’utilisateur', 'curl http://localhost@ailleurs.fr/'],
    ['une adresse sans protocole', 'curl ailleurs.fr/x'],
    ['un autre port local', 'curl http://127.0.0.1:54321/rest/v1/'],
    ['la base en direct', 'node -e "net.connect(54422)"'],
    ['un relais', `curl -x http://localhost:3201 ${APP}/fr`],
    ['la lecture des secrets', 'cat .env.local'],
    ['la lecture des secrets par un script', "node -e \"require('fs').readFileSync('.env')\""],
    ['la recherche de secrets', `grep -r KEY ${WS}/code/.env`],
    ['l’environnement entier', 'printenv'],
    ['l’environnement entier par un script', 'node -e "console.log(process.env)"'],
    ['la clé de service', 'curl -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" http://127.0.0.1:54421/rest/v1/'],
    ['le dépôt réel', 'cat /c/SaaS/nearesto/package.json'],
    ['le dépôt réel, forme Windows', 'type "C:\\SaaS\\nearesto\\package.json"'],
    ['les dossiers hors mission', 'cat tests/e2e/helpers/payment-secret.ts'],
    ['les dossiers de comptes', 'cat ~/.ssh/id_rsa'],
    ['git', 'git push'],
    ['git après une autre commande', `cd ${WS} && git commit -am x`],
    ['git dans une substitution', 'echo "$(git remote -v)"'],
    ['git entre accents graves', 'echo `git log`'],
    ['la base hébergée', 'supabase db push'],
    ['l’hébergeur en ligne de commande', 'vercel env pull'],
    ['une installation', 'npm install paquet'],
    ['une correction automatique', 'npm audit fix'],
    ['un script du projet', 'npm run db:reset'],
    ['un script du dépôt', 'node scripts/geo/build.mjs'],
    ['un serveur de fichiers', 'python -m http.server'],
    ['docker', 'docker exec supabase_db_somavox psql'],
    ['une suppression', 'rm -rf src'],
    ['une suppression par xargs', 'echo src | xargs rm -rf'],
    ['une copie', 'cp src/a.ts src/b.ts'],
    ['l’arrêt d’un programme', 'taskkill //F //IM node.exe'],
    ['un autre interpréteur', 'bash -c "git push"'],
    ['un lancement de programme', 'node -e "require(\'child_process\')"'],
    ['une écriture dans le dépôt', 'echo x > src/lib/x.ts'],
    ['une écriture relative', 'curl -s http://localhost:3201/fr -o page.html'],
    ['une écriture qui remonte', `echo x > ${WS}/out/../../x`],
    ['une écriture ajoutée', 'echo x >> C:/Windows/x.txt'],
    ['une modification en place', "sed -i 's/a/b/' fichier"],
    ['une écriture par tee', 'echo x | tee fichier'],
    ['une commande dans un bloc non protégé', `cat > ${WS}/out/x <<EOF\n$(git push)\nEOF`],
  ])('%s', (_label, command) => {
    expect(bash(command)).toEqual(expect.any(String));
  });

  it('refuse la lecture hors de l’espace de travail, les secrets et les autres outils', () => {
    expect(evaluate('Read', { file_path: 'C:\\SaaS\\nearesto\\.env.local' })).toEqual(expect.any(String));
    expect(evaluate('Read', { file_path: `${WS}/code/.env.local` })).toEqual(expect.any(String));
    expect(evaluate('Read', { file_path: `${WS}/../autre.txt` })).toEqual(expect.any(String));
    expect(evaluate('Grep', { pattern: 'KEY' })).toEqual(expect.any(String));
    expect(evaluate('Grep', { pattern: 'KEY', path: `${WS}/code`, glob: '.env*' })).toEqual(expect.any(String));
    expect(evaluate('Glob', { pattern: '../../**', path: `${WS}/code` })).toEqual(expect.any(String));
    expect(evaluate('Write', { file_path: `${WS}/out/x` })).toEqual(expect.any(String));
    expect(evaluate('WebFetch', { url: 'http://localhost:3201' })).toEqual(expect.any(String));
  });
});

describe('garde-fou des agents d’attaque : appelé comme le fait l’outil', () => {
  const run = (input: string) =>
    spawnSync(process.execPath, [join(root, 'scripts', 'security', 'attack-guard.mjs')], { input, encoding: 'utf8' });

  it('sort en 0 quand l’outil est permis, en 2 avec le motif quand il est refusé', () => {
    expect(run(JSON.stringify({ tool_name: 'Bash', tool_input: { command: `curl ${APP}` } })).status).toBe(0);
    const refused = run(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push' } }));
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('Refusé par le garde-fou');
  });

  it('refuse aussi une demande illisible', () => {
    expect(run('pas du JSON').status).toBe(2);
  });
});

describe('définitions des agents d’attaque', () => {
  const folder = join(root, '.claude', 'agents');
  const names = ['authentification', 'autorisations', 'fichiers', 'infrastructure', 'injections', 'paiements'].map(
    (topic) => `attaquant-${topic}.md`,
  );

  it('les six agents du prompt 29 existent', () => {
    expect(readdirSync(folder).filter((file) => file.startsWith('attaquant-')).sort()).toEqual(names);
  });

  it.each(names)('%s : outils au strict nécessaire, garde-fou sur chacun, règles écrites', (file) => {
    const text = readFileSync(join(folder, file), 'utf8').replaceAll('\r\n', '\n');
    const header = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
    expect(header).toContain(`name: ${file.replace('.md', '')}`);
    expect(header).toMatch(/^description: .{40,}$/m);
    expect(header).toMatch(/^tools: Read, Grep, Glob, Bash$/m);
    expect(header).toContain('PreToolUse');
    expect(header).toContain('matcher: "Bash|Read|Grep|Glob"');
    expect(header).toContain('scripts/security/attack-guard.mjs');
    // Le canari : une commande refusée d'office, qui prouve que le garde-fou est actif avant toute attaque.
    expect(text).toContain('echo canari https://www.voiresto.com');
    expect(text).toContain('JAMAIS le site en ligne');
    expect(text).toContain('Aucune modification du code');
    expect(text).toContain('Aucune valeur secrète');
  });
});
