// Fonctions pures de normalisation des données géographiques (docs/geography-strategy.md, section 6).

/** Nom officiel normalisé : forme Unicode NFC, espaces superflus supprimés. Le nom reste tel que publié (accents compris). */
export function normalizeName(name) {
  return String(name).normalize('NFC').replace(/\s+/g, ' ').trim();
}

/**
 * Clé de recherche : minuscules, sans accents ni ponctuation, apostrophes et tirets unifiés en espaces.
 * (Utilisée par les contrôles de doublons ; la recherche par nom viendra avec la recherche.)
 */
export function searchKey(name) {
  return normalizeName(name)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[\s'’`´\-‐‑–—_.,;:()]+/g, ' ')
    .trim();
}

/** Numéro de série Excel (jours depuis le 30/12/1899) → date ISO « AAAA-MM-JJ ». */
export function excelSerialToIsoDate(serial) {
  const days = Number(serial);
  if (!Number.isFinite(days) || days <= 0) throw new Error(`Date Excel invalide : « ${serial} »`);
  return new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Littéral SQL texte (apostrophes doublées). Les données viennent de fichiers versionnés, jamais du réseau au moment de l'exécution. */
export function sqlText(value) {
  if (/[\u0000-\u001f\u007f]/.test(value))
    throw new Error('Caractère de contrôle interdit dans une valeur SQL.');
  return `'${value.replace(/'/g, "''")}'`;
}

/** Nombre décimal sûr pour le SQL (refuse tout ce qui n'est pas un nombre fini). */
export function sqlNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`Nombre invalide : ${value}`);
  return String(value);
}
