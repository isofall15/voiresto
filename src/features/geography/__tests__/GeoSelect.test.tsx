// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import {
  GeoSelect,
  type GeoSelectProps,
  type GeoSelectValue,
  type GeoSelectState,
} from '../components/GeoSelect';
import type { GeoFetcher } from '../services/geo-client';
import type { GeoCountry, GeoLevel, GeoOption } from '../types/geography';

const t = fr.geography.select;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

const SN = 'c-sn';
const CI = 'c-ci';
const countries: GeoCountry[] = [
  { id: SN, iso2: 'SN', name: 'Sénégal' },
  { id: CI, iso2: 'CI', name: 'Côte d’Ivoire' },
];

// Sénégal : région, département et arrondissement officiels ; commune et village déclarés mais sans donnée.
const snLevels: GeoLevel[] = [
  {
    id: 'l-region',
    depth: 1,
    code: 'region',
    label: 'Région',
    hierarchyLevel: 'region',
    isRequired: true,
  },
  {
    id: 'l-dept',
    depth: 2,
    code: 'departement',
    label: 'Département',
    hierarchyLevel: 'department',
    isRequired: true,
  },
  {
    id: 'l-arr',
    depth: 3,
    code: 'arrondissement',
    label: 'Arrondissement',
    hierarchyLevel: 'arrondissement',
    isRequired: false,
  },
  {
    id: 'l-loc',
    depth: 4,
    code: 'localite',
    label: 'Ville ou village',
    hierarchyLevel: 'locality',
    isRequired: false,
  },
];
// Côte d'Ivoire : un seul niveau obligatoire, SANS aucune donnée chargée.
const ciLevels: GeoLevel[] = [
  {
    id: 'k-district',
    depth: 1,
    code: 'district',
    label: '',
    hierarchyLevel: 'region',
    isRequired: true,
  },
];

const option = (id: string, name: string, levelId: string): GeoOption => ({ id, name, levelId });
const tree: Record<string, GeoOption[]> = {
  [`${SN}|`]: [option('r-dakar', 'Dakar', 'l-region'), option('r-thies', 'Thiès', 'l-region')],
  [`${SN}|r-dakar`]: [option('d-dakar', 'Dakar', 'l-dept'), option('d-pikine', 'Pikine', 'l-dept')],
  [`${SN}|r-thies`]: [option('d-thies', 'Thiès', 'l-dept')],
  [`${SN}|d-dakar`]: [
    option('a-almadies', 'Almadies', 'l-arr'),
    option('a-grand', 'Grand Dakar', 'l-arr'),
  ],
  [`${SN}|d-pikine`]: [option('a-pikine', 'Pikine Dagoudane', 'l-arr')],
  // Le département de Thiès n'a aucun arrondissement dans l'essai : le niveau est SAUTÉ, rien n'est affiché.
  [`${SN}|d-thies`]: [],
  [`${CI}|`]: [],
};

function makeFetcher(overrides: Partial<GeoFetcher> = {}) {
  const calls: string[] = [];
  const fetcher: GeoFetcher = {
    levels: vi.fn(async (countryId) => {
      calls.push(`levels:${countryId}`);
      return countryId === SN ? snLevels : ciLevels;
    }),
    children: vi.fn(async (countryId, parentId) => {
      calls.push(`children:${countryId}:${parentId ?? 'racine'}`);
      return tree[`${countryId}|${parentId ?? ''}`] ?? [];
    }),
    ...overrides,
  };
  return { fetcher, calls };
}

let changes: { value: GeoSelectValue; state: GeoSelectState }[];

function renderSelect(props: Partial<GeoSelectProps> = {}) {
  const { fetcher } = makeFetcher();
  return render(
    <NextIntlClientProvider locale="fr" messages={{ geography: fr.geography }}>
      <GeoSelect
        locale="fr"
        countries={countries}
        fetcher={fetcher}
        onChange={(value, state) => changes.push({ value, state })}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  changes = [];
});
afterEach(cleanup);

