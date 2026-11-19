// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Badge, type BadgeTone } from '../Badge';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

const statusTones: BadgeTone[] = ['success', 'warning', 'error', 'info'];

describe('Badge', () => {
  it('associe à chaque statut une icône, un texte et des couleurs claires de la teinte', () => {
    for (const tone of statusTones) {
      const { container, unmount } = render(<Badge tone={tone}>Libellé</Badge>);
      const badge = screen.getByText('Libellé');

      expect(container.querySelector('svg'), `${tone} : icône`).not.toBeNull();
      expect(badge.className).toContain(`bg-${tone}-bg`);
      expect(badge.className).toContain(`text-${tone}-text`);
      expect(badge.className).toContain(`border-${tone}-border`);
      unmount();
    }
  });

  it('distingue les statuts par des icônes différentes (coche, triangle, croix, « i »)', () => {
    const shapes = statusTones.map((tone) => {
      const { container, unmount } = render(<Badge tone={tone}>x</Badge>);
      const markup = container.querySelector('svg')?.innerHTML ?? '';
      unmount();
      return markup;
    });

    expect(new Set(shapes).size).toBe(statusTones.length);
  });

  it('rend le badge « Sponsorisé » : fond or 100, bordure or 400, texte or 900', () => {
    render(<Badge tone="sponsored">Sponsorisé</Badge>);

    const classes = screen.getByText('Sponsorisé').className;
    expect(classes).toContain('bg-gold-100');
    expect(classes).toContain('border-gold-400');
    expect(classes).toContain('text-gold-900');
  });

  it('est une pastille arrondie dont le texte fait 14 px au moins', () => {
    render(<Badge tone="info">Info</Badge>);

    const classes = screen.getByText('Info').className;
    expect(classes).toContain('rounded-full');
    expect(classes).toContain('text-sm');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <div>
        {statusTones.map((tone) => (
          <Badge key={tone} tone={tone}>
            {tone}
          </Badge>
        ))}
        <Badge tone="sponsored">Sponsorisé</Badge>
      </div>,
    );

    await expectNoA11yViolations(container);
  });
});
