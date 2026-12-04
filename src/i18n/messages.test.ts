import { describe, expect, it, vi } from 'vitest';
import { locales } from './config';
import { loadMessages, mergeWithFallback } from './messages';

describe('mergeWithFallback', () => {
  const base = { a: 'A', b: { c: 'C', d: 'D' }, e: 'E' };

  it('garde les valeurs de la langue demandée et complète le reste avec le français', () => {
    expect(mergeWithFallback(base, { a: 'X', b: { c: 'Y' } })).toEqual({
      a: 'X',
      b: { c: 'Y', d: 'D' },
      e: 'E',
    });
  });

  it('se replie sur le français pour une valeur vide ou d’un autre type', () => {
    expect(mergeWithFallback(base, { a: '', b: { c: '   ', d: 42 } })).toEqual(base);
  });

  it('ignore les clés orphelines et ne modifie pas ses arguments', () => {
    const override = { z: 'orpheline' };
    const result = mergeWithFallback(base, override);

    expect(result).toEqual(base);
    expect(result).not.toHaveProperty('z');
    expect(base).toEqual({ a: 'A', b: { c: 'C', d: 'D' }, e: 'E' });
  });

  it('retourne le français si la langue demandée est absente ou invalide', () => {
    expect(mergeWithFallback(base, undefined)).toEqual(base);
    expect(mergeWithFallback(base, null)).toEqual(base);
    expect(mergeWithFallback(base, 'texte')).toEqual(base);
  });
});

describe('loadMessages', () => {
  it('charge les messages de chaque langue avec toutes les clés du français', async () => {
    const fr = await loadMessages('fr');

    for (const locale of locales) {
      const messages = await loadMessages(locale);
      expect(Object.keys(messages), locale).toEqual(Object.keys(fr));
      expect(messages.dashboard.title, locale).toBeTruthy();
    }
  });

  it('utilise la langue demandée quand le texte existe', async () => {
    expect((await loadMessages('en')).home.description).toBe(
      'Find the restaurants closest to you.',
    );
    expect((await loadMessages('ar')).nav.home).toBe('الرئيسية');
  });

  it('se replie sur le français pour un texte qui n’est pas encore traduit', async () => {
    const fr = await loadMessages('fr');

    // Les fichiers réels sont complets : le filet de sécurité est essayé sur un fichier incomplet.
    vi.resetModules();
    vi.doMock('../messages/pt.json', () => ({ default: { nav: { home: 'Início' } } }));
    try {
      const messages = await (await import('./messages')).loadMessages('pt');
      expect(messages.nav.home).toBe('Início');
      expect(messages.menu.title).toBe(fr.menu.title);
    } finally {
      vi.doUnmock('../messages/pt.json');
      vi.resetModules();
    }
  });

  it('sert chaque titre d’espace dans la langue demandée, sans repli sur le français', async () => {
    expect((await loadMessages('es')).dashboard.title).toBe('Espacio del restaurador');
    expect((await loadMessages('pt')).menu.title).toBe('Menus');
    expect((await loadMessages('ar')).auth.title).toBe('المصادقة');
  });
});
