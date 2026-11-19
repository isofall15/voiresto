// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Icon } from '../Icon';
import { iconData, type IconName } from '../icon-data';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

const names = Object.keys(iconData) as IconName[];

describe('Icon', () => {
  it('propose les pictogrammes demandés par la charte', () => {
    for (const required of [
      'whatsapp',
      'phone',
      'location',
      'menu',
      'restaurant',
      'cutlery',
      'clock',
      'basket',
      'user',
      'logout',
      'settings',
      'alert',
      'success',
      'error',
      'help',
      'arrowBack',
      'arrowForward',
      'close',
    ]) {
      expect(names, required).toContain(required);
    }
  });

  it('dessine chaque pictogramme avec au moins une forme', () => {
    for (const name of names) {
      const { container, unmount } = render(<Icon name={name} />);
      expect(container.querySelectorAll('svg > *').length, name).toBeGreaterThan(0);
      unmount();
    }
  });

  it('est décoratif et masqué aux lecteurs d’écran sans texte alternatif', () => {
    const { container } = render(<Icon name="phone" />);

    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('svg')?.getAttribute('role')).toBeNull();
  });

  it('devient une image nommée quand un texte alternatif est fourni', () => {
    render(<Icon name="phone" label="Téléphone" />);

    expect(screen.getByRole('img', { name: 'Téléphone' })).not.toBeNull();
  });

  it('prend la couleur du texte (currentColor), jamais une couleur fixe', () => {
    const { container } = render(
      <div>
        <Icon name="phone" />
        <Icon name="whatsapp" />
      </div>,
    );

    const [stroke, fill] = Array.from(container.querySelectorAll('svg'));
    expect(stroke?.getAttribute('stroke')).toBe('currentColor');
    expect(stroke?.getAttribute('fill')).toBe('none');
    expect(fill?.getAttribute('fill')).toBe('currentColor');
  });

  it('inverse les pictogrammes directionnels en droite à gauche, et eux seuls', () => {
    for (const name of names) {
      const { container, unmount } = render(<Icon name={name} />);
      const classes = container.querySelector('svg')?.getAttribute('class') ?? '';
      expect(classes.includes('rtl:-scale-x-100'), name).toBe(iconData[name].directional);
      unmount();
    }
    expect(iconData.arrowBack.directional).toBe(true);
    expect(iconData.arrowForward.directional).toBe(true);
    expect(iconData.logout.directional).toBe(true);
  });

  it('propose quatre tailles, dont la plus petite fait 16 px', () => {
    const { container } = render(<Icon name="phone" size="sm" />);

    expect(container.querySelector('svg')?.getAttribute('class')).toContain('size-4');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <div>
        <Icon name="phone" />
        <Icon name="error" label="Erreur" />
      </div>,
    );

    await expectNoA11yViolations(container);
  });
});
