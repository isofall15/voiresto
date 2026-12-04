// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';
import { SignOutButton } from '../components/SignOutButton';

// Prompt 25 : ce que le navigateur a gardé des consultations est effacé à la déconnexion, et seulement si elle réussit.
const { signOutAction, hardNavigate, purgeLocalData } = vi.hoisted(() => ({
  signOutAction: vi.fn(),
  hardNavigate: vi.fn(),
  purgeLocalData: vi.fn(),
}));

vi.mock('../actions/sign-out', () => ({ signOutAction }));
vi.mock('@/lib/utils/hard-navigate', () => ({ hardNavigate }));
vi.mock('@/features/offline/services/purge', () => ({ purgeLocalData }));

const renderButton = () =>
  render(
    <NextIntlClientProvider locale="fr" messages={{ auth: { signOut: fr.auth.signOut, errors: fr.auth.errors } }}>
      <SignOutButton locale="fr" />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  signOutAction.mockReset();
  hardNavigate.mockReset();
  purgeLocalData.mockReset();
});
afterEach(cleanup);

describe('déconnexion et données gardées dans le navigateur', () => {
  it('déconnexion réussie : la purge est faite AVANT de quitter la page', async () => {
    const order: string[] = [];
    signOutAction.mockResolvedValue({ ok: true, data: { status: 'signed_out' } });
    purgeLocalData.mockImplementation(async () => void order.push('purge'));
    hardNavigate.mockImplementation(() => order.push('navigation'));
    renderButton();

    await userEvent.setup().click(screen.getByRole('button', { name: fr.auth.signOut.label }));
    await waitFor(() => expect(order).toEqual(['purge', 'navigation']));
  });

  it('déconnexion qui échoue : rien n’est effacé', async () => {
    signOutAction.mockRejectedValue(new Error('réseau'));
    renderButton();

    await userEvent.setup().click(screen.getByRole('button', { name: fr.auth.signOut.label }));
    await waitFor(() => expect(signOutAction).toHaveBeenCalled());
    expect(purgeLocalData).not.toHaveBeenCalled();
  });
});