const select = (name: string) =>
  screen.getByRole('combobox', { name: new RegExp(`^${name}`) }) as HTMLSelectElement;
const queryRoles = () =>
  screen.queryAllByRole('combobox').map((element) => element.getAttribute('id'));
const optionNames = (element: HTMLElement) =>
  within(element)
    .getAllByRole('option')
    .map((o) => o.textContent);
const last = () => changes[changes.length - 1]!;

async function choose(label: string, value: string, user = userEvent.setup()) {
  await user.selectOptions(select(label), value);
}

describe('GeoSelect : la cascade filtre le niveau inférieur', () => {
  it('au départ, seule la liste des pays est affichée', () => {
    renderSelect();

    expect(queryRoles()).toEqual(['geo-country']);
    expect(optionNames(select('Pays'))).toEqual([
      t.country.placeholder,
      'Sénégal',
      'Côte d’Ivoire',
    ]);
  });

  it('un pays choisi charge ses régions, avec le nom LOCAL du niveau comme libellé', async () => {
    renderSelect();

    await choose('Pays', SN);

    expect(await screen.findByRole('combobox', { name: /^Région/ })).toBeTruthy();
    expect(optionNames(select('Région'))).toEqual([t.placeholder, 'Dakar', 'Thiès']);
  });

  it('une région choisie ne propose QUE ses départements, puis un département QUE ses arrondissements', async () => {
    const user = userEvent.setup();
    renderSelect();
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });

    await choose('Région', 'r-dakar', user);
    await screen.findByRole('combobox', { name: /^Département/ });
    expect(optionNames(select('Département'))).toEqual([t.placeholder, 'Dakar', 'Pikine']);
    expect(optionNames(select('Département'))).not.toContain('Thiès');

    await choose('Département', 'd-dakar', user);
    await screen.findByRole('combobox', { name: /^Arrondissement/ });
    expect(optionNames(select('Arrondissement'))).toEqual([
      t.placeholder,
      'Almadies',
      'Grand Dakar',
    ]);
  });

  it('chaque choix RÉINITIALISE les niveaux suivants : changer la région vide département et arrondissement', async () => {
    const user = userEvent.setup();
    renderSelect();
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });
    await choose('Région', 'r-dakar', user);
    await screen.findByRole('combobox', { name: /^Département/ });
    await choose('Département', 'd-dakar', user);
    await screen.findByRole('combobox', { name: /^Arrondissement/ });
    expect(last().value.unitIds).toEqual(['r-dakar', 'd-dakar']);

    await choose('Région', 'r-thies', user);

    await waitFor(() =>
      expect(optionNames(select('Département'))).toEqual([t.placeholder, 'Thiès']),
    );
    expect(screen.queryByRole('combobox', { name: /^Arrondissement/ })).toBeNull();
    expect(select('Département').value).toBe('');
    expect(last().value.unitIds).toEqual(['r-thies']);
  });

  it('remettre un choix à « Choisir » supprime les niveaux suivants', async () => {
    const user = userEvent.setup();
    renderSelect();
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });
    await choose('Région', 'r-dakar', user);
    await screen.findByRole('combobox', { name: /^Département/ });

    await choose('Région', '', user);

    expect(screen.queryByRole('combobox', { name: /^Département/ })).toBeNull();
    expect(last().value.unitIds).toEqual([]);
  });
});

