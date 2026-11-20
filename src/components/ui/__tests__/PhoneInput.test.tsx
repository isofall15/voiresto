// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhoneInput, type DialOption } from '../PhoneInput';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

const OPTIONS: DialOption[] = [
  { value: 'SN', label: 'Sénégal (+221)' },
  { value: 'CI', label: 'Côte d’Ivoire (+225)' },
];

function setup(props: Partial<Parameters<typeof PhoneInput>[0]> = {}) {
  const onDialChange = vi.fn();
  const view = render(
    <PhoneInput
      label="Téléphone"
      dialOptions={OPTIONS}
      dialValue=""
      onDialChange={onDialChange}
      dialLabel="Indicatif du pays"
      dialPlaceholder="Pays"
      {...props}
    />,
  );
  return { ...view, onDialChange };
}

describe('PhoneInput', () => {
  it('le libellé désigne le champ du numéro (type tel, clavier téléphonique)', () => {
    setup();

    const input = screen.getByLabelText('Téléphone') as HTMLInputElement;
    expect(input.type).toBe('tel');
    expect(input.inputMode).toBe('tel');
  });

  it('la liste a son propre nom, une première option sans valeur, puis les pays', () => {
    setup();

    const select = screen.getByLabelText('Indicatif du pays') as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
      ['', 'Pays'],
      ['SN', 'Sénégal (+221)'],
      ['CI', 'Côte d’Ivoire (+225)'],
    ]);
  });

  it('choisir un pays prévient le parent avec le code du pays', async () => {
    const user = userEvent.setup();
    const { onDialChange } = setup();

    await user.selectOptions(screen.getByLabelText('Indicatif du pays'), 'CI');

    expect(onDialChange).toHaveBeenCalledWith('CI');
  });

  it('affiche le pays choisi par le parent', () => {
    setup({ dialValue: 'SN' });

    expect((screen.getByLabelText('Indicatif du pays') as HTMLSelectElement).value).toBe('SN');
  });

  it('liste vide : aucun menu, seul le champ du numéro reste', () => {
    setup({ dialOptions: [] });

    expect(screen.queryByLabelText('Indicatif du pays')).toBeNull();
    expect(screen.getByLabelText('Téléphone')).not.toBeNull();
  });

  it('relie l’aide et l’erreur au numéro et à la liste, et signale l’erreur par une icône', () => {
    const { container } = setup({ hint: 'Choisissez le pays', error: 'Numéro invalide' });

    const input = screen.getByLabelText('Téléphone');
    const select = screen.getByLabelText('Indicatif du pays');
    for (const control of [input, select]) {
      expect(control.getAttribute('aria-invalid')).toBe('true');
      expect(control.getAttribute('aria-describedby')).toContain(
        screen.getByText('Numéro invalide').closest('p')?.id,
      );
    }
    expect(screen.getByText('Choisissez le pays').id).toBe(
      input.getAttribute('aria-describedby')?.split(' ')[0],
    );
    expect(container.querySelector('[role="alert"] svg')).not.toBeNull();
  });

  it('pictogramme devant le libellé, 48 px de haut pour les deux contrôles', () => {
    const { container } = setup({ icon: 'phone' });

    expect(container.querySelector('label svg')).not.toBeNull();
    expect(screen.getByLabelText('Téléphone').className).toContain('min-h-12');
    expect(screen.getByLabelText('Indicatif du pays').className).toContain('min-h-12');
  });

  it('fonctionne avec un parent qui garde l’état (pays et numéro)', async () => {
    function Parent() {
      const [country, setCountry] = useState('');
      const [number, setNumber] = useState('');
      return (
        <PhoneInput
          label="Téléphone"
          dialOptions={OPTIONS}
          dialValue={country}
          onDialChange={setCountry}
          dialLabel="Indicatif du pays"
          dialPlaceholder="Pays"
          value={number}
          onChange={(event) => setNumber(event.target.value)}
        />
      );
    }
    const user = userEvent.setup();
    render(<Parent />);

    await user.selectOptions(screen.getByLabelText('Indicatif du pays'), 'SN');
    await user.type(screen.getByLabelText('Téléphone'), '771234567');

    expect((screen.getByLabelText('Indicatif du pays') as HTMLSelectElement).value).toBe('SN');
    expect((screen.getByLabelText('Téléphone') as HTMLInputElement).value).toBe('771234567');
  });

  it('n’a aucune violation d’accessibilité (avec liste, sans liste, en erreur)', async () => {
    const withList = setup({ hint: 'Aide' });
    await expectNoA11yViolations(withList.container);
    cleanup();

    const withoutList = setup({ dialOptions: [] });
    await expectNoA11yViolations(withoutList.container);
    cleanup();

    const failing = setup({ error: 'Numéro invalide' });
    await expectNoA11yViolations(failing.container);
  });
});
