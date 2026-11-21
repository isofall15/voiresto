// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { SignOutButton } from '../components/SignOutButton';

const { signOutAction, hardNavigate } = vi.hoisted(() => ({
  signOutAction: vi.fn(),
  hardNavigate: vi.fn(),
}));

vi.mock('../actions/sign-out', () => ({ signOutAction }));
vi.mock('@/lib/utils/hard-navigate', () => ({ hardNavigate }));

const t = fr.auth.signOut;
const te = fr.auth.errors;
const txt = (text: string) => text.replace(/ /g, ' ');

beforeEach(() => {
  signOutAction.mockReset();
  hardNavigate.mockReset();
});
afterEach(cleanup);

function renderButton(locale: 'fr' | 'en' = 'fr') {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ auth: { signOut: fr.auth.signOut, errors: fr.auth.errors } }}
    >
      <SignOutButton locale={locale} />
    </NextIntlClientProvider>,
  );
}

const button = () => screen.getByRole('button', { name: t.label });

describe('SignOutButton', () => {
  it('affiche un bouton « Se déconnecter » accessible', async () => {
    const { container } = renderButton();

    expect(button()).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it('déconnexion : appelle l’action serveur puis ouvre la connexion par une navigation COMPLÈTE', async () => {
    signOutAction.mockResolvedValue({ ok: true, data: { status: 'signed_out' } });
    const user = userEvent.setup();
    renderButton();

    await user.click(button());

    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/fr/login'));
    expect(signOutAction).toHaveBeenCalledWith({});
  });

  it('la page de connexion s’ouvre dans la langue de la page', async () => {
    signOutAction.mockResolvedValue({ ok: true, data: { status: 'signed_out' } });
    const user = userEvent.setup();
    renderButton('en');

    await user.click(screen.getByRole('button', { name: t.label }));

    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/en/login'));
  });

  it('double clic : une seule déconnexion', async () => {
    let finish: (value: unknown) => void = () => undefined;
    signOutAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderButton();

    await user.dblClick(button());

    expect(signOutAction).toHaveBeenCalledTimes(1);
    finish({ ok: true, data: { status: 'signed_out' } });
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledTimes(1));
  });

  it('connexion perdue : message clair, nouvel essai possible, aucune navigation', async () => {
    signOutAction.mockRejectedValueOnce(new Error('réseau coupé'));
    signOutAction.mockResolvedValueOnce({ ok: true, data: { status: 'signed_out' } });
    const user = userEvent.setup();
    renderButton();

    await user.click(button());
    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect(hardNavigate).not.toHaveBeenCalled();

    await user.click(button());
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/fr/login'));
  });

  it('erreur du serveur : message générique avec la référence', async () => {
    signOutAction.mockResolvedValue({ ok: false, error: { code: 'INTERNAL', errorId: 'err_zz9' } });
    const user = userEvent.setup();
    renderButton();

    await user.click(button());

    expect(await screen.findByText(txt(te.form.reference.replace('{errorId}', 'err_zz9')))).toBeTruthy();
    expect(hardNavigate).not.toHaveBeenCalled();
  });
});
