import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/security/errors';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const NEW_ID = '44444444-4444-4444-8444-444444444444';
const COUNTRY_ID = '11111111-1111-4111-8111-111111111111';
const UNIT_ID = '22222222-2222-4222-8222-222222222222';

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

// Client Supabase DE L'UTILISATEUR : un double qui enregistre chaque requête et rend les résultats prévus par le test.
type Call = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };
type Outcome = { data?: unknown; error?: { code: string; message: string } | null };
let calls: Call[];
let outcomes: Record<string, Outcome[]>;

function nextOutcome(key: string): Outcome {
  const queue = outcomes[key] ?? [];
  const outcome = queue.length > 1 ? queue.shift() : queue[0];
  return { data: null, error: null, ...(outcome ?? {}) };
}

function builder(table: string, op: string, payload?: unknown) {
  const call: Call = { table, op, payload, filters: [] };
  calls.push(call);
  const settle = () => nextOutcome(`${table}.${op}`);
  const chain: Record<string, unknown> = {
    eq: (column: string, value: unknown) => {
      call.filters.push([column, value]);
      return chain;
    },
    select: () => chain,
    single: async () => settle(),
    maybeSingle: async () => settle(),
    then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) =>
      Promise.resolve(settle()).then(resolve, reject),
  };
  return chain;
}

const supabase = {
  from: (table: string) => ({
    insert: (payload: unknown) => builder(table, 'insert', payload),
    update: (payload: unknown) => builder(table, 'update', payload),
    delete: () => builder(table, 'delete'),
    select: () => builder(table, 'select'),
  }),
};

const requireUser = vi.fn();
const requireRole = vi.fn();
const assertRestaurantOwnership = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser,
  requireRole,
  requirePermission: vi.fn(),
  assertRestaurantOwnership,
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const resolveRestaurantLocation = vi.fn();
vi.mock('../services/location', () => ({ resolveRestaurantLocation }));

const markPendingPayment = vi.fn();
const discardDraftRestaurant = vi.fn();
const archiveOwnedRestaurant = vi.fn();
const purgeRestaurant = vi.fn();
vi.mock('../services/restaurant-status', () => ({
  markPendingPayment,
  discardDraftRestaurant,
  archiveOwnedRestaurant,
  purgeRestaurant,
  OWNER_ARCHIVABLE_STATUSES: ['draft', 'pending_payment', 'active', 'inactive'],
}));

const { createRestaurantAction } = await import('../actions/create-restaurant');
const { updateRestaurantAction } = await import('../actions/update-restaurant');
const { archiveRestaurantAction } = await import('../actions/archive-restaurant');
const { deleteRestaurantAction } = await import('../actions/delete-restaurant');
const { saveRestaurantDraftAction, deleteRestaurantDraftAction } = await import('../actions/restaurant-draft');

const fields = {
  name: 'Chez Awa',
  description: '',
  phoneCountryCode: '221',
  phoneNumber: '771234567',
  countryId: COUNTRY_ID,
  unitIds: [UNIT_ID],
  manualLocality: '',
  neighborhood: 'Médina',
  latitude: 14.6937,
  longitude: -17.4441,
};

const location = {
  slots: { regionId: UNIT_ID, departmentId: null, arrondissementId: null, communeId: null, localityId: null },
  timezone: 'Africa/Dakar',
  warnings: [],
};

const callsTo = (table: string, op: string) => calls.filter((call) => call.table === table && call.op === op);

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  calls = [];
  outcomes = { 'restaurants.insert': [{ data: { id: NEW_ID } }] };
  requireUser.mockReset().mockResolvedValue({ userId: USER_ID, roles: ['restaurateur'], supabase });
  requireRole.mockReset().mockResolvedValue({ userId: USER_ID, roles: ['restaurateur'], supabase });
  assertRestaurantOwnership.mockReset().mockResolvedValue(undefined);
  auditLog.mockReset().mockResolvedValue(true);
  resolveRestaurantLocation.mockReset().mockResolvedValue(location);
  markPendingPayment.mockReset().mockResolvedValue(true);
  discardDraftRestaurant.mockReset().mockResolvedValue(undefined);
  archiveOwnedRestaurant.mockReset().mockResolvedValue(true);
  purgeRestaurant.mockReset().mockResolvedValue('deleted');
});

