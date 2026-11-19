import { defineRouting } from 'next-intl/routing';
import { defaultLocale, localeCookieMaxAge, localeCookieName, locales } from './config';

/**
 * Routage des langues : /fr, /en, /es, /pt et /ar, avec le préfixe toujours présent.
 * La détection de la langue du navigateur ne sert qu'à la redirection depuis la racine
 * (voir src/proxy.ts), avec mémorisation du choix par un cookie de préférence.
 */
export const routing = defineRouting({
  locales: [...locales],
  defaultLocale,
  localePrefix: 'always',
  localeDetection: true,
  // Les liens d'alternative par langue (hreflang) seront ajoutés avec le nom de domaine définitif.
  alternateLinks: false,
  localeCookie: {
    name: localeCookieName,
    maxAge: localeCookieMaxAge,
    sameSite: 'lax',
    // En production, le cookie n'est envoyé que par HTTPS.
    secure: process.env.NODE_ENV === 'production',
  },
});
