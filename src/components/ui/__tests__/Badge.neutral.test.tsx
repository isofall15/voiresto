// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Badge } from '../Badge';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Badge, ton « neutre » (prompt 17 : « Fermé pour le moment »)', () => {
  it('fond neutre, texte principal, bordure neutre : aucune couleur de statut, jamais de couleur seule', () => {
    const { container } = render(
      <Badge tone="neutral" icon="clock">
        Fermé pour le moment
      </Badge>,
    );

    const badge = container.firstElementChild!;
    expect(badge.className).toContain('bg-surface');
    expect(badge.className).toContain('text-ink');
    expect(badge.className).toContain('border-line');
    // Le sens passe par le texte ET par le pictogramme choisi par l'appelant.
    expect(badge.querySelector('svg')).not.toBeNull();
    expect(badge.textContent).toBe('Fermé pour le moment');
  });

  it('sans pictogramme demandé, le ton neutre n’en impose pas', () => {
    const { container } = render(<Badge tone="neutral">Information</Badge>);

    expect(container.querySelector('svg')).toBeNull();
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <Badge tone="neutral" icon="clock">
        Fermé pour le moment
      </Badge>,
    );

    await expectNoA11yViolations(container);
  });
});