describe('createRestaurantAction : création', () => {
  it('écrit un brouillon pour le propriétaire de la SESSION, puis le passe en attente de paiement', async () => {
    const result = await createRestaurantAction(fields);

    expect(result).toMatchObject({ ok: true, data: { restaurantId: NEW_ID } });
    const [insert] = callsTo('restaurants', 'insert');
    expect(insert?.payload).toMatchObject({
      owner_id: USER_ID,
      name: 'Chez Awa',
      region_id: UNIT_ID,
      phone_country_code: '221',
      phone_number: '771234567',
      timezone: 'Africa/Dakar',
    });
    // Jamais de statut ni de visibilité dans l'écriture du client : la base impose « brouillon », non visible.
    expect(insert?.payload).not.toHaveProperty('status');
    expect(insert?.payload).not.toHaveProperty('is_publicly_visible');
    expect((insert?.payload as { slug: string }).slug).toMatch(/^chez-awa-[a-z0-9]{6}$/);
    expect(requireRole).toHaveBeenCalledWith('restaurateur');
    expect(markPendingPayment).toHaveBeenCalledWith(NEW_ID);
    expect(callsTo('restaurant_drafts', 'delete')[0]?.filters).toEqual([['owner_id', USER_ID]]);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'restaurant.create', resourceType: 'restaurant', resourceId: NEW_ID, outcome: 'success' }),
    );
  });

  it.each([
    ['ownerId', 'autre'],
    ['owner_id', '99999999-9999-4999-8999-999999999999'],
    ['status', 'active'],
    ['isPubliclyVisible', true],
    ['slug', 'mon-slug'],
  ])('un champ « %s » envoyé par le navigateur est refusé : rien n’est créé', async (name, value) => {
    const result = await createRestaurantAction({ ...fields, [name]: value });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(callsTo('restaurants', 'insert')).toHaveLength(0);
    expect(markPendingPayment).not.toHaveBeenCalled();
  });

  it('tous les champs obligatoires sont exigés côté serveur', async () => {
    for (const field of ['name', 'phoneCountryCode', 'phoneNumber', 'countryId', 'neighborhood', 'latitude', 'longitude']) {
      const input: Record<string, unknown> = { ...fields };
      delete input[field];

      const result = await createRestaurantAction(input);

      expect(result, field).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
    expect(callsTo('restaurants', 'insert')).toHaveLength(0);
  });

  it('une chaîne géographique incohérente est refusée avec des codes par champ : rien n’est écrit', async () => {
    resolveRestaurantLocation.mockRejectedValue(new ValidationError({ 'unitIds.0': ['wrong_parent'] }));

    const result = await createRestaurantAction(fields);

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { 'unitIds.0': ['wrong_parent'] } } });
    expect(callsTo('restaurants', 'insert')).toHaveLength(0);
  });

  it('seul un restaurateur crée un restaurant (rôle exigé avant toute lecture)', async () => {
    requireRole.mockRejectedValue(new ForbiddenError('Rôle « restaurateur » requis'));

    const result = await createRestaurantAction(fields);

    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(callsTo('restaurants', 'insert')).toHaveLength(0);
    expect(resolveRestaurantLocation).not.toHaveBeenCalled();
  });

  it('un identifiant d’URL déjà pris est retiré au sort de nouveau', async () => {
    outcomes['restaurants.insert'] = [
      { error: { code: '23505', message: 'duplicate key value violates unique constraint "restaurants_slug_key"' } },
      { data: { id: NEW_ID } },
    ];

    const result = await createRestaurantAction(fields);

    expect(result).toMatchObject({ ok: true });
    const slugs = callsTo('restaurants', 'insert').map((call) => (call.payload as { slug: string }).slug);
    expect(slugs).toHaveLength(2);
    expect(slugs[0]).not.toBe(slugs[1]);
  });

  it('la RLS refuse (compte suspendu...) : « interdit », sans détail', async () => {
    outcomes['restaurants.insert'] = [{ error: { code: '42501', message: 'new row violates row-level security policy' } }];

    const result = await createRestaurantAction(fields);

    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(JSON.stringify(result)).not.toContain('row-level');
  });

  it('si le passage en attente de paiement échoue, le brouillon créé est supprimé (aucun doublon à la nouvelle tentative)', async () => {
    markPendingPayment.mockResolvedValue(false);

    const result = await createRestaurantAction(fields);

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(discardDraftRestaurant).toHaveBeenCalledWith(NEW_ID);
    expect(callsTo('restaurant_drafts', 'delete')).toHaveLength(0);
  });

  it('ne consigne ni le nom, ni le téléphone, ni la position dans l’audit', async () => {
    await createRestaurantAction(fields);

    const text = JSON.stringify(auditLog.mock.calls);
    for (const secret of ['Chez Awa', '771234567', '14.6937', 'Médina']) expect(text).not.toContain(secret);
  });
});

