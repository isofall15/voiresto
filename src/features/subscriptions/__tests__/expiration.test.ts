import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const errors: Array<{ event: string; fields: Record<string, unknown> }> = [];
vi.mock('@/lib/security/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: (event: string, fields: Record<string, unknown>) => errors.push({ event, fields }),
  },
}));

const { expireDueSubscriptions } = await import('../services/expiration');

type RpcCall = { name: string; args: Record<string, unknown> };
type Reply = { data: unknown; error: { code?: string } | null };

/** Client administrateur de test : chaque appel `rpc` consomme la réponse suivante de la file et est consigné. */
function fakeAdmin(replies: Reply[]) {
  const calls: RpcCall[] = [];
  const admin = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return replies.shift() ?? { data: null, error: { code: 'XX000' } };
    }),
  };
  return { admin: admin as never, calls };
}

const ID_A = '71000000-0000-4000-8000-000000000001';
const ID_B = '71000000-0000-4000-8000-000000000002';

function batch(overrides: Record<string, unknown> = {}): Reply {
  return {
    data: {
      scanned: 0,
      processed: 0,
      failed: 0,
      failed_ids: [],
      error_codes: [],
      slugs: [],
      ...overrides,
    },
    error: null,
  };
}

beforeEach(() => {
  errors.length = 0;
});

describe('expireDueSubscriptions : boucle par lots bornés', () => {
  it('s’arrête dès qu’un lot n’est pas plein : rien d’autre à traiter', async () => {
    const { admin, calls } = fakeAdmin([
      batch({ scanned: 2, processed: 2, slugs: ['a-resto', 'b-resto'] }),
    ]);
    const result = await expireDueSubscriptions(admin, { requestId: 'req_1', batchSize: 5 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      name: 'expire_due_subscriptions',
      args: { p_batch_size: 5, p_exclude: [], p_request_id: 'req_1' },
    });
    expect(result).toMatchObject({ processed: 2, failed: 0, batches: 1, truncated: false });
    expect(result.slugs).toEqual(['a-resto', 'b-resto']);
    expect(result.rpcError).toBeUndefined();
  });

  it('enchaîne les lots pleins jusqu’au lot incomplet et additionne les résultats', async () => {
    const { admin, calls } = fakeAdmin([
      batch({ scanned: 2, processed: 2, slugs: ['un'] }),
      batch({ scanned: 2, processed: 2, slugs: ['deux'] }),
      batch({ scanned: 1, processed: 1, slugs: ['trois'] }),
    ]);
    const result = await expireDueSubscriptions(admin, { requestId: 'req_2', batchSize: 2 });
    expect(calls).toHaveLength(3);
    expect(result).toMatchObject({ processed: 5, batches: 3, truncated: false });
    expect(result.slugs).toEqual(['un', 'deux', 'trois']);
  });

  it('une ligne en échec est EXCLUE du reste de l’exécution (elle ne bloque pas les suivantes) et ses codes sont conservés', async () => {
    const { admin, calls } = fakeAdmin([
      batch({ scanned: 2, processed: 1, failed: 1, failed_ids: [ID_A], error_codes: ['P0001'] }),
      batch({
        scanned: 2,
        processed: 1,
        failed: 1,
        failed_ids: [ID_B],
        error_codes: ['P0001', '23514'],
      }),
      batch({ scanned: 0 }),
    ]);
    const result = await expireDueSubscriptions(admin, { requestId: 'req_3', batchSize: 2 });
    expect(calls[0]?.args.p_exclude).toEqual([]);
    expect(calls[1]?.args.p_exclude).toEqual([ID_A]);
    expect(calls[2]?.args.p_exclude).toEqual([ID_A, ID_B]);
    expect(result).toMatchObject({ processed: 2, failed: 2 });
    expect(result.errorCodes.sort()).toEqual(['23514', 'P0001']);
  });

  it('s’arrête au nombre maximal de lots et le dit (« truncated ») : la suite sera traitée à la prochaine exécution', async () => {
    const full = () => batch({ scanned: 3, processed: 3 });
    const { admin, calls } = fakeAdmin([full(), full(), full(), full()]);
    const result = await expireDueSubscriptions(admin, {
      requestId: 'req_4',
      batchSize: 3,
      maxBatches: 2,
    });
    expect(calls).toHaveLength(2);
    expect(result).toMatchObject({ processed: 6, batches: 2, truncated: true });
  });

  it('n’ouvre plus de lot passé l’heure limite et le dit', async () => {
    let clock = 1_000;
    const { admin, calls } = fakeAdmin([
      batch({ scanned: 2, processed: 2 }),
      batch({ scanned: 2 }),
    ]);
    const result = await expireDueSubscriptions(admin, {
      requestId: 'req_5',
      batchSize: 2,
      deadlineMs: 1_500,
      now: () => {
        clock += 400;
        return clock;
      },
    });
    expect(calls).toHaveLength(1);
    expect(result).toMatchObject({ processed: 2, truncated: true });
  });

  it('une panne de la base n’est PAS une exception : le code est rapporté, l’appelant continue ses autres étapes', async () => {
    const { admin } = fakeAdmin([{ data: null, error: { code: '57014' } }]);
    const result = await expireDueSubscriptions(admin, { requestId: 'req_6' });
    expect(result.rpcError).toBe('57014');
    expect(result.truncated).toBe(false);
    expect(errors).toEqual([
      {
        event: 'subscription_expiration_failed',
        fields: { sqlState: '57014', requestId: 'req_6' },
      },
    ]);
  });

  it('une réponse qui n’a pas la forme attendue est refusée (jamais crue sur parole)', async () => {
    const { admin } = fakeAdmin([{ data: { scanned: 'beaucoup' }, error: null }]);
    const result = await expireDueSubscriptions(admin, { requestId: 'req_7' });
    expect(result.rpcError).toBe('invalid_response');
    expect(result.processed).toBe(0);
  });

  it('les lots déjà traités avant une panne restent comptés', async () => {
    const { admin } = fakeAdmin([
      batch({ scanned: 2, processed: 2, slugs: ['ok'] }),
      { data: null, error: { code: '08006' } },
    ]);
    const result = await expireDueSubscriptions(admin, { requestId: 'req_8', batchSize: 2 });
    expect(result).toMatchObject({ processed: 2, rpcError: '08006' });
    expect(result.slugs).toEqual(['ok']);
  });
});
