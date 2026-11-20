// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { VerifyEmailForm } from '../components/VerifyEmailForm';

const { verifyEmailAction, resendCodeAction, push } = vi.hoisted(() => ({
  verifyEmailAction: vi.fn(),
  resendCodeAction: vi.fn(),
  push: vi.fn(),
}));

vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('@/components/layout/__tests__/layout-mocks');
  return { Link: FakeLink, useRouter: () => ({ push }) };
});
vi.mock('../actions/verify-email', () => ({ verifyEmailAction }));
vi.mock('../actions/resend-code', () => ({ resendCodeAction }));

const t = fr.auth.verify;
const te = fr.auth.errors;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

beforeEach(() => {
  verifyEmailAction.mockReset();
  resendCodeAction.mockReset();
  push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderForm(initialResendSeconds = 0) {
  return render(
    <NextIntlClientProvider locale="fr" messages={{ auth: fr.auth, errors: fr.errors }}>
      <VerifyEmailForm
        maskedEmail="a***@exemple.test"
        initialResendSeconds={initialResendSeconds}
      />
    </NextIntlClientProvider>,
  );
}

const codeField = () => screen.getByLabelText(t.codeLabel) as HTMLInputElement;
const submitButton = () => screen.getByRole('button', { name: t.submit });
const resendButton = () => screen.getByRole('button', { name: new RegExp(t.resend.slice(0, 14)) });

describe('VerifyEmailForm : le champ du code', () => {
  it('affiche l’adresse masquée et met le focus sur le champ dès l’ouverture', () => {
    renderForm();

    expect(screen.getByText(t.intro.replace('{email}', 'a***@exemple.test'))).toBeTruthy();
    expect(document.activeElement).toBe(codeField());
  });

  it('est un champ de code : saisie numérique, remplissage automatique du code reçu, six caractères', () => {
    renderForm();

    expect(codeField().getAttribute('inputmode')).toBe('numeric');
    expect(codeField().getAttribute('autocomplete')).toBe('one-time-code');
    expect(codeField().maxLength).toBe(6);
  });

  it('retire tout ce qui n’est pas un chiffre à la saisie', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), 'ab12-cd 34');

    expect(codeField().value).toBe('1234');
  });

  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    ['123-456', '123456'],
    ['Code : 12 34 56', '123456'],
    ['  482916\n', '482916'],
    ['1234567890', '123456'],
  ])('collage de « %s » : %s', (pasted, expected) => {
    renderForm();

    fireEvent.paste(codeField(), { clipboardData: { getData: () => pasted } });

    expect(codeField().value).toBe(expected);
  });

  it('collage sans aucun chiffre : le champ ne change pas', () => {
    renderForm();

    fireEvent.paste(codeField(), { clipboardData: { getData: () => 'abc' } });

    expect(codeField().value).toBe('');
  });

  it('n’a aucune violation d’accessibilité', async () => {
    const { container } = renderForm();

    await expectNoA11yViolations(container);
  });

  it('propose de changer d’adresse et une voie de récupération (connexion, mot de passe oublié)', () => {
    renderForm();

    expect(screen.getByRole('link', { name: t.changeEmail }).getAttribute('href')).toBe(
      '/fr/signup',
    );
    expect(screen.getByRole('link', { name: t.signIn }).getAttribute('href')).toBe('/fr/login');
    expect(screen.getByRole('link', { name: t.forgotPassword }).getAttribute('href')).toBe(
      '/fr/forgot-password',
    );
    expect(screen.getByText(txt(t.notReceived))).toBeTruthy();
  });
});

