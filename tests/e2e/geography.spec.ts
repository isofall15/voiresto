import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';

// Géographie (prompt 13), de bout en bout : vrai navigateur, vrai serveur de production, vraie base avec le pays pilote
// (Sénégal : 14 régions, 46 départements, 125 arrondissements). La page de contrôle n'existe qu'en environnement local et
// n'est ouverte qu'à un compte connecté ; les lectures publiques et leur limitation de débit sont éprouvées directement.

const admin = adminClient();
const CHECK_PAGE = '/fr/dashboard/geography-check';
const DAKAR = { latitude: 14.6928, longitude: -17.4467 };
const collator = new Intl.Collator('fr');

test.afterEach(async () => {
  await deleteCreatedAccounts();
});

async function senegalId(): Promise<string> {
  const { data, error } = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function unitId(code: string): Promise<string> {
  const { data, error } = await admin
    .from('administrative_regions')
    .select('id')
    .eq('code', code)
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

/** Noms des enfants d'une unité (ou des unités du premier niveau), lus directement en base, triés comme l'interface. */
async function expectedChildren(parentCode: string | null): Promise<string[]> {
  const country = await senegalId();
  const query = admin
    .from('administrative_regions')
    .select('name')
    .eq('country_id', country)
    .eq('is_active', true);
  const { data, error } =
    parentCode === null
      ? await query.is('parent_id', null)
      : await query.eq('parent_id', await unitId(parentCode));
  expect(error).toBeNull();
  return (data ?? []).map((row) => row.name as string).sort(collator.compare);
}

async function openCheckPage(page: Page, path = CHECK_PAGE) {
  await page.goto(path);
  // Page prête (hydratée) : le choix du pays n'est actif qu'à ce moment.
  await expect(page.locator('#geo-country')).toBeEnabled();
}

async function optionTexts(page: Page, label: string): Promise<string[]> {
  return (await page.getByLabel(label, { exact: true }).locator('option').allTextContents()).slice(
    1,
  );
}

test.describe('lectures publiques de la géographie', () => {
  test('les régions : réponse minimale, triée, cachable, sans cookie ni donnée de provenance', async ({
    request,
  }) => {
    const country = await senegalId();

    const response = await request.get(`/api/geography/children?country=${country}&locale=fr`);

    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe(
      'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
    );
    expect(response.headers()['set-cookie']).toBeUndefined();
    const body = (await response.json()) as {
      options: { id: string; name: string; levelId: string }[];
    };
    expect(body.options.map((option) => option.name)).toEqual(await expectedChildren(null));
    expect(body.options).toHaveLength(14);
    for (const option of body.options)
      expect(Object.keys(option).sort()).toEqual(['id', 'levelId', 'name']);
    expect(JSON.stringify(body)).not.toMatch(/source|data_version|centroid|CC BY/);
  });

  test('les enfants d’une région ne sont QUE ses départements, ceux d’un département QUE ses arrondissements', async ({
    request,
  }) => {
    const country = await senegalId();

    const departments = await (
      await request.get(
        `/api/geography/children?country=${country}&parent=${await unitId('SN01')}&locale=fr`,
      )
    ).json();
    expect(departments.options.map((option: { name: string }) => option.name)).toEqual(
      await expectedChildren('SN01'),
    );
    expect(departments.options).toHaveLength(5);

    const arrondissements = await (
      await request.get(
        `/api/geography/children?country=${country}&parent=${await unitId('SN0101')}&locale=fr`,
      )
    ).json();
    expect(arrondissements.options.map((option: { name: string }) => option.name)).toEqual(
      await expectedChildren('SN0101'),
    );
    expect(arrondissements.options.length).toBeGreaterThan(0);
  });

  test('l’arrondissement que la source officielle nomme « N/A » n’est JAMAIS proposé (unité masquée)', async ({
    request,
  }) => {
    const country = await senegalId();

    const response = await request.get(
      `/api/geography/children?country=${country}&parent=${await unitId('SN0104')}&locale=fr`,
    );

    const names = ((await response.json()) as { options: { name: string }[] }).options.map(
      (option) => option.name,
    );
    expect(names).not.toContain('N/A');
    expect(names).toEqual(await expectedChildren('SN0104'));
    // Le département de Rufisque a quatre arrondissements dans la source ; trois sont proposés.
    expect(names).toHaveLength(3);
    // L'unité reste en base, masquée : rien n'est supprimé ni inventé.
    const { data } = await admin
      .from('administrative_regions')
      .select('is_active, name')
      .eq('code', 'SN010404')
      .single();
    expect(data).toEqual({ is_active: false, name: 'N/A' });
  });

  test('les niveaux du pays, avec leur nom local et leur caractère obligatoire', async ({
    request,
  }) => {
    const response = await request.get(
      `/api/geography/levels?country=${await senegalId()}&locale=fr`,
    );

    const { levels } = (await response.json()) as {
      levels: { code: string; label: string; isRequired: boolean; depth: number }[];
    };
    expect(levels.map((level) => [level.depth, level.code, level.label, level.isRequired])).toEqual(
      [
        [1, 'region', 'Région', true],
        [2, 'departement', 'Département', true],
        [3, 'arrondissement', 'Arrondissement', false],
        [4, 'commune', 'Commune', false],
        [5, 'localite', 'Ville ou village', false],
      ],
    );
  });

  test('paramètres invalides : 422 sans détail ; unité inconnue : liste vide', async ({
    request,
  }) => {
    const country = await senegalId();

    for (const query of [
      '',
      'country=abc&locale=fr',
      `country=${country}&locale=de`,
      `country=${country}&locale=fr&x=1`,
    ]) {
      const response = await request.get(`/api/geography/children?${query}`);
      expect(response.status(), query).toBe(422);
      expect(response.headers()['cache-control']).toBe('no-store');
    }
    const unknown = await request.get(
      `/api/geography/children?country=${country}&parent=00000000-0000-4000-8000-000000000000&locale=fr`,
    );
    expect((await unknown.json()).options).toEqual([]);
  });

  test('limitation de débit : 120 lectures par minute et par adresse IP, la suivante est refusée avec le délai d’attente', async ({
    request,
  }) => {
    const url = `/api/geography/levels?country=${await senegalId()}&locale=fr`;
    let refused = 0;
    let retryAfter = '';
    for (let index = 0; index < 125; index++) {
      const response = await request.get(url);
      if (response.status() === 429) {
        refused++;
        retryAfter = response.headers()['retry-after'] ?? '';
      }
    }

    expect(refused).toBeGreaterThanOrEqual(1);
    expect(refused).toBeLessThanOrEqual(5);
    expect(Number(retryAfter)).toBeGreaterThan(0);
  });
});

test.describe('page de contrôle : cascade géographique', () => {
  test('sans compte connecté, la page de contrôle renvoie vers la connexion', async ({ page }) => {
    await page.goto(CHECK_PAGE);
    await expect(page).toHaveURL(/\/fr\/login/);
  });

  test('Sénégal, puis région, puis département, puis arrondissement : chaque choix filtre le suivant', async ({
    page,
  }) => {
    const account = await createAccount('geo-cascade');
    await logIn(page, account);
    await openCheckPage(page);

    // Au départ, une seule liste : le pays.
    await expect(page.getByRole('combobox')).toHaveCount(1);
    await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
    await expect(page.getByLabel('Région', { exact: true })).toBeVisible();
    expect(await optionTexts(page, 'Région')).toEqual(await expectedChildren(null));

    await page.getByLabel('Région', { exact: true }).selectOption({ label: 'Dakar' });
    await expect(page.getByLabel('Département', { exact: true })).toBeVisible();
    expect(await optionTexts(page, 'Département')).toEqual(await expectedChildren('SN01'));

    await page.getByLabel('Département', { exact: true }).selectOption({ label: 'Pikine' });
    await expect(page.getByLabel('Arrondissement', { exact: true })).toBeVisible();
    expect(await optionTexts(page, 'Arrondissement')).toEqual(await expectedChildren('SN0103'));

    // Ni commune ni ville ou village : aucune donnée, ces niveaux ne sont pas imposés.
    await expect(page.getByRole('combobox')).toHaveCount(4);
  });

  test('changer la région RÉINITIALISE les niveaux suivants ; changer de pays vide tout', async ({
    page,
  }) => {
    const account = await createAccount('geo-reset');
    await logIn(page, account);
    await openCheckPage(page);
    await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
    await page.getByLabel('Région', { exact: true }).selectOption({ label: 'Dakar' });
    await page.getByLabel('Département', { exact: true }).selectOption({ label: 'Pikine' });
    await expect(page.getByLabel('Arrondissement', { exact: true })).toBeVisible();

    await page.getByLabel('Région', { exact: true }).selectOption({ label: 'Thiès' });

    await expect(page.getByLabel('Arrondissement', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Département', { exact: true })).toHaveValue('');
    expect(await optionTexts(page, 'Département')).toEqual(await expectedChildren('SN13'));

    // Changement de pays : tous les niveaux du Sénégal disparaissent et la cascade du nouveau pays repart vide. Depuis l'import
    // des 23 autres pays, la Côte d'Ivoire a ses propres niveaux : seul son premier niveau (« Région ou district autonome »)
    // est proposé, sans valeur, puis le choix s'arrête là tant qu'aucune région n'est choisie.
    await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Côte d’Ivoire' });
    await expect(page.getByLabel('Région', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Département', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Arrondissement', { exact: true })).toHaveCount(0);
    const ivorianRegion = page.getByLabel('Région ou district autonome', { exact: true });
    await expect(ivorianRegion).toBeVisible();
    await expect(ivorianRegion).toHaveValue('');
    await expect(page.getByRole('combobox')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /n’est pas dans la liste/ })).toBeVisible();
  });

  test('en arabe : même cascade, page de droite à gauche, aucune violation d’accessibilité', async ({
    page,
  }) => {
    const account = await createAccount('geo-ar');
    await logIn(page, account);
    await openCheckPage(page, '/ar/dashboard/geography-check');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    await page.locator('#geo-country').selectOption({ label: 'السنغال' });
    await expect(page.locator('#geo-level-0')).toBeVisible();
    await page.locator('#geo-level-0').selectOption({ index: 1 });
    await expect(page.locator('#geo-level-1')).toBeVisible();

    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  test('la cascade ne montre aucune violation d’accessibilité (français), vide puis remplie', async ({
    page,
  }) => {
    const account = await createAccount('geo-a11y');
    await logIn(page, account);
    await openCheckPage(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
    await page.getByLabel('Région', { exact: true }).selectOption({ label: 'Dakar' });
    await expect(page.getByLabel('Département', { exact: true })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

/** Choix complet jusqu'au département de Dakar (région, département), pour les tests de validation. */
async function chooseDakar(page: Page) {
  await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
  await page.getByLabel('Région', { exact: true }).selectOption({ label: 'Dakar' });
  await page.getByLabel('Département', { exact: true }).selectOption({ label: 'Pikine' });
  await expect(page.getByLabel('Arrondissement', { exact: true })).toBeVisible();
  await page.getByLabel('Arrondissement', { exact: true }).selectOption({ index: 1 });
}

async function fillPoint(page: Page, latitude: string, longitude: string) {
  await page.locator('#geo-point-latitude').fill(latitude);
  await page.locator('#geo-point-longitude').fill(longitude);
}

test.describe('position GPS avec géolocalisation simulée', () => {
  test.use({ geolocation: { ...DAKAR, accuracy: 20 }, permissions: ['geolocation'] });

  test('« Utiliser ma position » : aucune demande avant le clic, puis les champs sont remplis ; « de nouveau » relit la position', async ({
    page,
    context,
  }) => {
    await page.addInitScript(() => {
      const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      (window as unknown as { geoCalls: number }).geoCalls = 0;
      navigator.geolocation.getCurrentPosition = (...args) => {
        (window as unknown as { geoCalls: number }).geoCalls++;
        return original(...args);
      };
    });
    const account = await createAccount('geo-gps');
    await logIn(page, account);
    await openCheckPage(page);
    await expect(page.locator('#geo-point-latitude')).toBeEnabled();
    const calls = () => page.evaluate(() => (window as unknown as { geoCalls: number }).geoCalls);

    // Rien ne demande la position tant que l'utilisateur n'a pas cliqué (même après avoir parcouru la cascade).
    await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
    expect(await calls()).toBe(0);
    await expect(
      page.getByText('C’est l’emplacement de votre restaurant, pas votre position de visiteur.'),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Utiliser ma position' }).click();

    await expect(page.getByText('Position trouvée.')).toBeVisible();
    await expect(page.locator('#geo-point-latitude')).toHaveValue('14.6928');
    await expect(page.locator('#geo-point-longitude')).toHaveValue('-17.4467');
    await expect(page.getByText('Précision : environ 20 m.')).toBeVisible();
    expect(await calls()).toBe(1);

    // Réutiliser la position ACTUELLE du téléphone : le téléphone a bougé, un second clic relit la position.
    await context.setGeolocation({ latitude: 14.7, longitude: -17.5, accuracy: 10 });
    await page.getByRole('button', { name: 'Utiliser de nouveau ma position actuelle' }).click();
    await expect(page.locator('#geo-point-latitude')).toHaveValue('14.7');
    await expect(page.locator('#geo-point-longitude')).toHaveValue('-17.5');
    expect(await calls()).toBe(2);
  });

  test('chaîne cohérente et point dans le pays : « Emplacement valide », sans avertissement', async ({
    page,
  }) => {
    const account = await createAccount('geo-valid');
    await logIn(page, account);
    await openCheckPage(page);
    await chooseDakar(page);
    await page.getByRole('button', { name: 'Utiliser ma position' }).click();
    await expect(page.getByText('Position trouvée.')).toBeVisible();

    await page.getByRole('button', { name: 'Vérifier' }).click();

    await expect(page.getByText('Emplacement valide.')).toBeVisible();
    await expect(page.getByText(/semble hors du pays|semblent inversées/)).toHaveCount(0);
  });

  test('point hors du pays, puis latitude et longitude inversées : avertissements, jamais un refus', async ({
    page,
  }) => {
    const account = await createAccount('geo-warn');
    await logIn(page, account);
    await openCheckPage(page);
    await chooseDakar(page);

    await fillPoint(page, '48.8566', '2.3522');
    await page.getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.getByText('Emplacement valide.')).toBeVisible();
    await expect(page.getByText('Ce point semble hors du pays choisi. Vérifiez-le.')).toBeVisible();

    await fillPoint(page, '-17.4467', '14.6928');
    await page.getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.getByText('La latitude et la longitude semblent inversées.')).toBeVisible();

    // Un point proche de la frontière reste accepté : Saint-Louis.
    await fillPoint(page, '16.0179', '-16.4896');
    await page.getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.getByText('Emplacement valide.')).toBeVisible();
    await expect(page.getByText(/semble hors du pays|semblent inversées/)).toHaveCount(0);
  });

  test('saisie manuelle invalide : messages sous les champs, rien n’est envoyé ; la virgule décimale est acceptée', async ({
    page,
  }) => {
    const account = await createAccount('geo-manual');
    await logIn(page, account);
    await openCheckPage(page);
    await chooseDakar(page);

    await fillPoint(page, '95', 'abc');
    await page.getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.getByText('La latitude est comprise entre -90 et 90.')).toBeVisible();
    await expect(
      page.getByText('Écrivez un nombre avec un point, par exemple 14.6928.'),
    ).toBeVisible();
    await expect(page.getByText('Emplacement valide.')).toHaveCount(0);

    await fillPoint(page, '0', '0');
    await page.getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.getByText('Le point 0, 0 n’est pas une vraie position.')).toBeVisible();

    await fillPoint(page, '14,6928', '-17,4467');
    await page.getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.getByText('Emplacement valide.')).toBeVisible();
  });

  test('localité absente : saisie contrôlée, validée par le serveur et marquée pour la modération', async ({
    page,
  }) => {
    const account = await createAccount('geo-locality');
    await logIn(page, account);
    await openCheckPage(page);
    await chooseDakar(page);
    await fillPoint(page, String(DAKAR.latitude), String(DAKAR.longitude));

    await page.getByRole('button', { name: /n’est pas dans la liste/ }).click();
    await page.getByLabel('Nom de ma ville ou de mon village').fill('Keur Moussa');
    await page.getByRole('button', { name: 'Vérifier' }).click();

    await expect(page.getByText('Emplacement valide.')).toBeVisible();
    await expect(
      page.getByText('La localité saisie sera vérifiée par notre équipe.'),
    ).toBeVisible();

    // Saisie invalide : refusée dès la sortie du champ.
    await page.getByLabel('Nom de ma ville ou de mon village').fill('<b>');
    await page.getByLabel('Nom de ma ville ou de mon village').blur();
    await expect(page.getByText('Retirez les signes < et >.')).toBeVisible();
  });

  test('le SERVEUR revérifie la chaîne : un département qui n’appartient pas à la région choisie est refusé', async ({
    page,
  }) => {
    const account = await createAccount('geo-tamper');
    await logIn(page, account);
    await openCheckPage(page);
    await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
    await page.getByLabel('Région', { exact: true }).selectOption({ label: 'Dakar' });
    await expect(page.getByLabel('Département', { exact: true })).toBeVisible();
    await fillPoint(page, String(DAKAR.latitude), String(DAKAR.longitude));

    // Le navigateur est une source non fiable : on remplace, dans la page, l'identifiant d'un département de Dakar par celui
    // d'un département d'une AUTRE région (Thiès, SN1302).
    const foreignDepartment = await unitId('SN1302');
    await page.getByLabel('Département', { exact: true }).evaluate((select, id) => {
      const element = select as HTMLSelectElement;
      element.options[1]!.value = id;
    }, foreignDepartment);
    await page.getByLabel('Département', { exact: true }).selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Vérifier' }).click();

    await expect(
      page.getByText('Ce choix ne correspond pas à la zone choisie avant.'),
    ).toBeVisible();
    await expect(page.getByText('Emplacement valide.')).toHaveCount(0);
  });
});

test.describe('position GPS refusée', () => {
  test('refus de la géolocalisation : message clair, saisie manuelle toujours possible', async ({
    page,
  }) => {
    // Refus déterministe, quel que soit le comportement du navigateur sans autorisation accordée.
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (_success, error) => {
        error?.({
          code: 1,
          message: 'refus',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
      };
    });
    const account = await createAccount('geo-denied');
    await logIn(page, account);
    await openCheckPage(page);
    await expect(page.locator('#geo-point-latitude')).toBeEnabled();

    await page.getByRole('button', { name: 'Utiliser ma position' }).click();

    await expect(
      page.getByText(
        'Vous avez refusé l’accès à votre position. Autorisez-le dans votre navigateur ou saisissez les coordonnées.',
      ),
    ).toBeVisible();
    await page.locator('#geo-point-latitude').fill('14.6928');
    await page.locator('#geo-point-longitude').fill('-17.4467');
    await expect(page.locator('#geo-point-latitude')).toHaveValue('14.6928');
  });
});
