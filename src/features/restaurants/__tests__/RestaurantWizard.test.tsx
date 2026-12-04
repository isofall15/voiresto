// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { RestaurantFormValues } from '../types/restaurant';

const { createRestaurantAction, updateRestaurantAction, saveRestaurantDraftAction, deleteRestaurantDraftAction, push } =
  vi.hoisted(() => ({
    createRestaurantAction: vi.fn(),
    updateRestaurantAction: vi.fn(),
    saveRestaurantDraftAction: vi.fn(),
    deleteRestaurantDraftAction: vi.fn(),
    push: vi.fn(),
  }));

vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock('../actions/create-restaurant', () => ({ createRestaurantAction }));
vi.mock('../actions/update-restaurant', () => ({ updateRestaurantAction }));
vi.mock('../actions/restaurant-draft', () => ({ saveRestaurantDraftAction, deleteRestaurantDraftAction }));

// La cascade géographique a ses propres tests : ici, un double qui rend la valeur de départ et permet de « choisir un lieu ».
vi.mock('@/features/geography/components/GeoSelect', () => ({
  GeoSelect: ({
    onChange,
    initialValue,
    errors,
  }: {
    onChange: (value: { countryId: string; unitIds: string[]; manualLocality: string }, state: { complete: boolean; loading: boolean }) => void;
    initialValue?: { countryId?: string; unitIds?: string[] };
    errors?: Record<string, string>;
  }) => (
    <div>
      <p data-testid="geo-initial">{`${initialValue?.countryId ?? ''}|${(initialValue?.unitIds ?? []).join(',')}`}</p>
      <p data-testid="geo-errors">{JSON.stringify(errors ?? {})}</p>
      <button
        type="button"
        onClick={() => onChange({ countryId: 'c1', unitIds: ['u1', 'u2'], manualLocality: '' }, { complete: true, loading: false })}
      >
        choisir le lieu
      </button>
    </div>
  ),
}));

const { RestaurantWizard } = await import('../components/RestaurantWizard');

const t = fr.manageRestaurants.wizard;
const te = fr.manageRestaurants.errors;
const txt = (text: string) => text.replace(/ /g, ' ');

const countries = [{ id: 'c1', iso2: 'SN', name: 'Sénégal' }];
const dialOptions = [{ iso2: 'SN', dialCode: '221', label: 'Sénégal (+221)' }];

function renderWizard(mode: Parameters<typeof RestaurantWizard>[0]['mode'] = { kind: 'create', draft: null }) {
  return render(
    <NextIntlClientProvider
      locale="fr"
      messages={{ manageRestaurants: fr.manageRestaurants, geography: fr.geography, auth: { errors: fr.auth.errors } }}
    >
      <RestaurantWizard locale="fr" countries={countries} dialOptions={dialOptions} mode={mode} />
    </NextIntlClientProvider>,
  );
}

const user = () => userEvent.setup();
const progress = (current: number) => screen.getAllByText(txt(`Étape ${current} sur 4`))[0];

async function fillIdentity(u: ReturnType<typeof user>) {
  await u.type(screen.getByLabelText(new RegExp(t.name.label)), 'Chez Awa');
  await u.click(screen.getByRole('button', { name: t.next }));
}

async function fillContact(u: ReturnType<typeof user>) {
  await u.selectOptions(screen.getByLabelText(t.phone.dialLabel), 'SN');
  await u.type(screen.getByLabelText(new RegExp(t.phone.label)), '77 123 45 67');
  await u.click(screen.getByRole('button', { name: t.next }));
}

async function fillPlace(u: ReturnType<typeof user>) {
  await u.click(screen.getByRole('button', { name: 'choisir le lieu' }));
  await u.type(screen.getByLabelText(new RegExp(t.neighborhood.label)), 'Médina');
  await u.click(screen.getByRole('button', { name: t.next }));
}