describe('GeoSelect : niveaux masqués', () => {
  it('un niveau sans donnée sous le choix n’est PAS affiché (aucun niveau inexistant n’est imposé)', async () => {
    const user = userEvent.setup();
    renderSelect();
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });
    await choose('Région', 'r-thies', user);
    await screen.findByRole('combobox', { name: /^Département/ });

    await choose('Département', 'd-thies', user);

    await waitFor(() => expect(last().value.unitIds).toEqual(['r-thies', 'd-thies']));
    expect(screen.queryByRole('combobox', { name: /^Arrondissement/ })).toBeNull();
    // Ni la commune ni la ville ou le village (déclarés par le pays, mais sans donnée) n'apparaissent en liste.
    expect(queryRoles()).toEqual(['geo-country', 'geo-level-0', 'geo-level-1']);
    expect(screen.queryByRole('combobox', { name: /Ville ou village/ })).toBeNull();
  });

  it('un pays sans aucune donnée : aucune liste de niveau, seulement la saisie d’une localité', async () => {
    renderSelect();

    await choose('Pays', CI);

    expect(await screen.findByRole('button', { name: txt(t.manual.toggle) })).toBeTruthy();
    expect(queryRoles()).toEqual(['geo-country']);
  });

  it('un pays SANS AUCUN niveau ni donnée : le pays suffit, et la saisie d’une localité reste possible', async () => {
    const { fetcher } = makeFetcher({ levels: vi.fn(async () => []) });
    renderSelect({ fetcher });

    await choose('Pays', CI);

    expect(await screen.findByRole('button', { name: txt(t.manual.toggle) })).toBeTruthy();
    expect(queryRoles()).toEqual(['geo-country']);
    await waitFor(() => expect(last().state).toEqual({ complete: true, loading: false }));
  });

  it('un niveau obligatoire est signalé aux lecteurs d’écran, un niveau facultatif non', async () => {
    const user = userEvent.setup();
    renderSelect();
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });
    await choose('Région', 'r-dakar', user);
    await screen.findByRole('combobox', { name: /^Département/ });
    await choose('Département', 'd-dakar', user);
    await screen.findByRole('combobox', { name: /^Arrondissement/ });

    expect(select('Région').getAttribute('aria-required')).toBe('true');
    expect(select('Département').getAttribute('aria-required')).toBe('true');
    expect(select('Arrondissement').getAttribute('aria-required')).toBe('false');
  });
});

describe('GeoSelect : changement de pays', () => {
  it('vide tous les niveaux et la localité saisie, puis recharge ceux du nouveau pays', async () => {
    const user = userEvent.setup();
    renderSelect();
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });
    await choose('Région', 'r-dakar', user);
    await screen.findByRole('combobox', { name: /^Département/ });
    await user.click(await screen.findByRole('button', { name: txt(t.manual.toggle) }));
    await user.type(screen.getByLabelText(t.manual.label), 'Keur Moussa');
    await waitFor(() => expect(last().value.manualLocality).toBe('Keur Moussa'));

    await choose('Pays', CI, user);

    await waitFor(() => expect(queryRoles()).toEqual(['geo-country']));
    expect(screen.queryByLabelText(t.manual.label)).toBeNull();
    expect(last().value).toEqual({ countryId: CI, unitIds: [], manualLocality: '' });

    await choose('Pays', '', user);
    expect(last().value).toEqual({ countryId: '', unitIds: [], manualLocality: '' });
  });
});

describe('GeoSelect : état « complet » et valeur remontée', () => {
  it('complet seulement quand tous les niveaux obligatoires du pays sont choisis', async () => {
    const user = userEvent.setup();
    renderSelect();
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });
    expect(last().state.complete).toBe(false);

    await choose('Région', 'r-dakar', user);
    await screen.findByRole('combobox', { name: /^Département/ });
    await waitFor(() => expect(last().state).toEqual({ complete: false, loading: false }));

    await choose('Département', 'd-dakar', user);
    await screen.findByRole('combobox', { name: /^Arrondissement/ });
    await waitFor(() => expect(last().state).toEqual({ complete: true, loading: false }));
    expect(last().value).toEqual({
      countryId: SN,
      unitIds: ['r-dakar', 'd-dakar'],
      manualLocality: '',
    });
  });

  it('un parent qui fournit un nouvel objet à chaque rendu ne provoque aucune boucle', async () => {
    const user = userEvent.setup();
    let renders = 0;
    renderSelect({ onChange: () => void renders++ });

    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(renders).toBeLessThan(12);
  });
});

