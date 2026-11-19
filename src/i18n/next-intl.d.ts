import type fr from '../messages/fr.json';
import type { routing } from './routing';

// Typage de next-intl : les clés de traduction et les langues sont celles du projet.
// Une clé inexistante, par exemple t('home.titel'), est détectée par TypeScript.
declare module 'next-intl' {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof fr;
  }
}
