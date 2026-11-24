import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const revalidateTag = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag }));
const warn = vi.fn();
vi.mock('@/lib/security/logger', () => ({ logger: { warn, error: vi.fn(), info: vi.fn(), debug: vi.fn() } }));

const { isPublicSlug, restaurantPageTag, revalidateRestaurantPages, revalidateRestaurantPagesById } = await import('../restaurant-pages');

beforeEach(() => {
  revalidateTag.mockReset();
  warn.mockReset();
});

describe('identifiant d’URL public', () => {
  it('accepte le format des identifiants de la plateforme, refuse tout le reste', () => {
    for (const valid of ['chez-awa-k3j9x2', 'abc', 'a1b-2c3', 'x'.repeat(80)]) expect(isPublicSlug(valid), valid).toBe(true);
    for (const invalid of ['ab', 'x'.repeat(81), 'Chez-Awa', '-abc', 'abc-', 'a--b', 'a b c', 'a/b/c', '../etc', 'é-café', '', 'a%2Fb']) {
      expect(isPublicSlug(invalid), invalid).toBe(false);
    }
  });

  it('l’étiquette de cache est « restaurant: » suivi de l’identifiant', () => {
    expect(restaurantPageTag('chez-awa-k3j9x2')).toBe('restaurant:chez-awa-k3j9x2');
  });
});

describe('invalidation des pages publiques d’un restaurant', () => {
  it('demande une invalidation immédiate (aucun contenu périmé servi) de l’étiquette du restaurant', () => {
    expect(revalidateRestaurantPages('chez-awa-k3j9x2')).toBe(true);
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(revalidateTag).toHaveBeenCalledWith('restaurant:chez-awa-k3j9x2', { expire: 0 });
  });

  it('ne fait rien pour un identifiant absent ou invalide', () => {
    for (const slug of [null, undefined, '', 'A B', 'x'.repeat(100)]) {
      expect(revalidateRestaurantPages(slug)).toBe(false);
    }
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('un échec de l’invalidation ne fait jamais échouer l’opération appelante : journalisé sans donnée', () => {
    revalidateTag.mockImplementation(() => {
      throw new Error('Invariant: static generation store missing');
    });

    expect(revalidateRestaurantPages('chez-awa-k3j9x2')).toBe(false);
    expect(warn).toHaveBeenCalledWith('public_pages_revalidation_failed', { reason: 'Error' });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('chez-awa');
  });
});

describe('invalidation à partir de l’identifiant du restaurant (menus, photos, abonnement)', () => {
  function clientReturning(result: { data: { slug: string } | null; error: { code: string } | null }) {
    const maybeSingle = vi.fn().mockResolvedValue(result);
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    return { client: { from } as never, from, select, eq };
  }

  it('lit l’identifiant d’URL du restaurant avec le client de l’appelant, puis invalide', async () => {
    const { client, from, select, eq } = clientReturning({ data: { slug: 'chez-awa-k3j9x2' }, error: null });

    expect(await revalidateRestaurantPagesById(client, '11111111-1111-4111-8111-111111111111')).toBe(true);

    expect(from).toHaveBeenCalledWith('restaurants');
    expect(select).toHaveBeenCalledWith('slug');
    expect(eq).toHaveBeenCalledWith('id', '11111111-1111-4111-8111-111111111111');
    expect(revalidateTag).toHaveBeenCalledWith('restaurant:chez-awa-k3j9x2', { expire: 0 });
  });

  it('restaurant introuvable ou lecture refusée : rien n’est invalidé, aucune erreur', async () => {
    expect(await revalidateRestaurantPagesById(clientReturning({ data: null, error: null }).client, 'x')).toBe(false);
    expect(await revalidateRestaurantPagesById(clientReturning({ data: null, error: { code: '42501' } }).client, 'x')).toBe(false);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('public_pages_revalidation_failed', { reason: 'slug_lookup', sqlState: '42501' });
  });

  it('une exception de la lecture est absorbée', async () => {
    const client = { from: () => { throw new Error('réseau'); } } as never;
    expect(await revalidateRestaurantPagesById(client, 'x')).toBe(false);
  });
});
