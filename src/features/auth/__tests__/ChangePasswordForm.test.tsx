// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { ChangePasswordForm } from '../components/ChangePasswordForm';

const { changePasswordAction } = vi.hoisted(() => ({ changePasswordAction: vi.fn() }));

vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('@/components/layout/__tests__/layout-mocks');
  return { Link: FakeLink, useRouter: () => ({ push: vi.fn() }) };
});
vi.mock('../actions/change-password', () => ({ changePasswordAction }));

const t = fr.auth.changePassword;
const te = fr.auth.errors;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

const CURRENT = 'Ancien-2026-mdp';
const NEW_PASSWORD = 'Nouveau-2026-mdp';

beforeEach(() => {
  changePasswordAction.mockReset();
});
afterEach(cleanup);

function renderForm(locale: 'fr' | 'ar' = 'fr') {
  return render(
    <NextIntlClientProvider locale={locale} messages={{ auth: fr.auth, errors: fr.errors }}>
      <ChangePasswordForm />
    </NextIntlClientProvider>,
  );
}

const currentField = () =>
  screen.getByLabelText(t.currentPassword.label, { exact: true }) as HTMLInputElement;
const newField = () => screen.getByLabelText(t.password.label, { exact: true }) as HTMLInputElement;
const confirmField = () =>
  screen.getByLabelText(t.confirmPassword.label, { exact: true }) as HTMLInputElement;
const submitButton = () => screen.getByRole('button', { name: t.submit });

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  values: { current?: string; password?: string; confirmation?: string } = {},
) {
  const { current = CURRENT, password = NEW_PASSWORD, confirmation = password } = values;
  await user.type(currentField(), current);
  await user.type(newField(), password);
  await user.type(confirmField(), confirmation);
}

describe('ChangePasswordForm : présentation', () => {
  it('affiche le mot de passe actuel, le nouveau (avec indicateur de solidité) et sa confirmation, avec la saisie semi-automatique adaptée', () => {
    renderForm();

    expect(currentField().getAttribute('autocomplete')).toBe('current-password');
    expect(newField().getAttribute('autocomplete')).toBe('new-password');
    expect(confirmField().getAttribute('autocomplete')).toBe('new-password');
    expect(currentField().getAttribute('type')).toBe('password');
    expect(screen.getByText(t.password.hint)).toBeTruthy();
  });

  it('propose « mot de passe actuel oublié » vers la réinitialisation', () => {
    renderForm();

    expect(screen.getByRole('link', { name: t.forgot }).getAttribute('href')).toBe(
      '/fr/forgot-password',
    );
  });

  it('le formulaire n’envoie jamais la saisie dans l’adresse (méthode POST, pas GET)', () => {
    const { container } = renderForm();

    expect(container.querySelector('form')?.getAttribute('method')).toBe('post');
  });

  it('n’a aucune violation d’accessibilité (français et arabe)', async () => {
    const french = renderForm();
    await expectNoA11yViolations(french.container);
    french.unmount();

    const arabic = renderForm('ar');
    await expectNoA11yViolations(arabic.container);
  });
});

