// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Label } from '../Label';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Label', () => {
  it('est associée à son champ : un clic ou un lecteur d’écran atteint le champ', () => {
    render(
      <div>
        <Label htmlFor="nom">Nom du restaurant</Label>
        <input id="nom" />
      </div>,
    );

    expect(screen.getByLabelText('Nom du restaurant').id).toBe('nom');
  });

  it('s’écrit en 14 px gras, couleur principale, sans capitales forcées', () => {
    render(<Label htmlFor="nom">Nom</Label>);

    const label = screen.getByText('Nom');
    expect(label.className).toContain('text-sm');
    expect(label.className).toContain('font-bold');
    expect(label.className).toContain('text-ink');
    expect(label.className).not.toContain('uppercase');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <div>
        <Label htmlFor="nom">Nom</Label>
        <input id="nom" />
      </div>,
    );

    await expectNoA11yViolations(container);
  });
});