describe('updateRestaurantAction : modification', () => {
  const input = { restaurantId: RESTAURANT_ID, ...fields };

  beforeEach(() => {
    outcomes['restaurants.update'] = [{ data: { id: RESTAURANT_ID, status: 'pending_payment' } }];
  });

  it('vérifie la propriété par la garde, puis modifie ce restaurant sous la RLS', async () => {
    const result = await updateRestaurantAction(input);

    expect(result).toMatchObject({ ok: true, data: { restaurantId: RESTAURANT_ID } });
    expect(assertRestaurantOwnership).toHaveBeenCalledWith(expect.anything(), RESTAURANT_ID);
    const [update] = callsTo('restaurants', 'update');
    expect(update?.filters).toEqual([['id', RESTAURANT_ID]]);
    for (const reserved of ['status', 'owner_id', 'is_publicly_visible', 'slug', 'published_at']) {
      expect(update?.payload).not.toHaveProperty(reserved);
    }
    expect(markPendingPayment).not.toHaveBeenCalled();
  });

  it('le texte alternatif des photos suit le nom du restaurant', async () => {
    await updateRestaurantAction(input);

    const [alt] = callsTo('restaurant_photos', 'update');
    expect(alt?.payload).toEqual({ alt_text: 'Chez Awa' });
    expect(alt?.filters).toEqual([['restaurant_id', RESTAURANT_ID]]);
  });

  it('le restaurant d’un autre (ou inexistant) répond « introuvable » : rien n’est modifié', async () => {
    assertRestaurantOwnership.mockRejectedValue(new NotFoundError('Restaurant introuvable'));

    const result = await updateRestaurantAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(calls).toHaveLength(0);
    expect(resolveRestaurantLocation).not.toHaveBeenCalled();
  });

  it('un restaurant suspendu ou archivé (la RLS ne modifie aucune ligne) répond « interdit »', async () => {
    outcomes['restaurants.update'] = [{ data: null }];

    const result = await updateRestaurantAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it.each(['status', 'ownerId', 'isPubliclyVisible'])('un champ « %s » est refusé, jamais appliqué', async (name) => {
    const result = await updateRestaurantAction({ ...input, [name]: 'active' });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(callsTo('restaurants', 'update')).toHaveLength(0);
  });

  it('un brouillon (création interrompue) passe en attente de paiement dès que la fiche est complète', async () => {
    outcomes['restaurants.update'] = [{ data: { id: RESTAURANT_ID, status: 'draft' } }];

    const result = await updateRestaurantAction(input);

    expect(result).toMatchObject({ ok: true });
    expect(markPendingPayment).toHaveBeenCalledWith(RESTAURANT_ID);
  });
});

describe('archiveRestaurantAction : suppression logique', () => {
  it('exige la confirmation explicite : sans elle, rien n’est archivé', async () => {
    for (const confirm of [undefined, false]) {
      const result = await archiveRestaurantAction({ restaurantId: RESTAURANT_ID, confirm });
      expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
    expect(archiveOwnedRestaurant).not.toHaveBeenCalled();
  });

  it('archive le restaurant du propriétaire et le consigne dans l’audit', async () => {
    const result = await archiveRestaurantAction({ restaurantId: RESTAURANT_ID, confirm: true });

    expect(result).toEqual({ ok: true, data: { restaurantId: RESTAURANT_ID } });
    expect(assertRestaurantOwnership).toHaveBeenCalledWith(expect.anything(), RESTAURANT_ID);
    expect(archiveOwnedRestaurant).toHaveBeenCalledWith(RESTAURANT_ID);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'restaurant.archive', resourceId: RESTAURANT_ID, actorId: USER_ID, outcome: 'success' }),
    );
  });

  it('le restaurant d’un autre : « introuvable », rien n’est archivé, le refus est consigné', async () => {
    assertRestaurantOwnership.mockRejectedValue(new NotFoundError('Restaurant introuvable'));

    const result = await archiveRestaurantAction({ restaurantId: RESTAURANT_ID, confirm: true });

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(archiveOwnedRestaurant).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'restaurant.archive', outcome: 'denied' }));
  });

  it('un restaurant suspendu ou déjà archivé n’est pas archivable : « interdit »', async () => {
    archiveOwnedRestaurant.mockResolvedValue(false);

    const result = await archiveRestaurantAction({ restaurantId: RESTAURANT_ID, confirm: true });

    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });
});

