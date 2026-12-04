/**
 * Forme des fichiers de traduction, sans aucune dépendance : partagée entre le contrôle en ligne de commande
 * (scripts/check-translations.mjs) et l'écran « Langues » de l'administration.
 */

/** Aplatit un objet de messages en { "espace.cle": "texte" } et signale les valeurs invalides. */
export function flatten(value, prefix = '', problems = []) {
  const flat = new Map();
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    problems.push(`${prefix || '(racine)'} : un objet est attendu`);
    return { flat, problems };
  }
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (key.includes('.')) problems.push(`${path} : une clé ne doit pas contenir de point`);
    if (typeof child === 'string') flat.set(path, child);
    else if (typeof child === 'object' && child !== null && !Array.isArray(child)) {
      for (const [k, v] of flatten(child, path, problems).flat) flat.set(k, v);
    } else problems.push(`${path} : valeur non textuelle`);
  }
  return { flat, problems };
}