beforeEach(() => {
  createRestaurantAction.mockReset().mockResolvedValue({ ok: true, data: { restaurantId: 'r-new', warnings: [] } });
  updateRestaurantAction.mockReset().mockResolvedValue({ ok: true, data: { restaurantId: 'r-1', warnings: [] } });
  saveRestaurantDraftAction.mockReset().mockResolvedValue({ ok: true, data: { saved: true } });
  deleteRestaurantDraftAction.mockReset().mockResolvedValue({ ok: true, data: { deleted: true } });
  push.mockReset();
});
afterEach(cleanup);

describe('RestaurantWizard : parcours en quatre étapes', () => {
  it('commence à l’étape 1, avec un indicateur de progression et peu de texte', async () => {
    const { container } = renderWizard();

    expect(progress(1)).toBeTruthy();
    expect(screen.getByRole('heading', { name: t.steps.identity })).toBeTruthy();
    expect(screen.getByLabelText(new RegExp(t.name.label))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.back })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('étape 1 : un nom est obligatoire, la description est facultative', async () => {
    const u = user();
    renderWizard();

    await u.click(screen.getByRole('button', { name: t.next }));

    expect(screen.getByText(txt(te.required))).toBeTruthy();
    expect(progress(1)).toBeTruthy();
    expect(saveRestaurantDraftAction).not.toHaveBeenCalled();

    await u.type(screen.getByLabelText(new RegExp(t.name.label)), 'Chez Awa');
    await u.click(screen.getByRole('button', { name: t.next }));

    expect(progress(2)).toBeTruthy();
    expect(screen.getByRole('heading', { name: t.steps.contact })).toBeTruthy();
  });

  it('enregistre le brouillon à chaque étape (étape suivante et réponses déjà données)', async () => {
    const u = user();
    renderWizard();

    await fillIdentity(u);

    await waitFor(() => expect(saveRestaurantDraftAction).toHaveBeenCalledTimes(1));
    expect(saveRestaurantDraftAction).toHaveBeenCalledWith({
      step: 2,
      data: expect.objectContaining({ name: 'Chez Awa' }),
    });
  });

  it('étape 2 : le pays du numéro et le numéro sont obligatoires', async () => {
    const u = user();
    renderWizard();
    await fillIdentity(u);

    await u.click(screen.getByRole('button', { name: t.next }));
    expect(screen.getByText(txt(te.phoneDialRequired))).toBeTruthy();

    await u.selectOptions(screen.getByLabelText(t.phone.dialLabel), 'SN');
    await u.click(screen.getByRole('button', { name: t.next }));
    expect(screen.getByText(txt(te.required))).toBeTruthy();

    await u.type(screen.getByLabelText(new RegExp(t.phone.label)), '12');
    await u.click(screen.getByRole('button', { name: t.next }));
    expect(screen.getByText(txt(te.phoneInvalid))).toBeTruthy();
    expect(progress(2)).toBeTruthy();
  });

  it('étape 3 : le lieu et le quartier sont obligatoires', async () => {
    const u = user();
    renderWizard();
    await fillIdentity(u);
    await fillContact(u);

    await u.click(screen.getByRole('button', { name: t.next }));
    expect(screen.getAllByText(txt(te.required)).length).toBeGreaterThan(0);
    expect(progress(3)).toBeTruthy();

    await fillPlace(u);
    expect(progress(4)).toBeTruthy();
  });

  it('enregistre un restaurant complet : charge utile exacte (indicatif, numéro, lieu, point), puis ouvre sa fiche', async () => {
    const u = user();
    renderWizard();
    await fillIdentity(u);
    await fillContact(u);
    await fillPlace(u);

    await u.type(screen.getByLabelText(new RegExp(fr.geography.point.latitude.label)), '14.6937');
    await u.type(screen.getByLabelText(new RegExp(fr.geography.point.longitude.label)), '-17.4441');
    await u.click(screen.getByRole('button', { name: t.save }));

    await waitFor(() => expect(createRestaurantAction).toHaveBeenCalledTimes(1));
    expect(createRestaurantAction).toHaveBeenCalledWith({
      name: 'Chez Awa',
      description: '',
      primaryLocale: 'fr',
      phoneCountryCode: '221',
      phoneNumber: '771234567',
      countryId: 'c1',
      unitIds: ['u1', 'u2'],
      manualLocality: '',
      neighborhood: 'Médina',
      latitude: 14.6937,
      longitude: -17.4441,
    });
    // Aucun champ de statut, de propriétaire ou de visibilité n'est envoyé.
    const payload = createRestaurantAction.mock.calls[0]?.[0] as Record<string, unknown>;
    for (const reserved of ['status', 'ownerId', 'owner_id', 'isPubliclyVisible', 'slug']) {
      expect(payload).not.toHaveProperty(reserved);
    }
    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard/restaurants/r-new'));
  });

  it('un double clic sur « Enregistrer » n’envoie qu’une seule fois', async () => {
    const u = user();
    createRestaurantAction.mockImplementation(() => new Promise(() => undefined));
    renderWizard();
    await fillIdentity(u);
    await fillContact(u);
    await fillPlace(u);
    await u.type(screen.getByLabelText(new RegExp(fr.geography.point.latitude.label)), '14.6937');
    await u.type(screen.getByLabelText(new RegExp(fr.geography.point.longitude.label)), '-17.4441');

    await u.dblClick(screen.getByRole('button', { name: t.save }));

    expect(createRestaurantAction).toHaveBeenCalledTimes(1);
  });

  it('une erreur du serveur sur un champ ramène à l’étape de ce champ, avec son message', async () => {
    const u = user();
    createRestaurantAction.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION', errorId: 'e1', fieldErrors: { phoneNumber: ['total_length'] } },
    });
    renderWizard();
    await fillIdentity(u);
    await fillContact(u);
    await fillPlace(u);
    await u.type(screen.getByLabelText(new RegExp(fr.geography.point.latitude.label)), '14.6937');
    await u.type(screen.getByLabelText(new RegExp(fr.geography.point.longitude.label)), '-17.4441');

    await u.click(screen.getByRole('button', { name: t.save }));

    await waitFor(() => expect(progress(2)).toBeTruthy());
    expect(screen.getByText(txt(te.phoneInvalid))).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('étape 4 : un point GPS invalide est refusé avant l’envoi', async () => {
    const u = user();
    renderWizard();
    await fillIdentity(u);
    await fillContact(u);
    await fillPlace(u);

    await u.type(screen.getByLabelText(new RegExp(fr.geography.point.latitude.label)), '99');
    await u.type(screen.getByLabelText(new RegExp(fr.geography.point.longitude.label)), '-17.4441');
    await u.click(screen.getByRole('button', { name: t.save }));

    expect(createRestaurantAction).not.toHaveBeenCalled();
  });

  it('le bouton « Retour » revient à l’étape précédente en gardant les réponses', async () => {
    const u = user();
    renderWizard();
    await fillIdentity(u);

    await u.click(screen.getByRole('button', { name: t.back }));

    expect(progress(1)).toBeTruthy();
    expect((screen.getByLabelText(new RegExp(t.name.label)) as HTMLInputElement).value).toBe('Chez Awa');
  });
});

describe('RestaurantWizard : brouillon', () => {
  const draftValues: RestaurantFormValues = {
    name: 'Chez Awa',
    description: '',
    phoneCountry: 'SN',
    phoneNumber: '771234567',
    countryId: 'c1',
    unitIds: ['u1'],
    manualLocality: '',
    neighborhood: '',
    latitude: '',
    longitude: '',
  };

  it('reprend le brouillon : étape, réponses et lieu choisis, avec un message', () => {
    renderWizard({ kind: 'create', draft: { step: 3, values: draftValues } });

    expect(screen.getByText(txt(t.draftResumed))).toBeTruthy();
    expect(progress(3)).toBeTruthy();
    expect(screen.getByTestId('geo-initial').textContent).toBe('c1|u1');
  });

  it('« Recommencer » efface le brouillon et repart de l’étape 1', async () => {
    const u = user();
    renderWizard({ kind: 'create', draft: { step: 3, values: draftValues } });

    await u.click(screen.getByRole('button', { name: t.restart }));

    await waitFor(() => expect(deleteRestaurantDraftAction).toHaveBeenCalledTimes(1));
    expect(progress(1)).toBeTruthy();
    expect((screen.getByLabelText(new RegExp(t.name.label)) as HTMLInputElement).value).toBe('');
    expect(screen.queryByText(txt(t.draftResumed))).toBeNull();
  });
});

describe('RestaurantWizard : modification', () => {
  const initial: RestaurantFormValues = {
    name: 'Chez Awa',
    description: 'Cuisine locale',
    phoneCountry: 'SN',
    phoneNumber: '771234567',
    countryId: 'c1',
    unitIds: ['u1', 'u2'],
    manualLocality: '',
    neighborhood: 'Médina',
    latitude: '14.6937',
    longitude: '-17.4441',
  };

  it('chaque étape est accessible directement et ne crée aucun brouillon', async () => {
    const u = user();
    renderWizard({ kind: 'edit', restaurantId: 'r-1', initial });

    await u.click(screen.getByRole('button', { name: t.steps.position }));

    expect(progress(4)).toBeTruthy();
    expect((screen.getByLabelText(new RegExp(fr.geography.point.latitude.label)) as HTMLInputElement).value).toBe('14.6937');
    expect(saveRestaurantDraftAction).not.toHaveBeenCalled();
    expect(screen.queryByText(txt(t.draftResumed))).toBeNull();
  });

  it('enregistre avec l’identifiant du restaurant et les mêmes validations', async () => {
    const u = user();
    renderWizard({ kind: 'edit', restaurantId: 'r-1', initial });
    await u.click(screen.getByRole('button', { name: t.steps.place }));
    // Le lieu doit être redit à la cascade (double) pour que l'état « complet » soit connu.
    await u.click(screen.getByRole('button', { name: 'choisir le lieu' }));
    await u.click(screen.getByRole('button', { name: t.steps.position }));

    await u.click(screen.getByRole('button', { name: t.save }));

    await waitFor(() => expect(updateRestaurantAction).toHaveBeenCalledTimes(1));
    expect(updateRestaurantAction).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: 'r-1', name: 'Chez Awa', phoneCountryCode: '221', phoneNumber: '771234567' }),
    );
    expect(createRestaurantAction).not.toHaveBeenCalled();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard/restaurants/r-1'));
  });
});

