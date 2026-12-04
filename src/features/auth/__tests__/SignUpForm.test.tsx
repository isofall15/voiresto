// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { SignUpForm } from '../components/SignUpForm';
import type { DialCodeOption } from '../types/dial-code';

const { signUpAction, push } = vi.hoisted(() => ({ signUpAction: vi.fn(), push: vi.fn() }));

vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('@/components/layout/__tests__/layout-mocks');
  return { Link: FakeLink, useRouter: () => ({ push }) };
});
vi.mock('../actions/sign-up', () => ({ signUpAction }));

const t = fr.auth.signup;
const te = fr.auth.errors;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

const PASSWORD = 'Essai-2026-mdp';

beforeEach(() => {
  signUpAction.mockReset();
  push.mockReset();
});
afterEach(cleanup);

// Liste d'indicatifs vide par défaut : le champ de téléphone est alors libre (numéro tapé avec son « + »).
function renderForm(dialOptions: DialCodeOption[] = []) {
  return render(
    <NextIntlClientProvider locale="fr" messages={{ auth: fr.auth, errors: fr.errors }}>
      <SignUpForm dialOptions={dialOptions} />
    </NextIntlClientProvider>,
  );
}

const field = (label: string) => screen.getByLabelText(label, { exact: true });
const submitButton = () => screen.getByRole('button', { name: t.submit });

async function fillValid(user: ReturnType<typeof userEvent.setup>, phone = '') {
  await user.type(field(t.fullName.label), 'Awa Diop');
  await user.type(field(t.email.label), 'awa@exemple.test');
  if (phone) await user.type(field(t.phone.label), phone);
  await user.type(field(t.password.label), PASSWORD);
  await user.type(field(t.confirmPassword.label), PASSWORD);
}

describe('SignUpForm : présentation', () => {
  it('affiche les cinq champs, en une colonne, avec le téléphone facultatif', () => {
    renderForm();

    expect(field(t.fullName.label).getAttribute('autocomplete')).toBe('name');
    expect(field(t.email.label).getAttribute('type')).toBe('email');
    expect(field(t.email.label).getAttribute('inputmode')).toBe('email');
    expect(field(t.phone.label).getAttribute('type')).toBe('tel');
    expect(field(t.phone.label).hasAttribute('required')).toBe(false);
    expect(field(t.password.label).getAttribute('autocomplete')).toBe('new-password');
    expect(field(t.confirmPassword.label).getAttribute('autocomplete')).toBe('new-password');
    expect(screen.getByText(t.phone.hintFallback)).toBeTruthy();
    expect(screen.getByText(t.password.hint)).toBeTruthy();
  });

  it('le mot de passe peut être affiché ou masqué', async () => {
    const user = userEvent.setup();
    renderForm();

    const password = field(t.password.label);
    expect(password.getAttribute('type')).toBe('password');
    await user.click(screen.getAllByRole('button', { name: t.password.show })[0] as HTMLElement);
    expect(password.getAttribute('type')).toBe('text');
    await user.click(screen.getAllByRole('button', { name: t.password.hide })[0] as HTMLElement);
    expect(password.getAttribute('type')).toBe('password');
  });

  it('propose de se connecter si l’on a déjà un compte', () => {
    renderForm();

    expect(screen.getByRole('link', { name: t.signIn }).getAttribute('href')).toBe('/fr/login');
  });

  it('n’a aucune violation d’accessibilité', async () => {
    const { container } = renderForm();

    await expectNoA11yViolations(container);
  });

  it('le formulaire n’envoie jamais la saisie dans l’adresse (méthode POST, pas GET)', () => {
    const { container } = renderForm();

    expect(container.querySelector('form')?.getAttribute('method')).toBe('post');
  });
});

