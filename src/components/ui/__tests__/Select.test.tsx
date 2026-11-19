// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { Select } from '../Select';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

const options = (
  <>
    <option value="sn">Sénégal</option>
    <option value="ci">Côte d’Ivoire</option>
  </>
);

describe('Select', () => {
  it('relie le libellé à la liste', () => {
    render(<Select label="Pays">{options}</Select>);

    expect(screen.getByLabelText('Pays').tagName).toBe('SELECT');
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('permet de choisir une option', async () => {
    render(<Select label="Pays">{options}</Select>);
    const select = screen.getByLabelText('Pays') as HTMLSelectElement;

    await userEvent.selectOptions(select, 'ci');

    expect(select.value).toBe('ci');
  });

  it('a une hauteur tactile de 48 px et un pictogramme de flèche', () => {
    const { container } = render(<Select label="Pays">{options}</Select>);

    expect(screen.getByLabelText('Pays').className).toContain('min-h-12');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('relie l’erreur à la liste', () => {
    render(
      <Select label="Pays" error="Choisissez un pays">
        {options}
      </Select>,
    );

    const select = screen.getByLabelText('Pays');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(select.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <Select label="Pays" hint="Pays du restaurant">
        {options}
      </Select>,
    );

    await expectNoA11yViolations(container);
  });
});
