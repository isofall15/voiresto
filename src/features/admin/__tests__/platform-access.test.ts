import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, UnauthenticatedError } from '@/lib/security/errors';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from './fake-db';

// Matrice d'accès de la phase 22 : paramètres, tarifs, moyens de paiement, langues, géographie, publicités et mises en
// avant. Chaque ACTION exige SA permission avant toute lecture ou écriture, et chaque PAGE la demande avant de lire.
// Les refus réels par rôle sont éprouvés sur la base (supabase/tests/database/36 et 37) et dans le navigateur
// (tests/e2e/admin-platform.spec.ts).
vi.mock('server-only', () => ({}));

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

const requirePermission = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requireAdmin: vi.fn(),
  requirePermission,
  assertRestaurantOwnership: vi.fn(),
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const requireAdminOrRedirect = vi.fn();
vi.mock('@/lib/security/admin-page-guard', () => ({ requireAdminOrRedirect }));
// Le module d'envoi des images lit les variables publiques à l'import.
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('@/i18n/request-locale', () => ({ requireLocale: async () => 'fr' }));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(), getFormatter: vi.fn() }));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock('@/i18n/navigation', () => ({
  Link: () => null,
  redirect: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => '/',
  getPathname: () => '/fr/admin',
}));

const reads = vi.hoisted(() => ({
  settings: vi.fn(),
  settingHistory: vi.fn(),
  pricing: vi.fn(),
  languages: vi.fn(),
  disabledLocales: vi.fn(),
  countries: vi.fn(),
  country: vi.fn(),
  units: vi.fn(),
  unit: vi.fn(),
  ads: vi.fn(),
  ad: vi.fn(),
  sponsorships: vi.fn(),
  candidates: vi.fn(),
  holds: vi.fn(),
  geoCountries: vi.fn(),
}));
vi.mock('../queries/held-permissions', () => ({ holds: reads.holds }));
vi.mock('@/features/geography/queries/geography-reads', () => ({
  GEOGRAPHY_CACHE_TAG: 'geography',
  listGeoCountries: reads.geoCountries,
}));
vi.mock('../settings/queries/get-settings', () => ({
  getPlatformSettings: reads.settings,
  listSettingHistory: reads.settingHistory,
}));
vi.mock('../pricing/queries/list-pricing', () => ({ listPricing: reads.pricing }));
vi.mock('../languages/queries/get-languages', () => ({
  listLanguages: reads.languages,
  getDisabledLocales: reads.disabledLocales,
}));
vi.mock('../geography/queries/get-geography', () => ({
  listAdminCountries: reads.countries,
  getAdminCountry: reads.country,
  listAdminUnits: reads.units,
  getAdminUnit: reads.unit,
}));
vi.mock('../advertisements/queries/get-ads', () => ({ listAds: reads.ads, getAd: reads.ad }));
vi.mock('../sponsored/queries/list-sponsorships', () => ({ listSponsorships: reads.sponsorships }));
vi.mock('../sponsored/queries/find-candidates', () => ({
  findCandidates: reads.candidates,
  candidateQuery: () => 'Chez Awa',
}));

const { saveSettingAction } = await import('../settings/actions/save-setting');
const { createPriceAction } = await import('../pricing/actions/create-price');
const { setPaymentMethodAction } = await import('../pricing/actions/set-payment-method');
const { setLanguageAction } = await import('../languages/actions/set-language');
const { setCountryStatusAction, saveCountryNamesAction } = await import('../geography/actions/update-country');
const { saveLevelAction, saveUnitAction, createUnitAction } = await import('../geography/actions/update-areas');
const { createAdAction, updateAdAction } = await import('../advertisements/actions/save-ad');
const { prepareAdImageAction, registerAdImageAction } = await import('../advertisements/actions/ad-image');
const { grantSponsorshipAction, endSponsorshipAction } = await import('../sponsored/actions/manage-sponsorship');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const REASON = 'Geste commercial';
const names = { fr: 'Sénégal', en: 'Senegal', es: 'Senegal', pt: 'Senegal', ar: 'السنغال' };
const ad = {
  advertiserName: 'Annonceur d’essai',
  title: 'Essai',
  targetUrl: 'https://exemple.com/offre',
  placement: 'home_bottom' as const,
  countryId: null,
  locale: null,
  startsOn: '2026-12-01',
  endsOn: '2026-12-31',
};

type Run = () => Promise<{ ok: boolean; error?: { code: string } }>;