describe('SignUpForm : validation instantanée', () => {
  it('signale une adresse e-mail invalide dès la sortie du champ', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(field(t.email.label), 'pas-un-email');
    expect(screen.queryByText(new RegExp(txt(te.field.emailInvalid).slice(0, 20)))).toBeNull();
    await user.tab();

    expect(screen.getByText(txt(te.field.emailInvalid))).toBeTruthy();
    expect(field(t.email.label).getAttribute('aria-invalid')).toBe('true');
  });

  it('signale des mots de passe différents', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(field(t.password.label), PASSWORD);
    await user.type(field(t.confirmPassword.label), 'Autre-2026-mdp');
    await user.tab();

    expect(screen.getByText(te.field.passwordMismatch)).toBeTruthy();
  });

  it.each([
    ['abcdefg', te.field.passwordTooShort],
    ['abcdefgh', te.field.passwordNoDigit],
    ['12345678', te.field.passwordNoLetter],
    ['Password1', te.field.passwordCommon],
  ])('mot de passe « %s » : message précis', async (password, message) => {
    const user = userEvent.setup();
    renderForm();

    await user.type(field(t.password.label), password);
    await user.tab();

    expect(screen.getByText(message)).toBeTruthy();
  });

  it('signale un téléphone sans indicatif, mais accepte les séparateurs usuels', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(field(t.phone.label), '771234567');
    await user.tab();
    expect(screen.getByText(txt(te.field.phoneInvalid))).toBeTruthy();

    await user.clear(field(t.phone.label));
    await user.type(field(t.phone.label), '+221 77 123 45 67');
    await user.tab();
    expect(screen.queryByText(txt(te.field.phoneInvalid))).toBeNull();
  });

  it('l’indicateur de solidité suit la saisie (couleur, icône et texte)', async () => {
    const user = userEvent.setup();
    const { container } = renderForm();
    const password = field(t.password.label);

    expect(container.querySelector('[data-strength]')).toBeNull();

    await user.type(password, 'abc');
    expect(container.querySelector('[data-strength="weak"]')).not.toBeNull();
    expect(
      screen.getByText(txt(t.strength.summary.replace('{level}', t.strength.weak))),
    ).toBeTruthy();

    await user.clear(password);
    await user.type(password, 'abcdefg1');
    expect(container.querySelector('[data-strength="medium"]')).not.toBeNull();

    await user.clear(password);
    await user.type(password, 'Abcdefgh1-Tres-Long!');
    expect(container.querySelector('[data-strength="strong"]')).not.toBeNull();
    // Le sens n'est pas porté par la couleur seule : un pictogramme accompagne le texte.
    expect(container.querySelector('[data-strength] svg')).not.toBeNull();
  });
});

