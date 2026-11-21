// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { LoginForm } from '../components/LoginForm';

const { signInAction, push, hardNavigate } = vi.hoisted(() => ({
  signInAction: vi.fn(),
  push: vi.fn(),
  hardNavigate: vi.fn(),
}));

vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('@/components/layout/__tests__/layout-mocks');
  return { Link: FakeLink, useRouter: () => ({ push }) };
});
vi.mock('../actions/sign-in', () => ({ signInAction }));
vi.mock('@/lib/utils/hard-navigate', () => ({ hardNavigate }));

const t = fr.auth.login;
const te = fr.auth.errors;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

const PASSWORD = 'Essai-2026-mdp';

beforeEach(() => {
  signInAction.mockReset();
  push.mockReset();
  hardNavigate.mockReset();
  window.history.pushState({}, '', '/fr/login');
});
afterEach(cleanup);

function renderForm(locale: 'fr' | 'ar' = 'fr') {
  return render(
    <NextIntlClientProvider locale={locale} messages={{ auth: fr.auth, errors: fr.errors }}>
      <LoginForm locale={locale} />
    </NextIntlClientProvider>,
  );
}

const field = (label: string) => screen.getByLabelText(label, { exact: true });
const submitButton = () => screen.getByRole('button', { name: t.submit });

async function fillValid(user: ReturnType<typeof userEvent.setup>) {
  await user.type(field(t.email.label), 'awa@exemple.test');
  await user.type(field(t.password.label), PASSWORD);
}

describe('LoginForm : présentation', () => {
  it('affiche l’adresse e-mail et le mot de passe, avec la saisie semi-automatique adaptée', () => {
    renderForm();

    expect(field(t.email.label).getAttribute('type')).toBe('email');
    expect(field(t.email.label).getAttribute('inputmode')).toBe('email');
    expect(field(t.email.label).getAttribute('autocomplete')).toBe('username');
    expect(field(t.password.label).getAttribute('type')).toBe('password');
    expect(field(t.password.label).getAttribute('autocomplete')).toBe('current-password');
  });

  it('le mot de passe peut être affiché ou masqué', async () => {
    const user = userEvent.setup();
    renderForm();

    const password = field(t.password.label);
    await user.click(screen.getAllByRole('button', { name: t.password.show })[0] as HTMLElement);
    expect(password.getAttribute('type')).toBe('text');
    await user.click(screen.getAllByRole('button', { name: t.password.hide })[0] as HTMLElement);
    expect(password.getAttribute('type')).toBe('password');
  });

  it('propose « Mot de passe oublié » et la création de compte', () => {
    renderForm();

    expect(screen.getByRole('link', { name: t.forgotPassword }).getAttribute('href')).toBe('/fr/forgot-password');
    expect(screen.getByRole('link', { name: t.signUp }).getAttribute('href')).toBe('/fr/signup');
  });

  it('le formulaire n’envoie jamais la saisie dans l’adresse (méthode POST, pas GET)', () => {
    const { container } = renderForm();

    expect(container.querySelector('form')?.getAttribute('method')).toBe('post');
  });

  it('n’a aucune violation d’accessibilité', async () => {
    const { container } = renderForm();

    await expectNoA11yViolations(container);
  });

  it('en arabe aussi (sens d’écriture de droite à gauche)', async () => {
    const { container } = renderForm('ar');

    await expectNoA11yViolations(container);
  });
});

describe('LoginForm : validation instantanée', () => {
  it('formulaire vide : les deux champs sont signalés, le premier reçoit le focus, rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(submitButton());

    // Les deux champs sont obligatoires : le message s'affiche sous chacun.
    expect(screen.getAllByText(txt(te.field.required))).toHaveLength(2);
    expect(document.activeElement).toBe(field(t.email.label));
    expect(signInAction).not.toHaveBeenCalled();
  });

  it('adresse invalide : message précis, aucun envoi', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(field(t.email.label), 'pas-un-email');
    await user.type(field(t.password.label), PASSWORD);
    await user.click(submitButton());

    expect(screen.getByText(txt(te.field.emailInvalid))).toBeTruthy();
    expect(signInAction).not.toHaveBeenCalled();
  });

  it('mot de passe manquant : signalé, focus sur le champ', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(field(t.email.label), 'awa@exemple.test');
    await user.click(submitButton());

    expect(screen.getByText(txt(te.field.required))).toBeTruthy();
    expect(document.activeElement).toBe(field(t.password.label));
  });
});

