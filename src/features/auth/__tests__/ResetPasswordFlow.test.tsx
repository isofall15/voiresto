// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { ResetPasswordFlow } from '../components/ResetPasswordFlow';

const { verifyResetCodeAction, resetPasswordAction, hardNavigate } = vi.hoisted(() => ({
  verifyResetCodeAction: vi.fn(),
  resetPasswordAction: vi.fn(),
  hardNavigate: vi.fn(),
}));

vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('@/components/layout/__tests__/layout-mocks');
  return { Link: FakeLink, useRouter: () => ({ push: vi.fn() }) };
});
vi.mock('../actions/verify-reset-code', () => ({ verifyResetCodeAction }));
vi.mock('../actions/reset-password', () => ({ resetPasswordAction }));
vi.mock('@/lib/utils/hard-navigate', () => ({ hardNavigate }));

const t = fr.auth.reset;
const te = fr.auth.errors;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

const PASSWORD = 'Nouveau-2026-mdp';

beforeEach(() => {
  verifyResetCodeAction.mockReset();
  resetPasswordAction.mockReset();
  hardNavigate.mockReset();
});
afterEach(cleanup);

function renderFlow(
  initialStep: 'code' | 'password' | 'none' | 'done',
  locale: 'fr' | 'ar' = 'fr',
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={{ auth: fr.auth, errors: fr.errors }}>
      <ResetPasswordFlow
        initialStep={initialStep}
        maskedEmail="a***@exemple.test"
        locale={locale}
      />
    </NextIntlClientProvider>,
  );
}

const codeField = () => screen.getByLabelText(t.codeLabel) as HTMLInputElement;
const codeSubmit = () => screen.getByRole('button', { name: t.codeSubmit });
const passwordField = () =>
  screen.getByLabelText(t.password.label, { exact: true }) as HTMLInputElement;
const confirmField = () =>
  screen.getByLabelText(t.confirmPassword.label, { exact: true }) as HTMLInputElement;
const passwordSubmit = () => screen.getByRole('button', { name: t.passwordSubmit });

async function fillPasswords(
  user: ReturnType<typeof userEvent.setup>,
  password = PASSWORD,
  confirmation = password,
) {
  await user.type(passwordField(), password);
  await user.type(confirmField(), confirmation);
}

describe('ResetPasswordFlow : étape « code »', () => {
  it('affiche la phrase UNIFORME (« si un compte existe… ») avec l’adresse masquée, un champ de code, et met le focus dessus', () => {
    renderFlow('code');

    expect(screen.getByText(t.codeIntro.replace('{email}', 'a***@exemple.test'))).toBeTruthy();
    expect(document.activeElement).toBe(codeField());
    expect(codeField().getAttribute('autocomplete')).toBe('one-time-code');
    expect(codeField().getAttribute('inputmode')).toBe('numeric');
    expect(codeField().maxLength).toBe(6);
  });

  it('propose de demander un nouveau code (page « mot de passe oublié ») et de se connecter', () => {
    renderFlow('code');

    expect(screen.getByRole('link', { name: t.newCode }).getAttribute('href')).toBe(
      '/fr/forgot-password',
    );
    expect(screen.getByRole('link', { name: t.signIn }).getAttribute('href')).toBe('/fr/login');
  });

  it('un code incomplet n’est pas envoyé : « six chiffres »', async () => {
    const user = userEvent.setup();
    renderFlow('code');

    await user.type(codeField(), '123');
    await user.click(codeSubmit());

    expect(await screen.findByText(txt(t.errors.incomplete))).toBeTruthy();
    expect(verifyResetCodeAction).not.toHaveBeenCalled();
  });

  it('retire tout ce qui n’est pas un chiffre et accepte le collage « 123 456 »', async () => {
    const user = userEvent.setup();
    renderFlow('code');

    await user.type(codeField(), 'ab12-cd 34');
    expect(codeField().value).toBe('1234');

    fireEvent.paste(codeField(), { clipboardData: { getData: () => 'Code : 567 890' } });
    expect(codeField().value).toBe('567890');
  });

  it('code valable : l’étape « nouveau mot de passe » s’ouvre (sans recharger la page)', async () => {
    verifyResetCodeAction.mockResolvedValue({ ok: true, data: { status: 'verified' } });
    const user = userEvent.setup();
    renderFlow('code');

    await user.type(codeField(), '123456');
    await user.click(codeSubmit());

    expect(await screen.findByText(txt(t.passwordIntro))).toBeTruthy();
    expect(verifyResetCodeAction).toHaveBeenCalledExactlyOnceWith({ code: '123456' });
    expect(passwordField()).toBeTruthy();
  });

  it.each([
    ['invalid_code', 'incorrect'],
    ['expired_code', 'expired'],
  ] as const)(
    '« %s » : message explicite sous le champ, le champ garde le focus',
    async (status, message) => {
      verifyResetCodeAction.mockResolvedValue({ ok: true, data: { status } });
      const user = userEvent.setup();
      renderFlow('code');

      await user.type(codeField(), '123456');
      await user.click(codeSubmit());

      expect(await screen.findByText(txt(t.errors[message]))).toBeTruthy();
      expect(document.activeElement).toBe(codeField());
    },
  );

  it('trop d’essais : le temps d’attente s’affiche en minutes', async () => {
    verifyResetCodeAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 590 },
    });
    const user = userEvent.setup();
    renderFlow('code');

    await user.type(codeField(), '123456');
    await user.click(codeSubmit());

    expect(await screen.findByText(txt(t.errors.tooMany.replace('{minutes}', '10')))).toBeTruthy();
  });

  it('compte suspendu : message dédié', async () => {
    verifyResetCodeAction.mockResolvedValue({ ok: true, data: { status: 'suspended' } });
    const user = userEvent.setup();
    renderFlow('code');

    await user.type(codeField(), '123456');
    await user.click(codeSubmit());

    expect(await screen.findByText(txt(t.errors.suspended))).toBeTruthy();
  });

  it('aucune demande en cours (cookie expiré) : l’invitation à demander un nouveau code remplace le formulaire', async () => {
    verifyResetCodeAction.mockResolvedValue({ ok: true, data: { status: 'no_pending' } });
    const user = userEvent.setup();
    renderFlow('code');

    await user.type(codeField(), '123456');
    await user.click(codeSubmit());

    expect(await screen.findByText(txt(t.noPending.title))).toBeTruthy();
    expect(screen.getByRole('link', { name: t.noPending.action }).getAttribute('href')).toBe(
      '/fr/forgot-password',
    );
  });

  it('un double clic n’envoie qu’une seule vérification', async () => {
    let release: (value: unknown) => void = () => undefined;
    verifyResetCodeAction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const user = userEvent.setup();
    renderFlow('code');

    await user.type(codeField(), '123456');
    await user.dblClick(codeSubmit());

    expect(verifyResetCodeAction).toHaveBeenCalledOnce();
    await act(async () => release({ ok: true, data: { status: 'invalid_code' } }));
  });

  it('connexion perdue : message clair, le code saisi est conservé', async () => {
    verifyResetCodeAction.mockRejectedValue(new Error('réseau'));
    const user = userEvent.setup();
    renderFlow('code');

    await user.type(codeField(), '123456');
    await user.click(codeSubmit());

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect(codeField().value).toBe('123456');
  });

  it('n’a aucune violation d’accessibilité (français et arabe)', async () => {
    const french = renderFlow('code');
    await expectNoA11yViolations(french.container);
    french.unmount();

    const arabic = renderFlow('code', 'ar');
    await expectNoA11yViolations(arabic.container);
  });
});