describe('SignUpForm : envoi', () => {
  it('formulaire incomplet : rien n’est envoyé, un message l’explique et le focus va au premier champ en erreur', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(submitButton());

    expect(signUpAction).not.toHaveBeenCalled();
    expect(screen.getByText(te.form.fixErrors)).toBeTruthy();
    expect(document.activeElement).toBe(field(t.fullName.label));
    expect(screen.getAllByText(te.field.required).length).toBeGreaterThanOrEqual(4);
  });

  it('formulaire valide : une seule action avec la saisie, puis la page de vérification', async () => {
    signUpAction.mockResolvedValue({ ok: true, data: { next: 'verify-email' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user, '+221 77 123 45 67');
    await user.click(submitButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith('/verify-email'));
    expect(signUpAction).toHaveBeenCalledOnce();
    expect(signUpAction).toHaveBeenCalledWith({
      fullName: 'Awa Diop',
      email: 'awa@exemple.test',
      phone: '+221 77 123 45 67',
      password: PASSWORD,
      confirmPassword: PASSWORD,
      // La langue des écrans (ici le français) accompagne l'inscription (prompt 23).
      locale: 'fr',
    });
  });

  it('double clic : un seul envoi (verrou posé avant la réponse du serveur)', async () => {
    let finish: (value: unknown) => void = () => undefined;
    signUpAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderForm();
    await fillValid(user);

    await user.dblClick(submitButton());
    expect(signUpAction).toHaveBeenCalledOnce();
    // Pendant l'envoi : bouton inactif et texte d'attente.
    expect(screen.getByRole('button', { name: new RegExp(t.submitting) })).toHaveProperty(
      'disabled',
      true,
    );

    finish({ ok: true, data: { next: 'verify-email' } });
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    expect(signUpAction).toHaveBeenCalledOnce();
  });

  it('touche Entrée dans un champ : même protection (un seul envoi)', async () => {
    signUpAction.mockResolvedValue({ ok: true, data: { next: 'verify-email' } });
    const user = userEvent.setup();
    renderForm();
    await fillValid(user);

    await user.type(field(t.confirmPassword.label), '{Enter}{Enter}');

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(signUpAction).toHaveBeenCalledOnce();
  });
});

describe('SignUpForm : réponses d’erreur du serveur', () => {
  it('erreur de champ du serveur : message sous le champ, effacé dès que le champ est modifié', async () => {
    signUpAction.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION', errorId: 'err_1', fieldErrors: { password: ['too_weak'] } },
    });
    const user = userEvent.setup();
    renderForm();
    await fillValid(user);

    await user.click(submitButton());

    expect(await screen.findByText(te.field.passwordWeak)).toBeTruthy();
    expect(screen.getByText(te.form.fixErrors)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    // Le bouton est de nouveau actif : l'utilisateur peut corriger.
    expect(submitButton()).toHaveProperty('disabled', false);

    await user.type(field(t.password.label), '!');
    expect(screen.queryByText(te.field.passwordWeak)).toBeNull();
  });

  it('limite de débit : le délai est annoncé en secondes, puis en minutes', async () => {
    signUpAction.mockResolvedValueOnce({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_2', retryAfterSeconds: 30 },
    });
    const user = userEvent.setup();
    renderForm();
    await fillValid(user);

    await user.click(submitButton());
    expect(
      await screen.findByText(te.form.rateLimitedSeconds.replace('{seconds}', '30')),
    ).toBeTruthy();

    signUpAction.mockResolvedValueOnce({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_3', retryAfterSeconds: 1800 },
    });
    await user.click(submitButton());
    expect(
      await screen.findByText(te.form.rateLimitedMinutes.replace('{minutes}', '30')),
    ).toBeTruthy();
  });

  it('erreur interne : message générique et référence, sans détail technique', async () => {
    signUpAction.mockResolvedValue({
      ok: false,
      error: { code: 'INTERNAL', errorId: 'err_ab12cd' },
    });
    const user = userEvent.setup();
    renderForm();
    await fillValid(user);

    await user.click(submitButton());

    expect(
      await screen.findByText(txt(te.form.reference.replace('{errorId}', 'err_ab12cd'))),
    ).toBeTruthy();
    expect(screen.getByText(new RegExp(te.form.generic))).toBeTruthy();
  });

  it('connexion perdue : message clair, saisie intégralement conservée, nouvel essai possible', async () => {
    signUpAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    renderForm();
    await fillValid(user, '+221771234567');

    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect((field(t.fullName.label) as HTMLInputElement).value).toBe('Awa Diop');
    expect((field(t.email.label) as HTMLInputElement).value).toBe('awa@exemple.test');
    expect((field(t.phone.label) as HTMLInputElement).value).toBe('+221771234567');
    expect((field(t.password.label) as HTMLInputElement).value).toBe(PASSWORD);
    expect((field(t.confirmPassword.label) as HTMLInputElement).value).toBe(PASSWORD);
    expect(push).not.toHaveBeenCalled();

    signUpAction.mockResolvedValueOnce({ ok: true, data: { next: 'verify-email' } });
    await user.click(submitButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/verify-email'));
    expect(signUpAction).toHaveBeenCalledTimes(2);
  });
});

describe('SignUpForm : pictogrammes', () => {
  it('chaque champ porte un pictogramme décoratif devant son libellé (compréhensible sans lire)', () => {
    renderForm();

    for (const label of [
      t.fullName.label,
      t.email.label,
      t.phone.label,
      t.password.label,
      t.confirmPassword.label,
    ]) {
      const field = screen.getByLabelText(label, { exact: true });
      const labelElement = document.querySelector(`label[for="${field.id}"]`);
      const icon = labelElement?.firstElementChild;
      expect(icon?.tagName.toLowerCase(), label).toBe('svg');
      expect(icon?.getAttribute('aria-hidden'), label).toBe('true');
    }
  });
});

const DIAL_OPTIONS: DialCodeOption[] = [
  { iso2: 'BF', dialCode: '226', label: 'Burkina Faso (+226)' },
  { iso2: 'SN', dialCode: '221', label: 'Sénégal (+221)' },
  { iso2: 'CI', dialCode: '225', label: 'Côte d’Ivoire (+225)' },
];

describe('SignUpForm : téléphone avec indicatif choisi dans la liste', () => {
  const dialField = () => screen.getByLabelText(t.phone.dialLabel) as HTMLSelectElement;

  it('affiche la liste des pays (lue dans la table countries) puis le champ du numéro', () => {
    renderForm(DIAL_OPTIONS);

    const options = Array.from(dialField().options).map((option) => option.textContent);
    expect(options).toEqual([
      t.phone.dialPlaceholder,
      ...DIAL_OPTIONS.map((option) => option.label),
    ]);
    expect(dialField().value).toBe('');
    expect(screen.getByText(t.phone.hint)).toBeTruthy();
    expect(screen.queryByText(t.phone.hintFallback)).toBeNull();
    expect((field(t.phone.label) as HTMLInputElement).placeholder).toBe(t.phone.placeholder);
  });

  it('sans liste (lecture des pays impossible) : aucun menu, champ libre avec « + »', () => {
    renderForm([]);

    expect(screen.queryByLabelText(t.phone.dialLabel)).toBeNull();
    expect((field(t.phone.label) as HTMLInputElement).placeholder).toBe(
      t.phone.placeholderFallback,
    );
  });

  it('pays choisi + numéro national : le numéro envoyé est complet, séparateurs retirés', async () => {
    signUpAction.mockResolvedValue({ ok: true, data: { next: 'verify-email' } });
    const user = userEvent.setup();
    renderForm(DIAL_OPTIONS);
    await fillValid(user);

    await user.selectOptions(dialField(), 'SN');
    await user.type(field(t.phone.label), '77 123 45 67');
    await user.click(submitButton());

    await waitFor(() => expect(signUpAction).toHaveBeenCalledOnce());
    expect(signUpAction).toHaveBeenCalledWith(expect.objectContaining({ phone: '+221771234567' }));
  });

  it('le pays choisi ne fait pas partie des champs envoyés', async () => {
    signUpAction.mockResolvedValue({ ok: true, data: { next: 'verify-email' } });
    const user = userEvent.setup();
    renderForm(DIAL_OPTIONS);
    await fillValid(user);
    await user.selectOptions(dialField(), 'CI');
    await user.type(field(t.phone.label), '0102030405');

    await user.click(submitButton());

    await waitFor(() => expect(signUpAction).toHaveBeenCalledOnce());
    const sent = signUpAction.mock.calls[0]?.[0] as Record<string, string>;
    expect(Object.keys(sent).sort()).toEqual([
      'confirmPassword',
      'email',
      'fullName',
      // La langue des écrans, ajoutée au prompt 23 (e-mails dans cette langue).
      'locale',
      'password',
      'phone',
    ]);
    expect(sent.phone).toBe('+2250102030405');
  });

  it('un numéro sans pays choisi : demande de choisir le pays, rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderForm(DIAL_OPTIONS);
    await fillValid(user);

    await user.type(field(t.phone.label), '771234567');
    await user.click(submitButton());

    expect(await screen.findByText(te.field.phoneDialRequired)).toBeTruthy();
    expect(signUpAction).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field(t.phone.label));
  });

  it('le message disparaît dès que le pays est choisi', async () => {
    const user = userEvent.setup();
    renderForm(DIAL_OPTIONS);
    await user.type(field(t.phone.label), '771234567');
    await user.tab();
    expect(screen.getByText(te.field.phoneDialRequired)).toBeTruthy();

    await user.selectOptions(dialField(), 'SN');

    expect(screen.queryByText(te.field.phoneDialRequired)).toBeNull();
  });

  it('téléphone facultatif : sans numéro, ni pays ni message', async () => {
    signUpAction.mockResolvedValue({ ok: true, data: { next: 'verify-email' } });
    const user = userEvent.setup();
    renderForm(DIAL_OPTIONS);
    await fillValid(user);

    await user.click(submitButton());

    await waitFor(() => expect(signUpAction).toHaveBeenCalledOnce());
    expect(signUpAction).toHaveBeenCalledWith(expect.objectContaining({ phone: '' }));
  });

  it('un numéro déjà international est accepté sans choisir de pays', async () => {
    signUpAction.mockResolvedValue({ ok: true, data: { next: 'verify-email' } });
    const user = userEvent.setup();
    renderForm(DIAL_OPTIONS);
    await fillValid(user, '+221 77 123 45 67');

    await user.click(submitButton());

    await waitFor(() => expect(signUpAction).toHaveBeenCalledOnce());
    expect(signUpAction).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '+221 77 123 45 67' }),
    );
  });

  it('un numéro invalide pour le pays choisi est signalé', async () => {
    const user = userEvent.setup();
    renderForm(DIAL_OPTIONS);
    await user.selectOptions(dialField(), 'SN');
    await user.type(field(t.phone.label), '12ab');
    await user.tab();

    expect(screen.getByText(txt(te.field.phoneInvalid))).toBeTruthy();
  });

  it('n’a aucune violation d’accessibilité', async () => {
    const { container } = renderForm(DIAL_OPTIONS);

    await expectNoA11yViolations(container);
  });
});
