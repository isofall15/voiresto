import 'server-only';
import type { PaymentMethod } from './methods';
import type { PaymentProvider, ProviderSupportInput } from './provider';
import { MockProvider, MOCK_PROVIDER_CODE } from './providers/mock';
import {
  SaaSPayProvider,
  SAASPAY_PROVIDER_CODE,
  type SaaSPayEnvironment,
} from './providers/saaspay';

/**
 * Registre des prestataires de paiement : quels prestataires sont ACTIVÉS (variable PAYMENT_PROVIDERS) et lequel encaisse tel
 * moyen de paiement dans tel pays. La logique d'abonnement ne passe que par ici : ajouter un prestataire, c'est écrire son
 * adaptateur, l'ajouter à `FACTORIES` et à la liste des codes connus du schéma d'environnement (docs/payments.md, section 12).
 *
 * Un code inconnu OU non activé donne `null` (jamais une erreur détaillée) : la route du webhook répond alors 404.
 */
export type RegistryConfig = {
  /** Codes des prestataires activés, dans l'ordre de préférence. */
  enabled: readonly string[];
  /** Secret du prestataire simulé (exigé s'il est activé). */
  mockSecret?: string | undefined;
  /** Clé d'API, secret de webhook et environnement de SasPay (exigés s'il est activé). */
  saaspay?:
    | {
        apiKey?: string | undefined;
        webhookSecret?: string | undefined;
        environment?: SaaSPayEnvironment | undefined;
      }
    | undefined;
};

type Factory = (config: RegistryConfig) => PaymentProvider;

/** Un adaptateur par code connu (docs/payments.md, section 12). Un code absent d'ici est inconnu : la route du webhook répond 404. */
const FACTORIES: Readonly<Record<string, Factory>> = {
  [MOCK_PROVIDER_CODE]: (config) => {
    if (!config.mockSecret) throw new Error('Secret du prestataire simulé absent');
    return new MockProvider(config.mockSecret);
  },
  [SAASPAY_PROVIDER_CODE]: (config) => {
    const { apiKey, webhookSecret, environment } = config.saaspay ?? {};
    if (!apiKey || !webhookSecret || !environment) {
      throw new Error('Configuration SasPay incomplète (clé, secret de webhook ou environnement)');
    }
    return new SaaSPayProvider({ apiKey, webhookSecret, environment });
  },
};

export type PaymentRegistry = {
  /** Codes des prestataires activés. */
  enabledCodes(): string[];
  /** Le prestataire de ce code, s'il est connu ET activé ; `null` sinon. */
  get(code: string): PaymentProvider | null;
  /** Le premier prestataire activé qui encaisse ce moyen dans ce pays ; `null` s'il n'y en a aucun. */
  resolve(input: ProviderSupportInput): PaymentProvider | null;
  /** Parmi les moyens proposés, ceux qu'au moins un prestataire activé encaisse (ordre conservé). */
  availableMethods(input: {
    countryIso2: string;
    currencyCode: string;
    methods: readonly PaymentMethod[];
  }): PaymentMethod[];
  /** Vrai si l'un des prestataires qui encaisserait l'un de ces moyens transmet l'identité du restaurateur (information avant paiement). */
  collectsCustomerIdentity(input: {
    countryIso2: string;
    currencyCode: string;
    methods: readonly PaymentMethod[];
  }): boolean;
};

export function createRegistry(config: RegistryConfig): PaymentRegistry {
  const providers = new Map<string, PaymentProvider>();
  for (const code of config.enabled) {
    const factory = FACTORIES[code];
    if (!factory) throw new Error(`Prestataire de paiement inconnu : ${code}`);
    providers.set(code, factory(config));
  }

  const resolve = (input: ProviderSupportInput): PaymentProvider | null => {
    for (const provider of providers.values()) {
      if (provider.supports(input)) return provider;
    }
    return null;
  };

  return {
    enabledCodes: () => [...providers.keys()],
    get: (code) => providers.get(code) ?? null,
    resolve,
    availableMethods: ({ countryIso2, currencyCode, methods }) =>
      methods.filter((method) => resolve({ method, countryIso2, currencyCode }) !== null),
    collectsCustomerIdentity: ({ countryIso2, currencyCode, methods }) =>
      methods.some(
        (method) =>
          resolve({ method, countryIso2, currencyCode })?.collectsCustomerIdentity === true,
      ),
  };
}

let defaultRegistry: PaymentRegistry | undefined;

/**
 * Registre de l'environnement courant (PAYMENT_PROVIDERS, validé au démarrage). Construit une seule fois. L'import de
 * l'environnement est différé : les tests du registre n'en ont pas besoin.
 */
export async function getRegistry(): Promise<PaymentRegistry> {
  if (!defaultRegistry) {
    const { serverEnv } = await import('@/lib/env/server');
    defaultRegistry = createRegistry({
      enabled: serverEnv.PAYMENT_PROVIDERS,
      mockSecret: serverEnv.PAYMENT_MOCK_WEBHOOK_SECRET,
      saaspay: {
        apiKey: serverEnv.SAASPAY_API_KEY,
        webhookSecret: serverEnv.SAASPAY_WEBHOOK_SECRET,
        environment: serverEnv.SAASPAY_ENVIRONMENT,
      },
    });
  }
  return defaultRegistry;
}

/** Réinitialise le registre mémorisé (tests uniquement). */
export function resetRegistryForTests(): void {
  defaultRegistry = undefined;
}
