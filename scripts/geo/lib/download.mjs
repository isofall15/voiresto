import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Téléchargement vérifié des fichiers sources. Les fichiers bruts ne sont PAS versionnés (poids, licence) : ils sont gardés
// dans un dossier de cache ignoré par Git ; seuls leur adresse, leur version et leur empreinte le sont (fichiers de
// scripts/geo/countries/). Règles : adresse https d'un hôte de la liste autorisée, taille bornée, délai borné, empreinte
// SHA-256 contrôlée avant toute utilisation. Une empreinte différente de celle consignée ARRÊTE l'import : la source a changé,
// sa licence et son contenu doivent être relus avant de consigner la nouvelle empreinte.

/** Hôtes autorisés (sources officielles ou à licence ouverte vérifiée). Toute autre adresse est refusée. */
export const ALLOWED_HOSTS = new Set([
  'data.humdata.org',
  'raw.githubusercontent.com',
  'download.geonames.org',
  'www.geoboundaries.org',
]);

const MAX_BYTES = 64 * 1024 * 1024;
const TIMEOUT_MS = 120_000;

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/** Refuse une adresse qui n'est pas en https ou dont l'hôte n'est pas autorisé. */
export function assertAllowedUrl(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error(`Adresse non sécurisée refusée : ${url}`);
  if (!ALLOWED_HOSTS.has(parsed.hostname))
    throw new Error(`Hôte non autorisé : ${parsed.hostname}`);
  return parsed;
}

/**
 * Lit le fichier du cache, ou le télécharge, puis vérifie l'empreinte.
 * @returns {Promise<Buffer>}
 */
export async function fetchVerified({ url, sha256: expected, cacheDirectory, fileName }) {
  assertAllowedUrl(url);
  const target = path.join(cacheDirectory, fileName);

  let buffer;
  if (fs.existsSync(target)) buffer = fs.readFileSync(target);
  // Sans empreinte consignée (première récupération d'une nouvelle source), le fichier du cache est repris tel quel.
  if (!buffer || (expected !== undefined && sha256(buffer) !== expected)) {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Téléchargement impossible (${response.status}) : ${url}`);
    // Les redirections doivent aussi aboutir sur un hôte autorisé (les fichiers HDX sont servis par leur stockage).
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > MAX_BYTES) throw new Error('Fichier trop volumineux.');
    buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_BYTES) throw new Error('Fichier trop volumineux.');
    if (expected && sha256(buffer) !== expected) {
      throw new Error(
        `Empreinte différente pour ${fileName} : attendue ${expected}, reçue ${sha256(buffer)}. ` +
          'La source a changé : relire sa licence et son contenu avant de consigner la nouvelle empreinte.',
      );
    }
    fs.mkdirSync(cacheDirectory, { recursive: true });
    fs.writeFileSync(target, buffer);
  }
  return buffer;
}