describe('GeoSelect : connexion lente ou perdue', () => {
  it('indique le chargement, puis propose « Réessayer » en cas d’échec, sans perdre les choix déjà faits', async () => {
    const user = userEvent.setup();
    let failChildren = false;
    const { fetcher } = makeFetcher();
    const base = fetcher.children;
    fetcher.children = vi.fn(async (countryId, parentId, locale, signal) => {
      if (failChildren && parentId === 'r-dakar') throw new Error('réseau coupé');
      return base(countryId, parentId, locale, signal);
    });
    renderSelect({ fetcher });
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });

    failChildren = true;
    await choose('Région', 'r-dakar', user);

    expect(await screen.findByText(txt(t.loadError))).toBeTruthy();
    expect(select('Région').value).toBe('r-dakar');
    expect(screen.queryByRole('combobox', { name: /^Département/ })).toBeNull();
    expect(last().state.complete).toBe(false);

    failChildren = false;
    await user.click(screen.getByRole('button', { name: t.retry }));

    expect(await screen.findByRole('combobox', { name: /^Département/ })).toBeTruthy();
    expect(screen.queryByText(txt(t.loadError))).toBeNull();
    expect(select('Région').value).toBe('r-dakar');
  });

  it('échec du premier chargement du pays : message et nouvel essai', async () => {
    const user = userEvent.setup();
    let fail = true;
    const { fetcher } = makeFetcher();
    const baseLevels = fetcher.levels;
    fetcher.levels = vi.fn(async (countryId, locale, signal) => {
      if (fail) throw new Error('504');
      return baseLevels(countryId, locale, signal);
    });
    renderSelect({ fetcher });

    await choose('Pays', SN, user);
    expect(await screen.findByText(txt(t.loadError))).toBeTruthy();

    fail = false;
    await user.click(screen.getByRole('button', { name: t.retry }));
    expect(await screen.findByRole('combobox', { name: /^Région/ })).toBeTruthy();
  });

  it('une réponse arrivée APRÈS un nouveau choix est ignorée (une seule lecture compte)', async () => {
    const user = userEvent.setup();
    const pending: Record<string, { resolve: (options: GeoOption[]) => void }> = {};
    const { fetcher } = makeFetcher();
    const base = fetcher.children;
    fetcher.children = vi.fn((countryId, parentId, locale, signal) => {
      if (parentId === 'r-dakar') {
        return new Promise<GeoOption[]>((resolve) => {
          pending[parentId] = { resolve };
        });
      }
      return base(countryId, parentId, locale, signal);
    });
    renderSelect({ fetcher });
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });

    await choose('Région', 'r-dakar', user);
    await choose('Région', 'r-thies', user);
    await screen.findByRole('combobox', { name: /^Département/ });
    // La réponse tardive de Dakar arrive maintenant : elle ne doit rien changer.
    pending['r-dakar']?.resolve(tree[`${SN}|r-dakar`]!);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(optionNames(select('Département'))).toEqual([t.placeholder, 'Thiès']);
  });
});

