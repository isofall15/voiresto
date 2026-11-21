// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { ForgotPasswordForm } from '../components/ForgotPasswordForm';

const { requestPasswordResetAction, push } = vi.hoisted(() => ({
  requestPasswordResetAction: vi.fn(),
  push: vi.fn(),
}));

vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('@/components/layout/__tests__/layout-mocks');
  return { Link: FakeLink, useRouter: () => ({ push }) };
});
vi.mock('../actions/request-password-reset', () => ({ requestPasswordResetAction }));

const t = fr.auth.forgot;
const te = fr.auth.errors;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

const EMAIL = 'awa@exemple.test';
const SITE_KEY = '1x00000000000000000000AA';

// Faux widget Turnstile : retient les options du dernier rendu pour que le test « résolve » le défi.
const turnstileRender =
  vi.fn<(container: HTMLElement, options: { callback: (token: string) => void }) => string>();
let widgetOptions: { callback: (token: string) => void } | undefined;

beforeEach(() => {
  requestPasswordResetAction.mockReset();
  push.mockReset();
  widgetOptions = undefined;
  turnstileRender.mockReset().mockImplementation((_container, options) => {
    widgetOptions = options;
    return `widget-${turnstileRender.mock.calls.length}`;
  });
  (window as unknown as { turnstile: unknown }).turnstile = {
    render: turnstileRender,
    remove: vi.fn(),
  };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { turnstile?: unknown }).turnstile;
});

function renderForm(locale: 'fr' | 'ar' = 'fr') {
  return render(
    <NextIntlClientProvider locale={locale} messages={{ auth: fr.auth, errors: fr.errors }}>
      <ForgotPasswordForm locale={locale} />
    </NextIntlClientProvider>,
  );
}

const emailField = () => screen.getByLabelText(t.email.label, { exact: true }) as HTMLInputElement;
const submitButton = () => screen.getByRole('button', { name: t.submit });
const honeypot = (container: HTMLElement) =>
  container.querySelector('input[name="website"]') as HTMLInputElement;

describe('ForgotPasswordForm : présentation', () => {
  it('affiche UN seul champ (l’adresse e-mail) et un bouton, avec le retour à la connexion', () => {
    const { container } = renderForm();

    expect(emailField().getAttribute('type')).toBe('email');
    expect(emailField().getAttribute('autocomplete')).toBe('email');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(container.querySelectorAll('input:not([aria-hidden] input)')).toHaveLength(1);
    expect(screen.getByRole('link', { name: t.back }).getAttribute('href')).toBe('/fr/login');
  });

  it('le formulaire n’envoie jamais la saisie dans l’adresse (méthode POST, pas GET)', () => {
    const { container } = renderForm();

    expect(container.querySelector('form')?.getAttribute('method')).toBe('post');
  });

  it('le champ piège est invisible pour une personne : caché des lecteurs d’écran, hors de l’ordre de tabulation, sans saisie automatique', () => {
    const { container } = renderForm();

    const trap = honeypot(container);
    expect(trap).not.toBeNull();
    expect(trap.getAttribute('tabindex')).toBe('-1');
    expect(trap.getAttribute('autocomplete')).toBe('off');
    expect(trap.value).toBe('');
    expect(trap.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(trap.closest('.sr-only')).not.toBeNull();
    // Le champ piège n'a pas de libellé : aucun texte ne lui est associé dans la page.
    expect(screen.queryByLabelText(/website/i)).toBeNull();
  });

  it('ne charge aucun script et n’affiche aucun défi tant que le serveur ne l’exige pas', () => {
    renderForm();

    expect(turnstileRender).not.toHaveBeenCalled();
    expect(document.querySelector('script[src*="turnstile"]')).toBeNull();
  });

  it('n’a aucune violation d’accessibilité (français et arabe)', async () => {
    const french = renderForm();
    await expectNoA11yViolations(french.container);
    french.unmount();

    const arabic = renderForm('ar');
    await expectNoA11yViolations(arabic.container);
  });
});

describe('ForgotPasswordForm : envoi', () => {
  it('envoie l’adresse et le champ piège VIDE, puis ouvre la page de saisie du code', async () => {
    requestPasswordResetAction.mockResolvedValue({ ok: true, data: { status: 'sent' } });
    const user = userEvent.setup();
    renderForm();

    await user.type(emailField(), EMAIL);
    await user.click(submitButton());

    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith('/reset-password'));
    expect(requestPasswordResetAction).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      website: '',
    });
  });

  it('le champ piège rempli (par un robot) part avec la demande', async () => {
    requestPasswordResetAction.mockResolvedValue({ ok: true, data: { status: 'sent' } });
    const user = userEvent.setup();
    const { container } = renderForm();

    await user.type(emailField(), EMAIL);
    fireEvent.change(honeypot(container), { target: { value: 'http://spam.example' } });
    await user.click(submitButton());

    await waitFor(() => expect(requestPasswordResetAction).toHaveBeenCalledOnce());
    expect(requestPasswordResetAction).toHaveBeenCalledWith({
      email: EMAIL,
      website: 'http://spam.example',
    });
  });

  it('adresse invalide : le message s’affiche, rien n’est envoyé, le focus revient sur le champ', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(emailField(), 'pas-une-adresse');
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.field.emailInvalid))).toBeTruthy();
    expect(requestPasswordResetAction).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(emailField());
  });

  it('champ vide : message « obligatoire », rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(submitButton());

    expect(await screen.findByText(txt(te.field.required))).toBeTruthy();
    expect(requestPasswordResetAction).not.toHaveBeenCalled();
  });

  it('un double clic n’envoie qu’une seule demande (verrou posé de façon synchrone)', async () => {
    let release: (value: unknown) => void = () => undefined;
    requestPasswordResetAction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const user = userEvent.setup();
    renderForm();

    await user.type(emailField(), EMAIL);
    const button = submitButton();
    await user.dblClick(button);

    expect(requestPasswordResetAction).toHaveBeenCalledOnce();
    await act(async () => release({ ok: true, data: { status: 'sent' } }));
  });

  it('connexion perdue : message clair, la saisie est conservée, un nouvel essai est possible', async () => {
    requestPasswordResetAction.mockRejectedValueOnce(new Error('réseau'));
    requestPasswordResetAction.mockResolvedValueOnce({ ok: true, data: { status: 'sent' } });
    const user = userEvent.setup();
    renderForm();

    await user.type(emailField(), EMAIL);
    await user.click(submitButton());
    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect(emailField().value).toBe(EMAIL);

    await user.click(submitButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/reset-password'));
  });

  it('trop de tentatives : le temps d’attente s’affiche (secondes, puis minutes)', async () => {
    requestPasswordResetAction.mockResolvedValueOnce({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 42 },
    });
    const user = userEvent.setup();
    renderForm();

    await user.type(emailField(), EMAIL);
    await user.click(submitButton());
    expect(
      await screen.findByText(txt(te.form.rateLimitedSeconds.replace('{seconds}', '42'))),
    ).toBeTruthy();

    requestPasswordResetAction.mockResolvedValueOnce({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_2', retryAfterSeconds: 1800 },
    });
    await user.click(submitButton());
    expect(
      await screen.findByText(txt(te.form.rateLimitedMinutes.replace('{minutes}', '30'))),
    ).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('erreur inattendue : message générique avec la référence, sans détail', async () => {
    requestPasswordResetAction.mockResolvedValue({
      ok: false,
      error: { code: 'INTERNAL', errorId: 'err_abc123' },
    });
    const user = userEvent.setup();
    renderForm();

    await user.type(emailField(), EMAIL);
    await user.click(submitButton());

    expect(await screen.findByText(txt(te.form.generic), { exact: false })).toBeTruthy();
    expect(
      screen.getByText(txt(te.form.reference.replace('{errorId}', 'err_abc123'))),
    ).toBeTruthy();
  });
});

