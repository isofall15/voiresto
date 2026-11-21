// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import type { Locale } from '@/i18n/config';
import fr from '@/messages/fr.json';
import { ProfileForm } from '../components/ProfileForm';
import type { DialOption } from '../services/split-phone';

const { updateProfileAction, refresh } = vi.hoisted(() => ({
  updateProfileAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../actions/update-profile', () => ({ updateProfileAction }));

const t = fr.profile;
const te = fr.auth.errors;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

const options: DialOption[] = [
  { iso2: 'FR', dialCode: '33', label: 'France (+33)' },
  { iso2: 'SN', dialCode: '221', label: 'Sénégal (+221)' },
];

const initial: {
  fullName: string;
  email: string;
  phone: string | null;
  preferredLocale: Locale;
} = {
  fullName: 'Awa Diop',
  email: 'awa@exemple.test',
  phone: '+221771234567',
  preferredLocale: 'fr',
};

beforeEach(() => {
  updateProfileAction.mockReset();
  refresh.mockReset();
});
afterEach(cleanup);

function renderForm(
  override: Partial<typeof initial> = {},
  dialOptions: readonly DialOption[] = options,
) {
  return render(
    <NextIntlClientProvider locale="fr" messages={{ profile: fr.profile, auth: { errors: te } }}>
      <ProfileForm initial={{ ...initial, ...override }} dialOptions={dialOptions} />
    </NextIntlClientProvider>,
  );
}

const field = (label: string) => screen.getByLabelText(label, { exact: true });
const saveButton = () => screen.getByRole('button', { name: t.submit });
const phoneField = () => field(t.phone.label) as HTMLInputElement;
const dialList = () => screen.getByRole('combobox', { name: t.phone.dialLabel }) as HTMLSelectElement;

describe('ProfileForm : consultation', () => {
  it('affiche le profil actuel : nom, adresse e-mail (non modifiable), pays et numéro, langue', () => {
    renderForm();

    expect((field(t.fullName.label) as HTMLInputElement).value).toBe('Awa Diop');
    const email = field(t.email.label) as HTMLInputElement;
    expect(email.value).toBe('awa@exemple.test');
    expect(email.readOnly).toBe(true);
    expect(dialList().value).toBe('SN');
    expect(phoneField().value).toBe('771234567');
    expect((field(t.preferredLocale.label) as HTMLSelectElement).value).toBe('fr');
  });

  it('propose les cinq langues, chacune dans sa propre langue', () => {
    renderForm();

    const list = field(t.preferredLocale.label);
    expect(within(list).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Français',
      'English',
      'Español',
      'Português',
      'العربية',
    ]);
  });

  it('sans téléphone enregistré : pays et numéro vides', () => {
    renderForm({ phone: null });

    expect(dialList().value).toBe('');
    expect(phoneField().value).toBe('');
  });

  it('sans liste de pays : le numéro complet est dans le champ libre', () => {
    renderForm({}, []);

    expect(phoneField().value).toBe('+221771234567');
    expect(screen.queryByRole('combobox', { name: t.phone.dialLabel })).toBeNull();
  });

  it('n’a aucune violation d’accessibilité', async () => {
    const { container } = renderForm();

    await expectNoA11yViolations(container);
  });
});

describe('ProfileForm : modification', () => {
  it('envoie nom, numéro complet (« + », indicatif, numéro) et langue ; confirme et relit les données du serveur', async () => {
    updateProfileAction.mockResolvedValue({ ok: true, data: { userId: 'u1' } });
    const user = userEvent.setup();
    renderForm();

    await user.clear(field(t.fullName.label));
    await user.type(field(t.fullName.label), 'Awa Fall');
    await user.selectOptions(dialList(), 'FR');
    await user.clear(phoneField());
    await user.type(phoneField(), '6 12 34 56 78');
    await user.selectOptions(field(t.preferredLocale.label), 'en');
    await user.click(saveButton());

    await waitFor(() => expect(screen.getByText(t.saved)).toBeTruthy());
    expect(updateProfileAction).toHaveBeenCalledWith({
      fullName: 'Awa Fall',
      phone: '+33612345678',
      preferredLocale: 'en',
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('numéro inchangé : le numéro enregistré est renvoyé tel quel', async () => {
    updateProfileAction.mockResolvedValue({ ok: true, data: { userId: 'u1' } });
    const user = userEvent.setup();
    renderForm();

    await user.click(saveButton());

    await waitFor(() => expect(updateProfileAction).toHaveBeenCalled());
    expect(updateProfileAction).toHaveBeenCalledWith({
      fullName: 'Awa Diop',
      phone: '+221771234567',
      preferredLocale: 'fr',
    });
  });

  it('numéro effacé : un numéro vide est envoyé (téléphone facultatif)', async () => {
    updateProfileAction.mockResolvedValue({ ok: true, data: { userId: 'u1' } });
    const user = userEvent.setup();
    renderForm();

    await user.clear(phoneField());
    await user.click(saveButton());

    await waitFor(() => expect(updateProfileAction).toHaveBeenCalled());
    expect(updateProfileAction).toHaveBeenCalledWith(expect.objectContaining({ phone: '' }));
  });

  it('modifier un champ après l’enregistrement retire la confirmation', async () => {
    updateProfileAction.mockResolvedValue({ ok: true, data: { userId: 'u1' } });
    const user = userEvent.setup();
    renderForm();

    await user.click(saveButton());
    await screen.findByText(t.saved);
    await user.type(field(t.fullName.label), 'x');

    expect(screen.queryByText(t.saved)).toBeNull();
  });

  it('double clic : un seul envoi', async () => {
    let finish: (value: unknown) => void = () => undefined;
    updateProfileAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderForm();

    await user.dblClick(saveButton());

    expect(updateProfileAction).toHaveBeenCalledTimes(1);
    finish({ ok: true, data: { userId: 'u1' } });
    await screen.findByText(t.saved);
  });
});

describe('ProfileForm : validation', () => {
  it('nom vide : signalé, focus sur le champ, rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.clear(field(t.fullName.label));
    await user.click(saveButton());

    expect(screen.getByText(txt(te.field.required))).toBeTruthy();
    expect(document.activeElement).toBe(field(t.fullName.label));
    expect(updateProfileAction).not.toHaveBeenCalled();
  });

  it('numéro invalide : message précis, rien n’est envoyé', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.clear(phoneField());
    await user.type(phoneField(), '12');
    await user.click(saveButton());

    expect(screen.getByText(txt(te.field.phoneInvalid))).toBeTruthy();
    expect(updateProfileAction).not.toHaveBeenCalled();
  });

  it('numéro national sans pays choisi : demande de choisir le pays', async () => {
    const user = userEvent.setup();
    renderForm({ phone: null });

    await user.type(phoneField(), '771234567');
    await user.click(saveButton());

    expect(screen.getByText(txt(te.field.phoneDialRequired))).toBeTruthy();
    expect(updateProfileAction).not.toHaveBeenCalled();
  });

  it('erreur de champ renvoyée par le serveur : affichée sur le champ, jusqu’à sa modification', async () => {
    updateProfileAction.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION', errorId: 'err_1', fieldErrors: { fullName: ['invalid_characters'] } },
    });
    const user = userEvent.setup();
    renderForm();

    await user.click(saveButton());

    expect(await screen.findByText(txt(te.field.fullNameInvalid))).toBeTruthy();
    expect(screen.getByText(txt(te.form.fixErrors))).toBeTruthy();

    await user.type(field(t.fullName.label), 'a');
    expect(screen.queryByText(txt(te.field.fullNameInvalid))).toBeNull();
  });
});

describe('ProfileForm : erreurs', () => {
  it('connexion perdue : message clair, saisie conservée, nouvel essai possible', async () => {
    updateProfileAction.mockRejectedValueOnce(new Error('réseau coupé'));
    updateProfileAction.mockResolvedValueOnce({ ok: true, data: { userId: 'u1' } });
    const user = userEvent.setup();
    renderForm();

    await user.clear(field(t.fullName.label));
    await user.type(field(t.fullName.label), 'Awa Fall');
    await user.click(saveButton());

    expect(await screen.findByText(txt(te.form.offline))).toBeTruthy();
    expect((field(t.fullName.label) as HTMLInputElement).value).toBe('Awa Fall');

    await user.click(saveButton());
    expect(await screen.findByText(t.saved)).toBeTruthy();
  });

  it('erreur inattendue : message générique avec la référence, jamais de détail', async () => {
    updateProfileAction.mockResolvedValue({ ok: false, error: { code: 'INTERNAL', errorId: 'err_9z' } });
    const user = userEvent.setup();
    renderForm();

    await user.click(saveButton());

    expect(await screen.findByText(txt(te.form.generic))).toBeTruthy();
    expect(screen.getByText(txt(te.form.reference.replace('{errorId}', 'err_9z')))).toBeTruthy();
    expect(screen.queryByText(t.saved)).toBeNull();
  });

  it('trop de modifications : le délai d’attente est indiqué', async () => {
    updateProfileAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_1', retryAfterSeconds: 30 },
    });
    const user = userEvent.setup();
    renderForm();

    await user.click(saveButton());

    expect(await screen.findByText(txt(te.form.rateLimitedSeconds.replace('{seconds}', '30')))).toBeTruthy();
  });
});