const ACTIONS: [string, Run, string][] = [
  ['modifier un paramètre', () => saveSettingAction({ key: 'sponsored.radius_km', value: 5 }), 'settings:manage_sensitive'],
  ['fixer un prix', () => createPriceAction({ planCode: 'restaurant_base', currencyCode: 'XOF', amount: '3000' }), 'pricing:manage'],
  ['proposer un moyen de paiement', () => setPaymentMethodAction({ countryId: ID, method: 'wave', active: true }), 'pricing:manage'],
  ['désactiver une langue', () => setLanguageAction({ locale: 'pt', enabled: false }), 'settings:manage'],
  ['ouvrir un pays', () => setCountryStatusAction({ countryId: ID, active: true }), 'geography:manage'],
  ['renommer un pays', () => saveCountryNamesAction({ countryId: ID, names }), 'geography:manage'],
  ['régler un niveau', () => saveLevelAction({ countryId: ID, levelId: ID, labels: { fr: 'Région' }, hierarchyLevel: null, isRequired: false }), 'geography:manage'],
  ['corriger une zone', () => saveUnitAction({ countryId: ID, unitId: ID, name: 'Dakar', active: true }), 'geography:manage'],
  ['ajouter une zone', () => createUnitAction({ countryId: ID, parentId: null, levelId: ID, name: 'Nouvelle zone' }), 'geography:manage'],
  ['créer une publicité', () => createAdAction(ad), 'ads:manage'],
  ['modifier une publicité', () => updateAdAction({ ...ad, adId: ID, status: 'paused' }), 'ads:manage'],
  ['préparer l’image', () => prepareAdImageAction({ adId: ID, format: 'webp' }), 'ads:manage'],
  ['rattacher l’image', () => registerAdImageAction({ adId: ID, path: `${ID}.webp` }), 'ads:manage'],
  ['offrir une mise en avant', () => grantSponsorshipAction({ restaurantId: ID, reason: REASON }), 'ads:manage'],
  ['arrêter une mise en avant', () => endSponsorshipAction({ sponsorshipId: ID, reason: REASON }), 'ads:manage'],
];

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  requirePermission.mockReset();
  requireAdminOrRedirect.mockReset();
  Object.values(reads).forEach((read) => read.mockReset());
});

describe('actions : sans la permission, rien n’est lu ni écrit', () => {
  it.each(ACTIONS)('%s : visiteur refusé', async (_name, run) => {
    requirePermission.mockRejectedValue(new UnauthenticatedError('Session absente'));

    const result = await run();

    expect(result.ok ? 'OK' : result.error?.code).toBe('UNAUTHENTICATED');
    expect(db.calls).toEqual([]);
    expect(db.rpcs).toEqual([]);
  });

  it.each(ACTIONS)('%s : refusée sans la permission précise', async (_name, run, permission) => {
    requirePermission.mockRejectedValue(new ForbiddenError('Permission manquante'));

    const result = await run();

    expect(result.ok ? 'OK' : result.error?.code).toBe('FORBIDDEN');
    expect(requirePermission).toHaveBeenCalledWith(permission);
    expect(db.calls).toEqual([]);
    expect(db.rpcs).toEqual([]);
  });
});

const PAGES: [string, string, string][] = [
  ['paramètres', 'settings/page', 'settings:manage_sensitive'],
  ['tarifs', 'pricing/page', 'pricing:manage'],
  ['langues', 'languages/page', 'settings:manage'],
  ['pays', 'geography/page', 'geography:manage'],
  ['un pays', 'geography/[id]/page', 'geography:manage'],
  ['publicités', 'advertisements/page', 'ads:manage'],
  ['nouvelle publicité', 'advertisements/new/page', 'ads:manage'],
  ['une publicité', 'advertisements/[id]/page', 'ads:manage'],
  ['mises en avant', 'sponsored/page', 'ads:manage'],
];

const modules = import.meta.glob<{ default: (props: unknown) => Promise<unknown> }>(
  '../../../app/*locale*/*admin*/admin/*console*/**/page.tsx',
);

describe('pages : la permission précise est vérifiée avant toute lecture', () => {
  it.each(PAGES)('%s', async (_name, path, permission) => {
    const key = Object.keys(modules).find((file) => file.endsWith(`(console)/${path}.tsx`));
    expect(key, path).toBeDefined();
    const page = await modules[key as string]!();
    const refused = new Error('introuvable');
    requireAdminOrRedirect.mockRejectedValue(refused);

    await expect(
      page.default({ params: Promise.resolve({ locale: 'fr', id: ID }), searchParams: Promise.resolve({ q: 'Chez Awa' }) }),
    ).rejects.toBe(refused);

    expect(requireAdminOrRedirect).toHaveBeenCalledWith('fr', permission);
    for (const read of Object.values(reads)) expect(read).not.toHaveBeenCalled();
  });
});
