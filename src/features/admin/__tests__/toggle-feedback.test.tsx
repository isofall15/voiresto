// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';

// Ouvrir ou fermer (langue, pays) : le message de réussite reste à l'écran quand la page, relue, apporte le nouvel état.
// Un message qui disparaît aussitôt laisse croire que rien ne s'est passé.
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../languages/actions/set-language', () => ({
  setLanguageAction: vi.fn(async () => ({ ok: true, data: { outcome: 'done' } })),
}));
vi.mock('../geography/actions/update-country', () => ({
  setCountryStatusAction: vi.fn(async () => ({ ok: true, data: { outcome: 'done' } })),
}));

const { LanguageToggle } = await import('../languages/components/LanguageToggle');
const { CountryStatus } = await import('../geography/components/CountryStatus');

beforeAll(() => {
  // jsdom n'implémente pas la fenêtre modale.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(cleanup);

/** Testing Library remplace les espaces insécables du texte affiché : le texte cherché doit faire de même. */
const shown = (value: string) => value.replace(/\s+/g, ' ');

const wrap = (node: React.ReactNode) => (
  <NextIntlClientProvider locale="fr" messages={{ admin: fr.admin, auth: { errors: fr.auth.errors }, errors: fr.errors }}>
    {node}
  </NextIntlClientProvider>
);

async function confirm(button: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: button }));
  await user.click(await screen.findByRole('button', { name: shown(fr.admin.user.confirm) }));
}

describe('le message reste après la relecture de la page', () => {
  it('langue désactivée', async () => {
    const view = render(wrap(<LanguageToggle locale="pt" enabled />));
    await confirm(shown(fr.admin.languages.disable));
    expect(await screen.findByText(shown(fr.admin.languages.saved))).toBeDefined();

    view.rerender(wrap(<LanguageToggle locale="pt" enabled={false} />));

    expect(screen.getByRole('button', { name: shown(fr.admin.languages.enable) })).toBeDefined();
    expect(screen.queryByText(shown(fr.admin.languages.saved))).not.toBeNull();
  });

  it('pays fermé', async () => {
    const view = render(wrap(<CountryStatus countryId="id" name="Sénégal" active />));
    await confirm(shown(fr.admin.geography.closeCountry));
    expect(await screen.findByText(shown(fr.admin.geography.saved))).toBeDefined();

    view.rerender(wrap(<CountryStatus countryId="id" name="Sénégal" active={false} />));

    expect(screen.getByRole('button', { name: shown(fr.admin.geography.openCountry) })).toBeDefined();
    expect(screen.queryByText(shown(fr.admin.geography.saved))).not.toBeNull();
  });
});