describe('LoginForm : connexion réussie', () => {
  it('envoie l’adresse, le mot de passe et la langue, puis ouvre la destination VALIDÉE par le serveur', async () => {
    signInAction.mockResolvedValue({ ok: true, data: { status: 'signed_in', redirectTo: '/fr/dashboard' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/fr/dashboard'));
    expect(signInAction).toHaveBeenCalledWith({
      email: 'awa@exemple.test',
      password: PASSWORD,
      locale: 'fr',
    });
  });

  it('transmet returnTo (lu dans l’adresse de la page) au serveur, qui décide de la destination', async () => {
    window.history.pushState({}, '', '/fr/login?returnTo=%2Ffr%2Fdashboard%2Fprofile');
    signInAction.mockResolvedValue({
      ok: true,
      data: { status: 'signed_in', redirectTo: '/fr/dashboard/profile' },
    });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/fr/dashboard/profile'));
    expect(signInAction).toHaveBeenCalledWith(
      expect.objectContaining({ returnTo: '/fr/dashboard/profile' }),
    );
  });

  it('suit la destination renvoyée par le serveur, JAMAIS celle de l’adresse de la page', async () => {
    window.history.pushState({}, '', '/fr/login?returnTo=https%3A%2F%2Fevil.example');
    signInAction.mockResolvedValue({ ok: true, data: { status: 'signed_in', redirectTo: '/fr/dashboard' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    await waitFor(() => expect(hardNavigate).toHaveBeenCalledTimes(1));
    expect(hardNavigate).toHaveBeenCalledWith('/fr/dashboard');
  });

  it('double clic : une seule tentative envoyée (verrou posé de façon synchrone)', async () => {
    let finish: (value: unknown) => void = () => undefined;
    signInAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.dblClick(submitButton());

    expect(signInAction).toHaveBeenCalledTimes(1);
    finish({ ok: true, data: { status: 'signed_in', redirectTo: '/fr/dashboard' } });
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledTimes(1));
  });
});

describe('LoginForm : issues qui ne changent pas de page', () => {
  it('identifiants incorrects : un message unique, le mot de passe est vidé et reçoit le focus', async () => {
    signInAction.mockResolvedValue({ ok: true, data: { status: 'invalid_credentials' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    expect(await screen.findByText(t.invalidCredentials)).toBeTruthy();
    expect((field(t.password.label) as HTMLInputElement).value).toBe('');
    expect((field(t.email.label) as HTMLInputElement).value).toBe('awa@exemple.test');
    expect(document.activeElement).toBe(field(t.password.label));
    expect(hardNavigate).not.toHaveBeenCalled();
  });

  it('modifier l’adresse efface le message d’échec', async () => {
    signInAction.mockResolvedValue({ ok: true, data: { status: 'invalid_credentials' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());
    await screen.findByText(t.invalidCredentials);
    await user.type(field(t.email.label), 'x');

    expect(screen.queryByText(t.invalidCredentials)).toBeNull();
  });

  it('compte suspendu : message dédié, aucune navigation', async () => {
    signInAction.mockResolvedValue({ ok: true, data: { status: 'suspended' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    expect(await screen.findByText(t.suspended)).toBeTruthy();
    expect(hardNavigate).not.toHaveBeenCalled();
  });

  it('adresse pas encore vérifiée : la page de vérification s’ouvre (proposition de renvoi du code)', async () => {
    signInAction.mockResolvedValue({ ok: true, data: { status: 'email_not_confirmed' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith('/verify-email?from=login'));
    expect(hardNavigate).not.toHaveBeenCalled();
  });

  it('trop de tentatives : le message indique le temps restant en minutes', async () => {
    signInAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 840 },
    });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.rateLimitedMinutes.replace('{minutes}', '14')))).toBeTruthy();
  });

  it('trop de tentatives, délai court : le message indique les secondes', async () => {
    signInAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 45 },
    });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.rateLimitedSeconds.replace('{seconds}', '45')))).toBeTruthy();
  });

  it('erreur inattendue : message générique avec la référence, jamais de détail', async () => {
    signInAction.mockResolvedValue({ ok: false, error: { code: 'INTERNAL', errorId: 'err_abc123' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.generic))).toBeTruthy();
    expect(screen.getByText(txt(te.form.reference.replace('{errorId}', 'err_abc123')))).toBeTruthy();
  });

  it('connexion perdue : message clair, saisie conservée, nouvel essai possible', async () => {
    signInAction.mockRejectedValueOnce(new Error('réseau coupé'));
    signInAction.mockResolvedValueOnce({ ok: true, data: { status: 'signed_in', redirectTo: '/fr/dashboard' } });
    const user = userEvent.setup();
    renderForm();

    await fillValid(user);
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect((field(t.email.label) as HTMLInputElement).value).toBe('awa@exemple.test');
    expect((field(t.password.label) as HTMLInputElement).value).toBe(PASSWORD);

    await user.click(submitButton());
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/fr/dashboard'));
  });
});

describe('LoginForm : session expirée', () => {
  it('reason=expired : message d’information « votre session a expiré »', () => {
    window.history.pushState({}, '', '/fr/login?reason=expired&returnTo=%2Ffr%2Fdashboard');

    renderForm();

    expect(screen.getByText(t.expired)).toBeTruthy();
  });

  it('sans motif : aucun message d’expiration', () => {
    renderForm();

    expect(screen.queryByText(t.expired)).toBeNull();
  });

  it('un autre motif n’affiche rien (seule la valeur « expired » est reconnue)', () => {
    window.history.pushState({}, '', '/fr/login?reason=%3Cscript%3E');

    renderForm();

    expect(screen.queryByText(t.expired)).toBeNull();
  });
});
