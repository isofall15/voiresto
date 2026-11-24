import fr from '@/messages/fr.json';

type Node = Record<string, unknown>;

/**
 * Double de `getTranslations` de next-intl avec les VRAIS messages français, pour les composants serveur : clés imbriquées
 * (« categories.lunch »), valeurs `{nom}` remplacées. Une clé absente rend « espace.clé » (le test échoue alors sur le texte).
 */
export function fakeTranslations(namespace?: string) {
  return async () => {
    return (key: string, values?: Record<string, string | number>) => {
      const path = [...(namespace ?? '').split('.'), ...key.split('.')].filter(Boolean);
      const value = path.reduce<unknown>((node, part) => (node as Node | undefined)?.[part], fr);
      const text = typeof value === 'string' ? value : `${namespace}.${key}`;
      return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? ''));
    };
  };
}
