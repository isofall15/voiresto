import { isSupportedLocale, localeCookieMaxAge, localeCookieName } from './config';

/**
 * Mémorise le choix de langue du visiteur dans un cookie de préférence (utilisé à la redirection
 * depuis la racine). Réservé au navigateur. Une valeur hors liste blanche est ignorée.
 */
export function rememberLocale(locale: string): void {
  if (!isSupportedLocale(locale)) return;

  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${localeCookieName}=${locale}; Path=/; Max-Age=${localeCookieMaxAge}; SameSite=Lax${secure}`;
}
