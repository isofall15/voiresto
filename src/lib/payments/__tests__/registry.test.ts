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
    expect(() => createRegistry({ enabled: ['saaspay'] })).toThrow(/inconnu/);
    expect(() => createRegistry({ enabled: ['mock'] })).toThrow(/Secret/);
  });
});
