// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppImage } from '../AppImage';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('AppImage', () => {
  it('affiche l’image avec son texte alternatif', () => {
    render(<AppImage src="/photos/plat.jpg" alt="Thiéboudienne" ratio="dish" />);

    expect(screen.getByRole('img', { name: 'Thiéboudienne' })).not.toBeNull();
  });

  it('exige un texte alternatif', () => {
    // React journalise l'erreur de rendu : on la fait taire pour garder une sortie propre.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => render(<AppImage src="/a.jpg" alt="" ratio="card" />)).toThrow(/texte alternatif/);
    expect(() => render(<AppImage src="/a.jpg" alt="   " ratio="card" />)).toThrow(
      /texte alternatif/,
    );
    vi.restoreAllMocks();
  });

  it('accepte une image décorative déclarée explicitement, avec un texte alternatif vide', () => {
    const { container } = render(<AppImage src="/a.jpg" decorative ratio="banner" />);

    expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
  });

  it('impose les ratios de la charte : 4:3 (cartes), 1:1 (plats), 16:9 (bannières)', () => {
    const expected = { card: 'aspect-4/3', dish: 'aspect-square', banner: 'aspect-video' } as const;

    for (const [ratio, className] of Object.entries(expected)) {
      const { container, unmount } = render(
        <AppImage src="/a.jpg" alt="Photo" ratio={ratio as keyof typeof expected} />,
      );
      expect(container.firstElementChild?.className, ratio).toContain(className);
      unmount();
    }
  });

  it('réserve sa place, rogne l’image, la couvre entièrement et lui donne un fond neutre', () => {
    const { container } = render(<AppImage src="/a.jpg" alt="Photo" ratio="card" />);

    const frame = container.firstElementChild;
    expect(frame?.className).toContain('relative');
    expect(frame?.className).toContain('overflow-hidden');
    expect(frame?.className).toContain('bg-surface');
    expect(container.querySelector('img')?.className).toContain('object-cover');
  });

  it('a le rayon des images autonomes, ou aucun en tête de carte (la carte rogne)', () => {
    const { container, rerender } = render(<AppImage src="/a.jpg" alt="Photo" ratio="card" />);
    expect(container.firstElementChild?.className).toContain('rounded-lg');

    rerender(<AppImage src="/a.jpg" alt="Photo" ratio="card" rounded="none" />);
    expect(container.firstElementChild?.className).not.toContain('rounded');
  });

  it('charge l’image en différé par défaut, et tout de suite pour l’image principale', () => {
    const { container, rerender } = render(<AppImage src="/a.jpg" alt="Photo" ratio="card" />);
    expect(container.querySelector('img')?.getAttribute('loading')).toBe('lazy');

    rerender(<AppImage src="/a.jpg" alt="Photo" ratio="card" priority />);
    expect(container.querySelector('img')?.getAttribute('loading')).not.toBe('lazy');
  });

  it('demande l’image principale en priorité haute, et elle seule', () => {
    const { container, rerender } = render(<AppImage src="/a.jpg" alt="Photo" ratio="card" />);
    expect(container.querySelector('img')?.getAttribute('fetchpriority')).toBeNull();

    rerender(<AppImage src="/a.jpg" alt="Photo" ratio="card" priority />);
    expect(container.querySelector('img')?.getAttribute('fetchpriority')).toBe('high');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<AppImage src="/a.jpg" alt="Photo du plat" ratio="dish" />);

    await expectNoA11yViolations(container);
  });
});
