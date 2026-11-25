import { describe, expect, it, vi } from 'vitest';

// « server-only » protège le code serveur d'une importation par le navigateur ; un test Node peut l'importer.
vi.mock('server-only', () => ({}));

const { createRegistry } = await import('../registry');

const SECRET = 'essai-secret-prestataire-simule-0123456789';

describe('registre des prestataires', () => {
  it('sans prestataire activé, aucun paiement n’est possible', () => {
    const registry = createRegistry({ enabled: [] });
    expect(registry.enabledCodes()).toEqual([]);
    expect(registry.get('mock')).toBeNull();
    expect(registry.resolve({ method: 'wave', countryIso2: 'SN', currencyCode: 'XOF' })).toBeNull();
    expect(
      registry.availableMethods({
        countryIso2: 'SN',
        currencyCode: 'XOF',
        methods: ['wave', 'card'],
      }),
    ).toEqual([]);
  });

  it('active le prestataire simulé quand il est listé avec son secret', () => {
    const registry = createRegistry({ enabled: ['mock'], mockSecret: SECRET });
    expect(registry.enabledCodes()).toEqual(['mock']);
    expect(registry.get('mock')?.code).toBe('mock');
    expect(
      registry.resolve({ method: 'orange_money', countryIso2: 'CI', currencyCode: 'XOF' })?.code,
    ).toBe('mock');
  });

  it('un code inconnu ou non activé donne null (la route répond alors 404)', () => {
    const registry = createRegistry({ enabled: ['mock'], mockSecret: SECRET });
    expect(registry.get('saaspay')).toBeNull();
    expect(registry.get('')).toBeNull();
    expect(registry.get('__proto__')).toBeNull();
    expect(registry.get('constructor')).toBeNull();
  });

  it('ne propose que les moyens qu’un prestataire activé encaisse, dans l’ordre reçu', () => {
    const registry = createRegistry({ enabled: ['mock'], mockSecret: SECRET });
    expect(
      registry.availableMethods({
        countryIso2: 'SN',
        currencyCode: 'XOF',
        methods: ['card', 'wave', 'inconnu' as never],
      }),
    ).toEqual(['card', 'wave']);
  });

  it('refuse un prestataire inconnu ou un prestataire simulé sans secret (erreur de configuration)', () => {
    // Adaptation (phase 18, adaptateur SasPay) : « saaspay » est désormais connu ; le test garde sa propriété (un code inconnu est
    // refusé) avec un code qui n'existe pas.
    expect(() => createRegistry({ enabled: ['inconnu'] })).toThrow(/inconnu/);
    expect(() => createRegistry({ enabled: ['mock'] })).toThrow(/Secret/);
  });

  it('SasPay : refusé sans sa configuration complète, activé avec elle', () => {
    expect(() => createRegistry({ enabled: ['saaspay'] })).toThrow(/SasPay/);
    expect(() =>
      createRegistry({
        enabled: ['saaspay'],
        saaspay: { apiKey: 'sk_test_essai0000000000000000000000' },
      }),
    ).toThrow(/SasPay/);
    const registry = createRegistry({
      enabled: ['saaspay'],
      saaspay: {
        apiKey: 'sk_test_essai0000000000000000000000',
        webhookSecret: 'essai-secret-webhook-saaspay-0123456789abcdef',
        environment: 'sandbox',
      },
    });
    expect(registry.enabledCodes()).toEqual(['saaspay']);
    expect(registry.get('saaspay')?.code).toBe('saaspay');
    // Il ne propose que ce qu'il encaisse : Wave au Sénégal oui, Wave au Bénin ou la carte non, un pays non couvert non.
    expect(
      registry.availableMethods({
        countryIso2: 'SN',
        currencyCode: 'XOF',
        methods: ['wave', 'orange_money', 'mtn_momo', 'card'],
      }),
    ).toEqual(['wave', 'orange_money']);
    expect(registry.resolve({ method: 'wave', countryIso2: 'NE', currencyCode: 'XOF' })).toBeNull();
  });

  it('indique si un prestataire activé reçoit l’identité du restaurateur (information avant paiement)', () => {
    const saaspay = createRegistry({
      enabled: ['saaspay'],
      saaspay: {
        apiKey: 'sk_test_essai0000000000000000000000',
        webhookSecret: 'essai-secret-webhook-saaspay-0123456789abcdef',
        environment: 'sandbox',
      },
    });
    const input = { countryIso2: 'SN', currencyCode: 'XOF', methods: ['wave'] as const };
    expect(saaspay.collectsCustomerIdentity(input)).toBe(true);
    // Un moyen qu'aucun prestataire n'encaisse dans ce pays ne transmet rien.
    expect(saaspay.collectsCustomerIdentity({ ...input, methods: ['card'] })).toBe(false);
    expect(
      createRegistry({ enabled: ['mock'], mockSecret: SECRET }).collectsCustomerIdentity(input),
    ).toBe(false);
    expect(createRegistry({ enabled: [] }).collectsCustomerIdentity(input)).toBe(false);
  });
});