describe('ForgotPasswordForm : défi anti-robot (après des demandes répétées)', () => {
  async function askForChallenge(user: ReturnType<typeof userEvent.setup>) {
    requestPasswordResetAction.mockResolvedValueOnce({
      ok: true,
      data: { status: 'challenge_required', siteKey: SITE_KEY },
    });
    await user.type(emailField(), EMAIL);
    await user.click(submitButton());
    await waitFor(() => expect(turnstileRender).toHaveBeenCalledOnce());
  }

  it('quand le serveur exige le défi : message, widget créé avec la clé reçue et la langue de la page, bouton inactif', async () => {
    const user = userEvent.setup();
    renderForm();

    await askForChallenge(user);

    expect(screen.getByText(txt(t.challenge.intro))).toBeTruthy();
    expect(turnstileRender.mock.calls[0]?.[1]).toMatchObject({ sitekey: SITE_KEY, language: 'fr' });
    expect((submitButton() as HTMLButtonElement).disabled).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it('la clé du widget est transmise par le serveur, jamais écrite dans la page : sans défi, aucune clé n’apparaît', () => {
    const { container } = renderForm();

    expect(container.innerHTML).not.toContain(SITE_KEY);
  });

  it('un défi réussi renvoie la demande TOUT SEUL avec le jeton, puis ouvre la page de saisie du code', async () => {
    const user = userEvent.setup();
    renderForm();
    await askForChallenge(user);
    requestPasswordResetAction.mockResolvedValueOnce({ ok: true, data: { status: 'sent' } });

    await act(async () => widgetOptions?.callback('jeton-essai'));

    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith('/reset-password'));
    expect(requestPasswordResetAction).toHaveBeenLastCalledWith({
      email: EMAIL,
      website: '',
      captchaToken: 'jeton-essai',
    });
    expect(requestPasswordResetAction).toHaveBeenCalledTimes(2);
  });

  it('un jeton refusé : message d’échec, nouveau widget (nouveau défi), ancien jeton oublié, bouton de nouveau inactif', async () => {
    const user = userEvent.setup();
    renderForm();
    await askForChallenge(user);
    requestPasswordResetAction.mockResolvedValueOnce({
      ok: true,
      data: { status: 'challenge_failed', siteKey: SITE_KEY },
    });

    await act(async () => widgetOptions?.callback('jeton-faux'));

    expect(await screen.findByText(txt(t.challenge.failed))).toBeTruthy();
    await waitFor(() => expect(turnstileRender).toHaveBeenCalledTimes(2));
    expect((submitButton() as HTMLButtonElement).disabled).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it('une fois le jeton obtenu, le bouton redevient actif (nouvel essai manuel possible si le renvoi automatique a échoué)', async () => {
    const user = userEvent.setup();
    renderForm();
    await askForChallenge(user);
    requestPasswordResetAction.mockRejectedValueOnce(new Error('réseau'));

    await act(async () => widgetOptions?.callback('jeton-essai'));

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    await waitFor(() => expect((submitButton() as HTMLButtonElement).disabled).toBe(false));

    requestPasswordResetAction.mockResolvedValueOnce({ ok: true, data: { status: 'sent' } });
    await user.click(submitButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith('/reset-password'));
    expect(requestPasswordResetAction).toHaveBeenLastCalledWith({
      email: EMAIL,
      website: '',
      captchaToken: 'jeton-essai',
    });
  });

  it('n’a aucune violation d’accessibilité avec le défi affiché', async () => {
    const user = userEvent.setup();
    const { container } = renderForm();
    await askForChallenge(user);

    await expectNoA11yViolations(container);
  });
});
