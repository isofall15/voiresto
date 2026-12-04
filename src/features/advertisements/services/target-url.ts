/**
 * Adresse de destination d'une publicité : HTTPS vers un nom de domaine public, et rien d'autre. Refusés : tout autre
 * protocole (javascript:, data:, http:…), un identifiant ou un mot de passe dans l'adresse, une adresse IP, un nom local.
 * Module sans dépendance : la même règle sert au formulaire, au serveur et à l'affichage public.
 */
export const TARGET_URL_MAX = 2000;

const LOCAL_SUFFIX = /(^|\.)(localhost|local|internal|test|invalid)$/;

/** Rend l'adresse normalisée, ou nul si elle est refusée. */
export function parseTargetUrl(value: string): string | null {
  const text = value.trim();
  if (text.length > TARGET_URL_MAX || /[\s<>"\\]/.test(text) || !/^https:\/\//i.test(text)) return null;

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;

  const host = url.hostname.toLowerCase();
  // « new URL » écrit toute adresse IPv4 en quatre nombres, et une adresse IPv6 entre crochets.
  if (host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host)) return null;
  if (!host.includes('.') || host.endsWith('.') || LOCAL_SUFFIX.test(host)) return null;

  return url.href.length <= TARGET_URL_MAX ? url.href : null;
}
