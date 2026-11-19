// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Alert, type AlertTone } from '../Alert';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

const tones: AlertTone[] = ['success', 'warning', 'error', 'info'];

describe('Alert', () => {
  it('affiche le titre et le message', () => {
    render(
      <Alert tone="info" title="Information">
        Votre restaurant est enregistré.
      </Alert>,
    );

    expect(screen.getByText('Information').className).toContain('font-bold');
    expect(screen.getByText('Votre restaurant est enregistré.')).not.toBeNull();
  });

  it('annonce les erreurs et les avertissements en priorité, les autres en douceur', () => {
    const expectedRoles = {
      success: 'status',
      info: 'status',
      warning: 'alert',
      error: 'alert',
    } as const;

    for (const tone of tones) {
      const { unmount } = render(<Alert tone={tone}>Message</Alert>);
      expect(screen.getByRole(expectedRoles[tone]), tone).not.toBeNull();
      unmount();
    }
  });

  it('accompagne toujours la couleur d’une icône distincte', () => {
    const shapes = tones.map((tone) => {
      const { container, unmount } = render(<Alert tone={tone}>Message</Alert>);
      const markup = container.querySelector('svg')?.innerHTML ?? '';
      unmount();
      return markup;
    });

    expect(shapes.every((markup) => markup.length > 0)).toBe(true);
    expect(new Set(shapes).size).toBe(tones.length);
  });

  it('applique le texte, le fond clair et la bordure de la teinte sémantique', () => {
    for (const tone of tones) {
      const { unmount } = render(<Alert tone={tone}>Message</Alert>);
      const classes = screen.getByRole(
        tone === 'success' || tone === 'info' ? 'status' : 'alert',
      ).className;
      expect(classes).toContain(`bg-${tone}-bg`);
      expect(classes).toContain(`text-${tone}-text`);
      expect(classes).toContain(`border-${tone}-border`);
      unmount();
    }
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <div>
        {tones.map((tone) => (
          <Alert key={tone} tone={tone} title={tone}>
            Message
          </Alert>
        ))}
      </div>,
    );

    await expectNoA11yViolations(container);
  });
});