describe('ChangePasswordForm : envoi', () => {
  it('envoie les trois mots de passe, confirme le succès, puis vide les trois champs (aucun mot de passe ne reste dans la page)', async () => {
    changePasswordAction.mockResolvedValue({ ok: true, data: { status: 'changed', userId: 'u1' } });
    const user = userEvent.setup();
    renderForm();

    await fill(user);
    await user.click(submitButton());

    expect(await screen.findByText(txt(t.success))).toBeTruthy();
    expect(changePasswordAction).toHaveBeenCalledExactlyOnceWith({
      currentPassword: CURRENT,
      password: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    });
    expect(currentField().value).toBe('');
    expect(newField().value).toBe('');
    expect(confirmField().value).toBe('');
  });

  it('la confirmation de succès disparaît dès que l’utilisateur retouche un champ', async () => {
    changePasswordAction.mockResolvedValue({ ok: true, data: { status: 'changed', userId: 'u1' } });
    const user = userEvent.setup();
    renderForm();
    await fill(user);
    await user.click(submitButton());
    expect(await screen.findByText(txt(t.success))).toBeTruthy();

    await user.type(currentField(), 'a');

    expect(screen.queryByText(txt(t.success))).toBeNull();
  });

  it('mot de passe actuel INCORRECT : message sous le champ, le focus y revient, la saisie est conservée', async () => {
    changePasswordAction.mockResolvedValue({
      ok: false,
      error: {
        code: 'VALIDATION',
        errorId: 'err_1',
        fieldErrors: { currentPassword: ['incorrect'] },
      },
    });
    const user = userEvent.setup();
    renderForm();

    await fill(user);
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.field.currentPasswordIncorrect))).toBeTruthy();
    expect(document.activeElement).toBe(currentField());
    expect(currentField().value).toBe(CURRENT);
    expect(newField().value).toBe(NEW_PASSWORD);
    expect(screen.queryByText(txt(t.success))).toBeNull();
  });

  it('le message « incorrect » disparaît quand on corrige le mot de passe actuel', async () => {
    changePasswordAction.mockResolvedValue({
      ok: false,
      error: {
        code: 'VALIDATION',
        errorId: 'err_1',
        fieldErrors: { currentPassword: ['incorrect'] },
      },
    });
    const user = userEvent.setup();
    renderForm();
    await fill(user);
    await user.click(submitButton());
    expect(await screen.findByText(txt(te.field.currentPasswordIncorrect))).toBeTruthy();

    await user.type(currentField(), '1');

    expect(screen.queryByText(txt(te.field.currentPasswordIncorrect))).toBeNull();
  });

  it('nouveau mot de passe refusé par le serveur : « trop faible » et « identique à l’ancien » s’affichent sur le bon champ', async () => {
    changePasswordAction.mockResolvedValueOnce({
      ok: false,
      error: { code: 'VALIDATION', errorId: 'err_1', fieldErrors: { password: ['too_weak'] } },
    });
    const user = userEvent.setup();
    renderForm();
    await fill(user);
    await user.click(submitButton());
    expect(await screen.findByText(txt(te.field.passwordWeak))).toBeTruthy();

    changePasswordAction.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'VALIDATION',
        errorId: 'err_2',
        fieldErrors: { password: ['same_as_current'] },
      },
    });
    await user.type(newField(), 'x');
    await user.type(confirmField(), 'x');
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.field.passwordSameAsCurrent))).toBeTruthy();
  });

  it('nouveau mot de passe identique à l’ancien : refusé tout de suite par le navigateur, rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderForm();

    await fill(user, { current: NEW_PASSWORD, password: NEW_PASSWORD });
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.field.passwordSameAsCurrent))).toBeTruthy();
    expect(changePasswordAction).not.toHaveBeenCalled();
  });

  it('mot de passe actuel vide, nouveau trop court, confirmation différente : messages, rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(newField(), 'court');
    await user.type(confirmField(), 'autre');
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.field.required))).toBeTruthy();
    expect(screen.getByText(txt(te.field.passwordTooShort))).toBeTruthy();
    expect(screen.getByText(txt(te.field.passwordMismatch))).toBeTruthy();
    expect(screen.getByText(txt(te.form.fixErrors))).toBeTruthy();
    expect(changePasswordAction).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(currentField());
  });

  it('trop de tentatives : le temps d’attente s’affiche, la saisie est conservée', async () => {
    changePasswordAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 600 },
    });
    const user = userEvent.setup();
    renderForm();

    await fill(user);
    await user.click(submitButton());

    expect(
      await screen.findByText(txt(te.form.rateLimitedMinutes.replace('{minutes}', '10'))),
    ).toBeTruthy();
    expect(newField().value).toBe(NEW_PASSWORD);
  });

  it('session expirée ou erreur inattendue : message générique, la saisie est conservée', async () => {
    changePasswordAction.mockResolvedValue({
      ok: false,
      error: { code: 'UNAUTHENTICATED', errorId: 'err_9' },
    });
    const user = userEvent.setup();
    renderForm();

    await fill(user);
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.generic), { exact: false })).toBeTruthy();
    expect(currentField().value).toBe(CURRENT);
  });

  it('un double clic n’envoie qu’une seule demande', async () => {
    let release: (value: unknown) => void = () => undefined;
    changePasswordAction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const user = userEvent.setup();
    renderForm();

    await fill(user);
    await user.dblClick(submitButton());

    expect(changePasswordAction).toHaveBeenCalledOnce();
    await act(async () => release({ ok: true, data: { status: 'changed', userId: 'u1' } }));
  });

  it('connexion perdue : message clair, la saisie est conservée', async () => {
    changePasswordAction.mockRejectedValue(new Error('réseau'));
    const user = userEvent.setup();
    renderForm();

    await fill(user);
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect(newField().value).toBe(NEW_PASSWORD);
  });
});