describe('VerifyEmailForm : validation du code', () => {
  it('code incomplet : rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), '123');
    await user.click(submitButton());

    expect(verifyEmailAction).not.toHaveBeenCalled();
    expect(screen.getByText(t.errors.incomplete)).toBeTruthy();
  });

  it('code correct : envoyé tel quel, puis tableau de bord', async () => {
    verifyEmailAction.mockResolvedValue({ ok: true, data: { status: 'verified', userId: 'u1' } });
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), '482916');
    await user.click(submitButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard'));
    expect(verifyEmailAction).toHaveBeenCalledOnce();
    expect(verifyEmailAction).toHaveBeenCalledWith({ code: '482916' });
  });

  it('code incorrect : message explicite, la page reste ouverte, le champ garde le focus', async () => {
    verifyEmailAction.mockResolvedValue({ ok: true, data: { status: 'invalid_code' } });
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), '000000');
    await user.click(submitButton());

    expect(await screen.findByText(t.errors.incorrect)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(codeField());
    expect(codeField().getAttribute('aria-invalid')).toBe('true');
  });

  it('code expiré : message explicite, différent de « incorrect »', async () => {
    verifyEmailAction.mockResolvedValue({ ok: true, data: { status: 'expired_code' } });
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), '482916');
    await user.click(submitButton());

    expect(await screen.findByText(t.errors.expired)).toBeTruthy();
    expect(screen.queryByText(t.errors.incorrect)).toBeNull();
  });

  it('trop d’essais : message avec la durée du blocage en minutes', async () => {
    verifyEmailAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 540 },
    });
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), '482916');
    await user.click(submitButton());

    expect(await screen.findByText(t.errors.tooMany.replace('{minutes}', '9'))).toBeTruthy();
  });

  it('inscription introuvable (cookie absent ou expiré) : propose de recommencer', async () => {
    verifyEmailAction.mockResolvedValue({ ok: true, data: { status: 'no_pending' } });
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), '482916');
    await user.click(submitButton());

    expect(await screen.findByText(t.noPending.title)).toBeTruthy();
    expect(screen.getByRole('link', { name: t.noPending.action }).getAttribute('href')).toBe(
      '/fr/signup',
    );
    expect(screen.queryByLabelText(t.codeLabel)).toBeNull();
  });

  it('erreur interne : message générique avec référence', async () => {
    verifyEmailAction.mockResolvedValue({
      ok: false,
      error: { code: 'INTERNAL', errorId: 'err_zz99' },
    });
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), '482916');
    await user.click(submitButton());

    expect(
      await screen.findByText(txt(te.form.reference.replace('{errorId}', 'err_zz99'))),
    ).toBeTruthy();
  });

  it('connexion perdue : message clair, code conservé, nouvel essai possible', async () => {
    verifyEmailAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    renderForm();

    await user.type(codeField(), '482916');
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect(codeField().value).toBe('482916');

    verifyEmailAction.mockResolvedValueOnce({
      ok: true,
      data: { status: 'verified', userId: 'u1' },
    });
    await user.click(submitButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard'));
  });

  it('double clic : un seul envoi', async () => {
    let finish: (value: unknown) => void = () => undefined;
    verifyEmailAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderForm();
    await user.type(codeField(), '482916');

    await user.dblClick(submitButton());

    expect(verifyEmailAction).toHaveBeenCalledOnce();
    finish({ ok: true, data: { status: 'verified', userId: 'u1' } });
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
  });

  it('modifier le code efface le message d’erreur', async () => {
    verifyEmailAction.mockResolvedValue({ ok: true, data: { status: 'invalid_code' } });
    const user = userEvent.setup();
    renderForm();
    await user.type(codeField(), '000000');
    await user.click(submitButton());
    await screen.findByText(t.errors.incorrect);

    await user.type(codeField(), '{Backspace}');

    expect(screen.queryByText(t.errors.incorrect)).toBeNull();
  });
});

describe('VerifyEmailForm : renvoi du code', () => {
  it('le bouton est inactif pendant le délai, avec un compte à rebours, puis devient actif', () => {
    vi.useFakeTimers();
    renderForm(3);

    expect(resendButton()).toHaveProperty('disabled', true);
    expect(resendButton().textContent).toContain(t.resendIn.replace('{seconds}', '3'));

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(resendButton().textContent).toContain(t.resendIn.replace('{seconds}', '2'));

    // Le minuteur est replanifié à chaque seconde, après le rendu : on avance seconde par seconde.
    for (let tick = 0; tick < 2; tick++) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    expect(resendButton()).toHaveProperty('disabled', false);
    expect(resendButton().textContent).toBe(t.resend);
  });

  it('sans délai restant : le bouton est actif tout de suite', () => {
    renderForm(0);

    expect(resendButton()).toHaveProperty('disabled', false);
  });

  it('renvoi réussi : confirmation, nouveau délai de 60 secondes, champ vidé', async () => {
    resendCodeAction.mockResolvedValue({
      ok: true,
      data: { status: 'sent', retryAfterSeconds: 60 },
    });
    const user = userEvent.setup();
    renderForm(0);
    await user.type(codeField(), '1234');

    await user.click(resendButton());

    expect(await screen.findByText(t.resent)).toBeTruthy();
    expect(resendCodeAction).toHaveBeenCalledOnce();
    expect(resendCodeAction).toHaveBeenCalledWith({});
    expect(resendButton()).toHaveProperty('disabled', true);
    expect(resendButton().textContent).toContain(t.resendIn.replace('{seconds}', '60'));
    expect(codeField().value).toBe('');
  });

  it('double clic sur « Renvoyer le code » : un seul envoi', async () => {
    let finish: (value: unknown) => void = () => undefined;
    resendCodeAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderForm(0);

    await user.dblClick(resendButton());

    expect(resendCodeAction).toHaveBeenCalledOnce();
    finish({ ok: true, data: { status: 'sent', retryAfterSeconds: 60 } });
    await screen.findByText(t.resent);
  });

  it('refus du serveur (délai pas écoulé) : le compte à rebours repart du temps indiqué par le serveur', async () => {
    resendCodeAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 42 },
    });
    const user = userEvent.setup();
    renderForm(0);

    await user.click(resendButton());

    await waitFor(() =>
      expect(resendButton().textContent).toContain(t.resendIn.replace('{seconds}', '42')),
    );
    expect(screen.queryByText(t.resent)).toBeNull();
  });

  it('inscription introuvable : propose de recommencer', async () => {
    resendCodeAction.mockResolvedValue({ ok: true, data: { status: 'no_pending' } });
    const user = userEvent.setup();
    renderForm(0);

    await user.click(resendButton());

    expect(await screen.findByText(t.noPending.title)).toBeTruthy();
  });

  it('connexion perdue pendant le renvoi : message clair, le bouton reste utilisable', async () => {
    resendCodeAction.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    renderForm(0);

    await user.click(resendButton());

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect(resendButton()).toHaveProperty('disabled', false);
  });
});
