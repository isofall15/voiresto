// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfflineState } from '../OfflineState';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

const props = { title: 'Vous êtes hors connexion', hint: 'Vérifiez votre connexion à Internet, puis réessayez.', retryLabel: 'Réessayer' };

describe('OfflineState (état « hors connexion »)', () => {
  it('pictogramme universel, titre, phrase d’aide et bouton de reprise, annoncés aux lecteurs d’écran', () => {
    const { container } = render(<OfflineState {...props} onRetry={() => undefined} />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: props.title })).toBeTruthy();
    expect(screen.getByText(props.hint)).toBeTruthy();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('le bouton relance l’opération', async () => {
    const onRetry = vi.fn();
    render(<OfflineState {...props} onRetry={onRetry} />);

    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('n’écrit aucun texte en dur : tout vient des propriétés', () => {
    render(<OfflineState title="T" hint="H" retryLabel="R" onRetry={() => undefined} />);

    expect(screen.getByRole('button').textContent).toBe('R');
    expect(screen.getByRole('status').textContent).toBe('THR');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<OfflineState {...props} onRetry={() => undefined} />);

    await expectNoA11yViolations(container);
  });
});