describe('RestaurantWizard : langue des textes (prompt 23)', () => {
  const description = () => screen.getByLabelText(t.description.label, { exact: false }) as HTMLTextAreaElement;
  const textLanguage = () => screen.getByLabelText(new RegExp(t.textLanguage.label)) as HTMLSelectElement;

  it('propose la langue des écrans, chaque langue nommée dans sa propre langue', () => {
    renderWizard();

    expect(textLanguage().value).toBe('fr');
    expect([...textLanguage().options].map((option) => option.textContent)).toEqual([
      'Français',
      'English',
      'Español',
      'Português',
      'العربية',
    ]);
    expect(description().getAttribute('lang')).toBe('fr');
    expect(description().getAttribute('dir')).toBe('ltr');
  });

  it('en arabe, la description s’écrit de droite à gauche et la langue est enregistrée', async () => {
    const u = user();
    renderWizard();

    await u.selectOptions(textLanguage(), 'ar');
    expect(description().getAttribute('lang')).toBe('ar');
    expect(description().getAttribute('dir')).toBe('rtl');

    await fillIdentity(u);
    await waitFor(() => expect(saveRestaurantDraftAction).toHaveBeenCalledTimes(1));
    expect(saveRestaurantDraftAction).toHaveBeenCalledWith({
      step: 2,
      data: expect.objectContaining({ primaryLocale: 'ar' }),
    });
  });
});
