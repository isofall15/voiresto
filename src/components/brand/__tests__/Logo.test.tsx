// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import { Logo, type LogoSize, type LogoVariant } from '../Logo';

afterEach(cleanup);

const variants: LogoVariant[] = ['full', 'horizontal', 'icon', 'white'];

describe('Logo', () => {
  it('a pour texte alternatif « Voiresto » dans toutes ses variantes', () => {
    for (const variant of variants) {
      const { unmount } = render(<Logo variant={variant} />);
      expect(screen.getByRole('img', { name: 'Voiresto' }), variant).not.toBeNull();
      unmount();
    }
  });

  it('utilise la variante horizontale, à 40 px de haut, par défaut', () => {
    render(<Logo />);

    const image = screen.getByRole('img');
    expect(image.getAttribute('src')).toContain('logo-horizontal');
    expect(image.className).toContain('h-10');
  });

  it('charge un fichier différent pour chaque variante', () => {
    const sources = variants.map((variant) => {
      const { unmount } = render(<Logo variant={variant} />);
      const src = screen.getByRole('img').getAttribute('src');
      unmount();
      return src;
    });

    expect(new Set(sources).size).toBe(variants.length);
  });

  it('réserve les dimensions réelles du fichier pour éviter tout décalage de mise en page', () => {
    for (const variant of variants) {
      const { unmount } = render(<Logo variant={variant} />);
      const image = screen.getByRole('img');
      expect(Number(image.getAttribute('width')), `${variant} : largeur`).toBeGreaterThan(0);
      expect(Number(image.getAttribute('height')), `${variant} : hauteur`).toBeGreaterThan(0);
      unmount();
    }
  });

  it('suit toujours la hauteur sans déformer le logo (largeur automatique)', () => {
    for (const size of ['sm', 'md', 'lg', 'xl'] as LogoSize[]) {
      const { unmount } = render(<Logo size={size} />);
      expect(screen.getByRole('img').className, size).toContain('w-auto');
      unmount();
    }
  });

  it('ne descend jamais sous 32 px de haut', () => {
    const { unmount } = render(<Logo size="sm" />);
    expect(screen.getByRole('img').className).toContain('h-8');
    unmount();
  });

  it('n’est jamais inversé en droite à gauche ni recoloré', () => {
    for (const variant of variants) {
      const { unmount } = render(<Logo variant={variant} />);
      const classes = screen.getByRole('img').className;
      expect(classes, variant).not.toMatch(
        /rtl:|scale-x|rotate|hue-rotate|invert|grayscale|sepia|filter|opacity/,
      );
      unmount();
    }
  });

  it('est servi tel quel (fichiers déjà optimisés), sans traitement supplémentaire', () => {
    render(<Logo variant="full" />);

    expect(screen.getByRole('img').getAttribute('src')).not.toContain('/_next/image');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <div>
        {variants.map((variant) => (
          <Logo key={variant} variant={variant} />
        ))}
      </div>,
    );

    await expectNoA11yViolations(container);
  });
});
