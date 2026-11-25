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

const { enqueueExpiryReminders } = await import('../services/reminders');

type Reply = { data: unknown; error: { code?: string } | null };

function fakeAdmin(replies: Reply[]) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return replies.shift() ?? { data: null, error: { code: 'XX000' } };
    }),
  };
  return { admin: admin as never, calls };
}

const reply = (candidates: number, created: number): Reply => ({
  data: { candidates, created },
  error: null,
});

beforeEach(() => {
  errors.length = 0;
});

describe('enqueueExpiryReminders : rappels J-7, J-3 et J-1', () => {
  it('un seul appel quand la base n’a plus de nouveau rappel à créer', async () => {
    const { admin, calls } = fakeAdmin([reply(3, 6)]);
    const result = await enqueueExpiryReminders(admin, { batchSize: 10 });
    expect(calls).toEqual([{ name: 'enqueue_expiry_reminders', args: { p_limit: 10 } }]);
    expect(result).toEqual({ created: 6, batches: 1 });
  });

  it('boucle tant que les lots sont pleins, puis s’arrête au premier lot incomplet', async () => {
    const { admin, calls } = fakeAdmin([reply(2, 4), reply(2, 4), reply(1, 2)]);
    const result = await enqueueExpiryReminders(admin, { batchSize: 2 });
    expect(calls).toHaveLength(3);
    expect(result).toEqual({ created: 10, batches: 3 });
  });

  it('rejouée juste après, la base ne crée plus rien : zéro doublon', async () => {
    const { admin } = fakeAdmin([reply(0, 0)]);
    expect(await enqueueExpiryReminders(admin)).toEqual({ created: 0, batches: 1 });
  });

  it('borne le nombre de lots d’une exécution', async () => {
    const { admin, calls } = fakeAdmin(Array.from({ length: 10 }, () => reply(5, 10)));
    const result = await enqueueExpiryReminders(admin, { batchSize: 5, maxBatches: 3 });
    expect(calls).toHaveLength(3);
    expect(result.created).toBe(30);
  });

  it('une panne de la base est rapportée par son code, sans exception, les lots déjà faits restent comptés', async () => {
    const { admin } = fakeAdmin([reply(2, 4), { data: null, error: { code: '57014' } }]);
    const result = await enqueueExpiryReminders(admin, { batchSize: 2 });
    expect(result).toEqual({ created: 4, batches: 1, rpcError: '57014' });
    expect(errors).toEqual([{ event: 'expiry_reminders_failed', fields: { sqlState: '57014' } }]);
  });

  it('refuse une réponse de forme inattendue', async () => {
    const { admin } = fakeAdmin([{ data: { created: 'beaucoup' }, error: null }]);
    expect((await enqueueExpiryReminders(admin)).rpcError).toBe('invalid_response');
  });
});
