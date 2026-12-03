import { createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import fr from '@/messages/fr.json';
import { fakeDb } from '../../__tests__/fake-db';

// Paiements (prompt 21) : remboursement encadré, filtres, détail et export.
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
  requirePermission,
  assertRestaurantOwnership: vi.fn(),
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));
const logError = vi.fn();
vi.mock('@/lib/security/logger', () => ({
  logger: { error: (...args: unknown[]) => logError(...args), warn: vi.fn(), info: vi.fn() },
}));

const refund = vi.fn();
let provider: { refund?: typeof refund } | undefined;
vi.mock('@/lib/payments/registry', () => ({
  getRegistry: async () => ({ get: () => provider }),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ namespace }: { namespace: string }) =>
    createTranslator({ locale: 'fr', messages: fr, namespace: namespace as 'admin' }),
}));
const recallSearch = vi.fn(async () => '');
vi.mock('../../services/search-memory', () => ({ recallSearch, rememberSearch: vi.fn() }));

const { refundPaymentAction } = await import('../actions/refund-payment');
const { exportPaymentsAction } = await import('../actions/export-payments');
const { listAdminPayments, getAdminPayment } = await import('../queries/list-payments');
const { parsePaymentFilters } = await import('../schemas/payment-filters');
const { refundState } = await import('../services/refund-state');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const REFUND = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';
const REASON = 'Paiement débité deux fois';

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  logError.mockReset();
  recallSearch.mockReset().mockResolvedValue('');
  refund.mockReset().mockResolvedValue({ providerRefundReference: 'rem_essai_1' });
  provider = { refund };
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: REFUND,
    roles: ['superadmin'],
    supabase: db.client,
  }));
  db.answer('payments.select', { data: { provider_code: 'mock' } });
  db.answer('rpc.admin_begin_refund', {
    data: {
      ok: true,
      refund_id: REFUND,
      amount_minor: 3000,
      currency_code: 'XOF',
      provider_reference: 'prov_essai_1',
      internal_reference: 'NR-ESSAI-1',
    },
  });
  db.answer('rpc.admin_record_refund_reference', { data: { ok: true } });
});

const code = (result: { ok: boolean; error?: { code: string } }) => (result.ok ? 'OK' : result.error?.code);
const rpcNames = () => db.rpcs.map((call) => call.name);
const run = () => refundPaymentAction({ paymentId: ID, reason: REASON });

describe('remboursement', () => {
  it('enregistre la demande, appelle le prestataire avec les montants de la base, puis garde sa référence', async () => {
    const result = await run();

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(rpcNames()).toEqual(['admin_begin_refund', 'admin_record_refund_reference']);
    expect(db.rpcs[0]?.args).toEqual({ p_payment_id: ID, p_reason: REASON });
    expect(refund).toHaveBeenCalledWith({
      internalReference: 'NR-ESSAI-1',
      providerReference: 'prov_essai_1',
      amountMinor: 3000,
      currencyCode: 'XOF',
    });
    expect(db.rpcs[1]?.args).toEqual({ p_refund_id: REFUND, p_provider_reference: 'rem_essai_1' });
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({ action: 'admin.payment_refund', outcome: 'success' });
  });

  it('un montant envoyé par le navigateur est refusé', async () => {
    const result = await refundPaymentAction({ paymentId: ID, reason: REASON, amountMinor: 1 });

    expect(code(result)).toBe('VALIDATION');
    expect(db.rpcs).toEqual([]);
    expect(refund).not.toHaveBeenCalled();
  });

  it('exige un motif', async () => {
    expect(code(await refundPaymentAction({ paymentId: ID, reason: '' }))).toBe('VALIDATION');
    expect(refund).not.toHaveBeenCalled();
  });

  it('prestataire sans remboursement : rien n’est enregistré ni appelé', async () => {
    provider = {};

    expect(await run()).toEqual({ ok: true, data: { outcome: 'refund_unsupported' } });
    expect(db.rpcs).toEqual([]);
  });

  it('paiement introuvable', async () => {
    db.answer('payments.select', { data: null });

    expect(await run()).toEqual({ ok: true, data: { outcome: 'not_found' } });
    expect(db.rpcs).toEqual([]);
  });

  it.each(['not_refundable', 'refund_in_progress'])(
    'demande refusée par la base (%s) : le prestataire n’est pas appelé',
    async (outcome) => {
      db.answer('rpc.admin_begin_refund', { data: { ok: false, code: outcome } });

      expect(await run()).toEqual({ ok: true, data: { outcome } });
      expect(refund).not.toHaveBeenCalled();
    },
  );

  it('échec de l’appel au prestataire : issue incertaine, la demande reste en attente', async () => {
    refund.mockRejectedValue(new Error('délai dépassé prov_essai_1'));

    expect(await run()).toEqual({ ok: true, data: { outcome: 'refund_uncertain' } });
    expect(rpcNames()).toEqual(['admin_begin_refund']);
    // Aucun détail du prestataire ne part dans les journaux.
    expect(JSON.stringify(logError.mock.calls)).not.toContain('prov_essai_1');
  });

  it('refus de la base : tracé, sans appel au prestataire', async () => {
    db.answer('rpc.admin_begin_refund', { error: { code: '42501' } });

    expect(code(await run())).toBe('FORBIDDEN');
    expect(refund).not.toHaveBeenCalled();
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({ action: 'admin.payment_refund', outcome: 'denied' });
  });
});