describe('ResetPasswordFlow : étape « nouveau mot de passe »', () => {
  it('affiche le mot de passe (règle rappelée), sa confirmation et l’indicateur de solidité', async () => {
    const user = userEvent.setup();
    renderFlow('password');

    expect(screen.getByText(txt(t.passwordIntro))).toBeTruthy();
    expect(screen.getByText(t.password.hint)).toBeTruthy();
    expect(passwordField().getAttribute('autocomplete')).toBe('new-password');
    expect(passwordField().getAttribute('type')).toBe('password');

    await user.type(passwordField(), PASSWORD);
    // L'indicateur reprend celui de l'inscription (couleur, pictogramme et texte).
    expect(screen.getByText(/Solidité du mot de passe/)).toBeTruthy();
  });

  it('le mot de passe peut être affiché ou masqué', async () => {
    const user = userEvent.setup();
    renderFlow('password');

    await user.click(screen.getAllByRole('button', { name: t.password.show })[0] as HTMLElement);
    expect(passwordField().getAttribute('type')).toBe('text');
  });

  it('réussite : le mot de passe et la confirmation sont envoyés, la confirmation « changé » remplace le formulaire, « Ouvrir mon espace » ouvre le tableau de bord par une navigation complète', async () => {
    resetPasswordAction.mockResolvedValue({ ok: true, data: { status: 'reset', userId: 'u1' } });
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user);
    await user.click(passwordSubmit());

    expect(await screen.findByText(t.done.title)).toBeTruthy();
    expect(resetPasswordAction).toHaveBeenCalledExactlyOnceWith({
      password: PASSWORD,
      confirmPassword: PASSWORD,
    });
    expect(screen.getByText(txt(t.done.text))).toBeTruthy();
    // Aucun mot de passe ne reste dans la page.
    expect(screen.queryByLabelText(t.password.label, { exact: true })).toBeNull();

    await user.click(screen.getByRole('button', { name: t.done.action }));
    expect(hardNavigate).toHaveBeenCalledExactlyOnceWith('/fr/dashboard');
  });

  it('la destination « Ouvrir mon espace » est celle de la langue de la page', async () => {
    resetPasswordAction.mockResolvedValue({ ok: true, data: { status: 'reset', userId: 'u1' } });
    const user = userEvent.setup();
    renderFlow('password', 'ar');

    await fillPasswords(user);
    await user.click(passwordSubmit());
    await user.click(await screen.findByRole('button', { name: t.done.action }));

    expect(hardNavigate).toHaveBeenCalledWith('/ar/dashboard');
  });

  it('mot de passe trop court, sans chiffre : les messages s’affichent, rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user, 'abcdefghij');
    await user.click(passwordSubmit());

    expect(await screen.findByText(txt(te.field.passwordNoDigit))).toBeTruthy();
    expect(screen.getByText(txt(te.form.fixErrors))).toBeTruthy();
    expect(resetPasswordAction).not.toHaveBeenCalled();
  });

  it('confirmation différente : message « les deux mots de passe sont différents », rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user, PASSWORD, 'Autre-2026-mdp');
    await user.click(passwordSubmit());

    expect(await screen.findByText(txt(te.field.passwordMismatch))).toBeTruthy();
    expect(resetPasswordAction).not.toHaveBeenCalled();
  });

  it('refus du serveur « trop faible » : message sur le champ, la saisie est conservée pour corriger', async () => {
    resetPasswordAction.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION', errorId: 'err_1', fieldErrors: { password: ['too_weak'] } },
    });
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user);
    await user.click(passwordSubmit());

    expect(await screen.findByText(txt(te.field.passwordWeak))).toBeTruthy();
    expect(passwordField().value).toBe(PASSWORD);
  });

  it('refus du serveur « identique à l’ancien » : message dédié sur le champ du mot de passe', async () => {
    resetPasswordAction.mockResolvedValue({
      ok: false,
      error: {
        code: 'VALIDATION',
        errorId: 'err_1',
        fieldErrors: { password: ['same_as_current'] },
      },
    });
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user);
    await user.click(passwordSubmit());

    expect(await screen.findByText(txt(te.field.passwordSameAsCurrent))).toBeTruthy();
  });

  it('la correction efface l’erreur du serveur sur le champ modifié', async () => {
    resetPasswordAction.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION', errorId: 'err_1', fieldErrors: { password: ['too_weak'] } },
    });
    const user = userEvent.setup();
    renderFlow('password');
    await fillPasswords(user);
    await user.click(passwordSubmit());
    expect(await screen.findByText(txt(te.field.passwordWeak))).toBeTruthy();

    await user.type(passwordField(), 'x');

    expect(screen.queryByText(txt(te.field.passwordWeak))).toBeNull();
  });

  it('code vérifié périmé (dix minutes) ou session perdue : l’invitation à demander un nouveau code s’affiche', async () => {
    resetPasswordAction.mockResolvedValue({ ok: true, data: { status: 'no_pending' } });
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user);
    await user.click(passwordSubmit());

    expect(await screen.findByText(txt(t.noPending.title))).toBeTruthy();
  });

  it('compte suspendu : message dédié, le formulaire reste', async () => {
    resetPasswordAction.mockResolvedValue({ ok: true, data: { status: 'suspended' } });
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user);
    await user.click(passwordSubmit());

    expect(await screen.findByText(txt(t.errors.suspended))).toBeTruthy();
  });

  it('trop de tentatives : le temps d’attente s’affiche', async () => {
    resetPasswordAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 30 },
    });
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user);
    await user.click(passwordSubmit());

    expect(
      await screen.findByText(txt(te.form.rateLimitedSeconds.replace('{seconds}', '30'))),
    ).toBeTruthy();
  });

  it('un double clic n’envoie qu’une seule demande', async () => {
    let release: (value: unknown) => void = () => undefined;
    resetPasswordAction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user);
    await user.dblClick(passwordSubmit());

    expect(resetPasswordAction).toHaveBeenCalledOnce();
    await act(async () => release({ ok: true, data: { status: 'reset', userId: 'u1' } }));
  });

  it('connexion perdue : message clair, la saisie est conservée', async () => {
    resetPasswordAction.mockRejectedValue(new Error('réseau'));
    const user = userEvent.setup();
    renderFlow('password');

    await fillPasswords(user);
    await user.click(passwordSubmit());

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect(passwordField().value).toBe(PASSWORD);
  });

  it('n’a aucune violation d’accessibilité (français et arabe)', async () => {
    const french = renderFlow('password');
    await expectNoA11yViolations(french.container);
    french.unmount();

    const arabic = renderFlow('password', 'ar');
    await expectNoA11yViolations(arabic.container);
  });
});

describe('ResetPasswordFlow : autres états', () => {
  it('sans demande en cours : une invitation à demander un code, sans formulaire', () => {
    renderFlow('none');

    expect(screen.getByText(t.noPending.title)).toBeTruthy();
    expect(screen.getByRole('link', { name: t.noPending.action }).getAttribute('href')).toBe(
      '/fr/forgot-password',
    );
    expect(screen.queryByLabelText(t.codeLabel)).toBeNull();
    expect(screen.queryByLabelText(t.password.label, { exact: true })).toBeNull();
  });

  it('l’état « terminé » affiche la confirmation et le bouton d’ouverture de l’espace', async () => {
    renderFlow('done');

    expect(screen.getByText(t.done.title)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: t.done.action })).toBeTruthy());
  });
});
