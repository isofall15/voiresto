import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMessages } from '@/i18n/messages';

vi.mock('server-only', () => ({}));

const logged: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
vi.mock('@/lib/security/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'info', event, fields }),
    warn: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'warn', event, fields }),
    error: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'error', event, fields }),
  },
}));

const { deliverPendingEmails, toDeliveryErrorCode, MAX_CONSECUTIVE_FAILURES } =
  await import('../services/email-delivery');

const EXPIRES = '2026-12-03T10:30:00.000Z';
const ADDRESS = 'awa.diop@exemple.test';

type Message = { to: string; subject: string; text: string };

type Item = {
  id: string;
  type?: string;
  payload?: unknown;
  locale?: string;
  email?: string;
  restaurant_name?: string | null;
};

function item(n: number, overrides: Partial<Item> = {}): Required<Item> {
  return {
    id: `73000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    type: 'subscription_expired',
    payload: { expires_at: EXPIRES },
    locale: 'fr',
    email: ADDRESS,
    restaurant_name: 'Chez Awa',
    ...overrides,
  };
}

type Marks = Array<{ id: string; sent: boolean; code: string | undefined }>;

/** Client administrateur de test : les lots de messages à réserver sont servis dans l'ordre ; les consignations sont relevées. */
function fakeAdmin(batches: Array<Required<Item>[]>, claimError?: { code: string }) {
  const marks: Marks = [];
  const claims: Array<Record<string, unknown>> = [];
  const queue = [...batches];
  const admin = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'claim_pending_emails') {
        claims.push(args);
        if (claimError) return { data: null, error: claimError };
        return { data: queue.shift() ?? [], error: null };
      }
      if (name === 'mark_email_delivery') {
        marks.push({
          id: String(args.p_id),
          sent: args.p_sent === true,
          code: typeof args.p_error_code === 'string' ? args.p_error_code : undefined,
        });
        return { data: null, error: null };
      }
      return { data: null, error: { code: 'XX000' } };
    }),
  };
  return { admin: admin as never, marks, claims };
}

const fr = await loadMessages('fr');
const base = {
  loadMessages: async () => fr,
  siteUrl: 'https://nearesto.test',
};

beforeEach(() => {
  logged.length = 0;
});

describe('toDeliveryErrorCode : un code, jamais le message (qui peut citer l’adresse)', () => {
  it('prend le code de la bibliothèque d’envoi, sinon le code de réponse SMTP, sinon un code générique', () => {
    expect(toDeliveryErrorCode({ code: 'ECONNECTION', message: `connexion à ${ADDRESS}` })).toBe(
      'smtp_econnection',
    );
    expect(toDeliveryErrorCode({ code: 'EAUTH' })).toBe('smtp_eauth');
    expect(toDeliveryErrorCode({ responseCode: 550, message: `refusé ${ADDRESS}` })).toBe(
      'smtp_550',
    );
    expect(toDeliveryErrorCode(new Error(`panne ${ADDRESS}`))).toBe('send_failed');
    expect(toDeliveryErrorCode('texte')).toBe('send_failed');
    expect(toDeliveryErrorCode(null)).toBe('send_failed');
    expect(toDeliveryErrorCode({ code: 'pas un code ! avec des espaces' })).toBe('send_failed');
    expect(toDeliveryErrorCode({ responseCode: 9999 })).toBe('send_failed');
  });

  it('ne laisse passer que des codes au format accepté par la base', () => {
    for (const error of [{ code: 'ETIMEDOUT' }, { responseCode: 421 }, new Error('x'), {}]) {
      expect(toDeliveryErrorCode(error)).toMatch(/^[a-z0-9_]{1,60}$/);
    }
  });
});

describe('deliverPendingEmails : envoi des e-mails en attente', () => {
  it('compose, envoie puis consigne chaque message dans sa langue', async () => {
    const send = vi.fn<(message: Message) => Promise<void>>(async () => undefined);
    const { admin, marks, claims } = fakeAdmin([[item(1), item(2, { locale: 'en' })]]);
    const result = await deliverPendingEmails({
      ...base,
      admin,
      mailer: { send },
      loadMessages: loadMessages,
    });

    expect(claims).toEqual([{ p_batch_size: 50, p_lease_minutes: 15, p_max_attempts: 5 }]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0]).toMatchObject({ to: ADDRESS });
    expect(send.mock.calls[0]?.[0].subject).toContain('a expiré');
    expect(send.mock.calls[1]?.[0].subject).toContain('has expired');
    expect(marks).toEqual([
      { id: item(1).id, sent: true, code: undefined },
      { id: item(2).id, sent: true, code: undefined },
    ]);
    expect(result).toMatchObject({ claimed: 2, sent: 2, failed: 0, truncated: false });
  });

  it('un échec d’envoi est consigné avec un CODE ; la suite du lot est envoyée', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error(`refus pour ${ADDRESS}`), { code: 'EENVELOPE' }),
      )
      .mockResolvedValue(undefined);
    const { admin, marks } = fakeAdmin([[item(1), item(2)]]);
    const result = await deliverPendingEmails({ ...base, admin, mailer: { send } });
    expect(marks).toEqual([
      { id: item(1).id, sent: false, code: 'smtp_eenvelope' },
      { id: item(2).id, sent: true, code: undefined },
    ]);
    expect(result).toMatchObject({ sent: 1, failed: 1, errorCodes: ['smtp_eenvelope'] });
  });

  it('un message de type inconnu ou aux paramètres inutilisables n’est pas envoyé : il est consigné en échec', async () => {
    const send = vi.fn<(message: Message) => Promise<void>>(async () => undefined);
    const { admin, marks } = fakeAdmin([
      [item(1, { type: 'restaurant_reactivated' }), item(2, { payload: { days: 3 } }), item(3)],
    ]);
    const result = await deliverPendingEmails({ ...base, admin, mailer: { send } });
    expect(send).toHaveBeenCalledTimes(1);
    expect(marks.map((mark) => mark.code)).toEqual([
      'unsupported_message',
      'unsupported_message',
      undefined,
    ]);
    expect(result).toMatchObject({ sent: 1, failed: 2 });
  });

  it('une langue inconnue retombe sur le français', async () => {
    const send = vi.fn<(message: Message) => Promise<void>>(async () => undefined);
    const { admin } = fakeAdmin([[item(1, { locale: 'zz' })]]);
    await deliverPendingEmails({ ...base, admin, mailer: { send } });
    expect(send.mock.calls[0]?.[0].subject).toContain('a expiré');
  });

  it(`s’arrête après ${MAX_CONSECUTIVE_FAILURES} échecs de suite (serveur d’envoi probablement indisponible) : le bail rendra les autres plus tard`, async () => {
    const send = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'ECONNECTION' }));
    const { admin, marks } = fakeAdmin([[item(1), item(2), item(3), item(4), item(5)]]);
    const result = await deliverPendingEmails({ ...base, admin, mailer: { send } });
    expect(send).toHaveBeenCalledTimes(MAX_CONSECUTIVE_FAILURES);
    expect(marks).toHaveLength(MAX_CONSECUTIVE_FAILURES);
    expect(result).toMatchObject({ failed: MAX_CONSECUTIVE_FAILURES, truncated: true });
  });

  it('un succès remet à zéro le compte des échecs de suite', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('a'))
      .mockRejectedValueOnce(new Error('b'))
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('c'))
      .mockRejectedValueOnce(new Error('d'))
      .mockResolvedValue(undefined);
    const { admin } = fakeAdmin([[item(1), item(2), item(3), item(4), item(5), item(6)]]);
    const result = await deliverPendingEmails({ ...base, admin, mailer: { send } });
    expect(send).toHaveBeenCalledTimes(6);
    expect(result).toMatchObject({ sent: 2, failed: 4, truncated: false });
  });

  it('enchaîne les lots pleins, puis s’arrête au premier lot incomplet', async () => {
    const send = vi.fn<(message: Message) => Promise<void>>(async () => undefined);
    const { admin, claims } = fakeAdmin([[item(1), item(2)], [item(3), item(4)], [item(5)]]);
    const result = await deliverPendingEmails({ ...base, admin, mailer: { send }, batchSize: 2 });
    expect(claims).toHaveLength(3);
    expect(result).toMatchObject({ claimed: 5, sent: 5, truncated: false });
  });

  it('s’arrête au nombre maximal de lots ou à l’heure limite, et le dit', async () => {
    const send = vi.fn<(message: Message) => Promise<void>>(async () => undefined);
    const full = () => [item(1), item(2)];
    const limited = fakeAdmin([full(), full(), full(), full()]);
    const byBatches = await deliverPendingEmails({
      ...base,
      admin: limited.admin,
      mailer: { send },
      batchSize: 2,
      maxBatches: 2,
    });
    expect(limited.claims).toHaveLength(2);
    expect(byBatches.truncated).toBe(true);

    const late = fakeAdmin([full()]);
    const byTime = await deliverPendingEmails({
      ...base,
      admin: late.admin,
      mailer: { send },
      batchSize: 2,
      deadlineMs: 10,
      now: () => 20,
    });
    expect(late.claims).toHaveLength(0);
    expect(byTime.truncated).toBe(true);
  });

  it('une panne de la réservation est rapportée par son code, sans exception ni envoi', async () => {
    const send = vi.fn<(message: Message) => Promise<void>>(async () => undefined);
    const { admin } = fakeAdmin([], { code: '57014' });
    const result = await deliverPendingEmails({ ...base, admin, mailer: { send } });
    expect(result.rpcError).toBe('57014');
    expect(send).not.toHaveBeenCalled();
  });

  it('refuse une réservation de forme inattendue', async () => {
    const send = vi.fn<(message: Message) => Promise<void>>(async () => undefined);
    const broken = {
      rpc: vi.fn(async () => ({ data: [{ id: 'pas-un-uuid' }], error: null })),
    } as never;
    const result = await deliverPendingEmails({ ...base, admin: broken, mailer: { send } });
    expect(result.rpcError).toBe('invalid_claim');
    expect(send).not.toHaveBeenCalled();
  });

  it('ne journalise JAMAIS l’adresse du destinataire ni le nom du restaurant', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error(`refus pour ${ADDRESS}`), { code: 'EENVELOPE' }),
      )
      .mockResolvedValue(undefined);
    const { admin } = fakeAdmin([[item(1), item(2)]]);
    await deliverPendingEmails({ ...base, admin, mailer: { send } });
    const text = JSON.stringify(logged);
    expect(text).not.toContain(ADDRESS);
    expect(text).not.toContain('Chez Awa');
    expect(logged.some((entry) => entry.event === 'notification_email_failed')).toBe(true);
  });

  it('si la base ne confirme pas la consignation, le message n’est pas perdu : l’erreur est journalisée (le bail le rendra)', async () => {
    const send = vi.fn<(message: Message) => Promise<void>>(async () => undefined);
    const admin = {
      rpc: vi.fn(async (name: string) =>
        name === 'claim_pending_emails'
          ? { data: [item(1)], error: null }
          : { data: null, error: { code: '57014' } },
      ),
    } as never;
    const result = await deliverPendingEmails({ ...base, admin, mailer: { send } });
    expect(result.sent).toBe(1);
    expect(logged.some((entry) => entry.event === 'notification_email_mark_failed')).toBe(true);
  });
});