describe('deleteRestaurantAction : suppression définitive réservée au superadministrateur', () => {
  const input = { restaurantId: RESTAURANT_ID, confirm: true };

  it('exige le rôle « superadmin » (jamais le propriétaire, ni un simple administrateur)', async () => {
    requireRole.mockRejectedValue(new ForbiddenError('Rôle « superadmin » requis'));

    const result = await deleteRestaurantAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(requireRole).toHaveBeenCalledWith('superadmin');
    expect(purgeRestaurant).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'restaurant.delete', outcome: 'denied' }));
  });

  it('supprime et consigne l’opération', async () => {
    requireRole.mockResolvedValue({ userId: USER_ID, roles: ['superadmin'], supabase });

    const result = await deleteRestaurantAction(input);

    expect(result).toEqual({ ok: true, data: { restaurantId: RESTAURANT_ID } });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'restaurant.delete', resourceId: RESTAURANT_ID, actorRole: 'superadmin', outcome: 'success' }),
    );
  });

  it.each([
    ['not_found', 'NOT_FOUND'],
    ['not_archived', 'FORBIDDEN'],
    ['blocked', 'FORBIDDEN'],
  ])('résultat « %s » : réponse %s', async (purge, code) => {
    requireRole.mockResolvedValue({ userId: USER_ID, roles: ['superadmin'], supabase });
    purgeRestaurant.mockResolvedValue(purge);

    const result = await deleteRestaurantAction(input);

    expect(result).toMatchObject({ ok: false, error: { code } });
  });

  it('exige la confirmation explicite', async () => {
    requireRole.mockResolvedValue({ userId: USER_ID, roles: ['superadmin'], supabase });

    const result = await deleteRestaurantAction({ restaurantId: RESTAURANT_ID });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(purgeRestaurant).not.toHaveBeenCalled();
  });
});

describe('brouillon de l’assistant', () => {
  const draft = { step: 2, data: { name: 'Chez Awa', phoneCountry: 'SN' } };

  it('met à jour le brouillon du restaurateur connecté, sans jamais écrire le propriétaire', async () => {
    outcomes['restaurant_drafts.update'] = [{ data: [{ owner_id: USER_ID }] }];

    const result = await saveRestaurantDraftAction(draft);

    expect(result).toEqual({ ok: true, data: { saved: true } });
    const [update] = callsTo('restaurant_drafts', 'update');
    expect(update?.payload).toEqual({ step: 2, data: draft.data });
    expect(update?.filters).toEqual([['owner_id', USER_ID]]);
    expect(callsTo('restaurant_drafts', 'insert')).toHaveLength(0);
  });

  it('crée le brouillon s’il n’existe pas encore, avec le propriétaire de la session', async () => {
    outcomes['restaurant_drafts.update'] = [{ data: [] }];

    await saveRestaurantDraftAction(draft);

    expect(callsTo('restaurant_drafts', 'insert')[0]?.payload).toEqual({ owner_id: USER_ID, step: 2, data: draft.data });
  });

  it('refuse un propriétaire ou un statut envoyé par le navigateur', async () => {
    for (const extra of [{ ownerId: 'x' }, { owner_id: USER_ID }, { status: 'active' }]) {
      const result = await saveRestaurantDraftAction({ ...draft, ...extra });
      expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
    expect(calls).toHaveLength(0);
  });

  it('efface uniquement le brouillon de la session', async () => {
    const result = await deleteRestaurantDraftAction({});

    expect(result).toEqual({ ok: true, data: { deleted: true } });
    expect(callsTo('restaurant_drafts', 'delete')[0]?.filters).toEqual([['owner_id', USER_ID]]);
  });
});