describe('GeoSelect : saisie contrôlée d’une localité absente', () => {
  async function openManual(user = userEvent.setup()) {
    renderSelect();
    await choose('Pays', SN, user);
    await screen.findByRole('combobox', { name: /^Région/ });
    await user.click(await screen.findByRole('button', { name: txt(t.manual.toggle) }));
    return user;
  }

  it('affiche un champ de texte brut, et remonte la saisie normalisée', async () => {
    const user = await openManual();

    await user.type(screen.getByLabelText(t.manual.label), '  Keur   Moussa ');

    await waitFor(() => expect(last().value.manualLocality).toBe('Keur Moussa'));
    expect(screen.getByText(txt(t.manual.hint))).toBeTruthy();
  });

  it.each([
    ['une lettre', 'a', t.errors.too_short],
    ['un signe <', 'Keur <b>', t.errors.invalid_characters],
    ['plus de 120 caractères', 'a'.repeat(121), t.errors.too_long],
  ])(
    'saisie INVALIDE (%s) : message affiché à la sortie du champ',
    async (_label, text, message) => {
      const user = await openManual();
      const field = screen.getByLabelText(t.manual.label);

      await user.click(field);
      await user.paste(text);
      await user.tab();

      expect(await screen.findByText(txt(message))).toBeTruthy();
      expect(field.getAttribute('aria-invalid')).toBe('true');
    },
  );

  it('« Choisir dans la liste » ferme le champ et efface la saisie', async () => {
    const user = await openManual();
    await user.type(screen.getByLabelText(t.manual.label), 'Keur Moussa');

    await user.click(screen.getByRole('button', { name: t.manual.cancel }));

    expect(screen.queryByLabelText(t.manual.label)).toBeNull();
    await waitFor(() => expect(last().value.manualLocality).toBe(''));
  });
});

describe('GeoSelect : erreurs du serveur, reprise d’un brouillon, accessibilité', () => {
  it('affiche les codes d’erreur du serveur sous le bon champ ; un code inattendu devient un message sûr', async () => {
    renderSelect({
      initialValue: { countryId: SN, unitIds: ['r-dakar'] },
      errors: {
        countryId: 'country_unknown',
        'unitIds.1': 'wrong_parent',
        'level.region': 'required_level_missing',
        manualLocality: 'code_inconnu_du_futur',
      },
    });

    expect(await screen.findByRole('combobox', { name: /^Département/ })).toBeTruthy();
    expect(screen.getByText(txt(t.errors.country_unknown))).toBeTruthy();
    expect(screen.getByText(txt(t.errors.wrong_parent))).toBeTruthy();
    expect(screen.getByText(txt(t.errors.required_level_missing))).toBeTruthy();
  });

  it('reprend un brouillon : pays et chaîne rechargés, choix présélectionnés', async () => {
    const { fetcher, calls } = makeFetcher();
    renderSelect({ fetcher, initialValue: { countryId: SN, unitIds: ['r-dakar', 'd-dakar'] } });

    await screen.findByRole('combobox', { name: /^Arrondissement/ });

    expect(select('Pays').value).toBe(SN);
    expect(select('Région').value).toBe('r-dakar');
    expect(select('Département').value).toBe('d-dakar');
    expect(calls).toEqual([
      `levels:${SN}`,
      `children:${SN}:racine`,
      `children:${SN}:r-dakar`,
      `children:${SN}:d-dakar`,
    ]);
  });

  it('une reprise avec un identifiant qui n’existe plus s’arrête au dernier choix valable', async () => {
    renderSelect({ initialValue: { countryId: SN, unitIds: ['r-dakar', 'd-disparu'] } });

    await screen.findByRole('combobox', { name: /^Département/ });

    expect(select('Région').value).toBe('r-dakar');
    expect(select('Département').value).toBe('');
  });

  it('aucune violation d’accessibilité sur la cascade complète', async () => {
    const { container } = renderSelect({
      initialValue: { countryId: SN, unitIds: ['r-dakar', 'd-dakar'] },
    });
    await screen.findByRole('combobox', { name: /^Arrondissement/ });

    await expectNoA11yViolations(container);
  });

  it('désactivée : aucune liste ne peut être modifiée', async () => {
    renderSelect({ initialValue: { countryId: SN, unitIds: [] }, disabled: true });
    await screen.findByRole('combobox', { name: /^Région/ });

    expect(select('Pays').disabled).toBe(true);
    expect(select('Région').disabled).toBe(true);
  });
});
