import type { ComponentProps } from 'react';
import fr from '@/messages/fr.json';

type Messages = Record<string, unknown>;

/** Reproduit getTranslations de next-intl avec les vrais messages français, pour tester les composants serveur. */
export function fakeGetTranslations(namespace?: string) {
  return async () => {
    const scope = (namespace ?? '')
      .split('.')
      .filter(Boolean)
      .reduce<unknown>((node, part) => (node as Messages)[part], fr);
    return (key: string, values?: Record<string, string | number>) => {
      const text = String((scope as Messages)[key] ?? `${namespace}.${key}`);
      return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? ''));
    };
  };
}

/** Lien de remplacement : construit l'adresse /<langue><page>, comme le ferait le vrai composant. */
export function FakeLink({
  href,
  locale = 'fr',
  prefetch,
  children,
  ...rest
}: ComponentProps<'a'> & { href: string; locale?: string; prefetch?: boolean | null }) {
  // « prefetch » n'est pas un attribut HTML : comme le vrai composant, le double ne le transmet pas au lien.
  void prefetch;
  return (
    <a {...rest} href={`/${locale}${href === '/' ? '' : href}`}>
      {children}
    </a>
  );
}
