import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDatasets } from './generate-db-test.mjs';
import { hostedCheckFile } from './lib/hosted-check.mjs';

// Écrit scripts/geo/hosted-check.sql : la requête de contrôle, en lecture seule, des données géographiques d'une base hébergée
// (voir lib/hosted-check.mjs et docs/runbooks/geography-rollout.md).
//
//   npm run geo:hostedcheck

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const HOSTED_CHECK_FILE = path.join(root, 'scripts', 'geo', 'hosted-check.sql');

function main() {
  fs.writeFileSync(HOSTED_CHECK_FILE, hostedCheckFile(readDatasets()));
  process.stdout.write(`${path.relative(root, HOSTED_CHECK_FILE)} écrit.\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