describe('ce qui reste à rembourser (affichage)', () => {
  const payment = { status: 'succeeded', amount_minor: 3000, provider_reference: 'p', refunds: [] };

  it.each([
    ['paiement confirmé', {}, { available: true, remainingMinor: 3000, pending: false }],
    ['paiement échoué', { status: 'failed' }, { available: false, remainingMinor: 3000, pending: false }],
    ['sans référence du prestataire', { provider_reference: null }, { available: false, remainingMinor: 3000, pending: false }],
    [
      'demande en attente',
      { refunds: [{ status: 'pending', amount_minor: 3000 }] },
      { available: false, remainingMinor: 0, pending: true },
    ],
    [
      'demande échouée, à refaire',
      { refunds: [{ status: 'failed', amount_minor: 3000 }] },
      { available: true, remainingMinor: 3000, pending: false },
    ],
    [
      'partiellement remboursé',
      { status: 'partially_refunded', refunds: [{ status: 'succeeded', amount_minor: 1000 }] },
      { available: true, remainingMinor: 2000, pending: false },
    ],
  ])('%s', (_name, change, expected) => {
    expect(refundState({ ...payment, ...change })).toEqual(expected);
  });
});

describe('liste, recherche par référence et détail', () => {
  it('la référence tapée est assainie et les filtres invalides ignorés', () => {
    const filters = parsePaymentFilters({ status: 'perdu', from: '1/1' }, 'NR-1),status.eq.(x');

    expect(filters.status).toBeUndefined();
    expect(filters.from).toBeUndefined();
    expect(filters.q).not.toMatch(/[(),*]/);
  });

  it('cherche dans les deux références, 20 par page', async () => {
    db.answer('payments.select', { data: [], count: 0 });

    await listAdminPayments(db.client as never, { q: 'NR-1', status: 'succeeded', page: 2 });

    const [call] = db.to('payments', 'select');
    expect(call?.filters).toEqual([
      ['eq', 'status', 'succeeded'],
      ['or', 'internal_reference.ilike.*NR-1*,provider_reference.ilike.*NR-1*'],
    ]);
    expect(call?.range).toEqual([20, 39]);
  });

  it('le détail rassemble l’historique, sans charge utile du prestataire', async () => {
    db.answer('payments.select', { data: { id: ID } });
    db.answer('payment_transactions.select', { data: [{ id: 't' }] });
    db.answer('refunds.select', { data: [{ id: 'r' }] });

    const payment = await getAdminPayment(db.client as never, ID);

    expect(payment).toMatchObject({ id: ID, transactions: [{ id: 't' }], refunds: [{ id: 'r' }] });
    for (const call of db.calls) expect(call.columns).not.toMatch(/payload|payer|phone|email/);
  });

  it('un identifiant malformé n’interroge pas la base', async () => {
    expect(await getAdminPayment(db.client as never, '1 or 1=1')).toBeNull();
    expect(db.calls).toEqual([]);
  });
});

describe('export CSV des paiements', () => {
  it('exporte références et montants, et trace sans la référence cherchée', async () => {
    recallSearch.mockResolvedValue('NR-ESSAI');
    db.answer('payments.select', {
      data: [
        {
          id: ID,
          internal_reference: 'NR-ESSAI-1',
          provider_reference: 'prov_essai_1',
          provider_code: 'mock',
          method: null,
          status: 'succeeded',
          amount_minor: 3000,
          currency_code: 'XOF',
          initiated_at: '2026-12-01T09:00:00Z',
          confirmed_at: '2026-12-01T09:01:00Z',
          currencies: { decimals: 0 },
        },
      ],
    });

    const result = await exportPaymentsAction({ locale: 'fr', query: { s: '1' } });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.content).toContain('NR-ESSAI-1;prov_essai_1;mock;');
    expect(result.data.content).toContain('3000;XOF;2026-12-01;2026-12-01');
    const logged = db.rpcs.find((call) => call.name === 'admin_log_export');
    expect(logged?.args).toMatchObject({ p_list: 'payments', p_rows: 1 });
    expect(JSON.stringify(logged?.args)).not.toContain('NR-ESSAI');
  });
});
