import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const revalidateRestaurantPages = vi.fn();
vi.mock('@/lib/cache/restaurant-pages', () => ({ revalidateRestaurantPages }));
vi.mock('@/lib/env/client', () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://nearesto.test' },
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/env/server', () => ({ serverEnv: {} }));
vi.mock('@/i18n/messages', () => ({ loadMessages: vi.fn(async () => ({})) }));

const deliverPendingEmails = vi.fn();
vi.mock('@/features/notifications/services/email-delivery', () => ({ deliverPendingEmails }));
const getMailer = vi.fn();
vi.mock('@/features/notifications/services/smtp-transport', () => ({ getMailer }));

const { runExpirationJob, EXPIRATION_JOB_NAME } = await import('../services/expiration-job');

type Handler = (args: Record<string, unknown>) => {
  data: unknown;
  error: { code?: string } | null;
};

/** Client administrateur de test : un gestionnaire par fonction SQL, tous les appels sont consignés. */
function fakeAdmin(handlers: Record<string, Handler>) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      const handler = handlers[name];
      return handler ? handler(args) : { data: null, error: { code: 'XX000' } };
    }),
  };
  return { admin: admin as never, calls };
}

const ok = (data: unknown) => ({ data, error: null });
const RUN_ID = '72000000-0000-4000-8000-000000000001';
const MAILER = { send: vi.fn() };

function healthy(overrides: Record<string, Handler> = {}): Record<string, Handler> {
  return {
    start_scheduled_job_run: () => ok(RUN_ID),
    finish_scheduled_job_run: () => ok(null),
    expire_due_subscriptions: () =>
      ok({
        scanned: 2,
        processed: 2,
        failed: 0,
        failed_ids: [],
        error_codes: [],
        slugs: ['chez-awa', 'le-baobab'],
      }),
    expire_due_sponsorships: () => ok({ ended: 0, canceled: 0 }),
    enqueue_expiry_reminders: () => ok({ candidates: 3, created: 6 }),
    ...overrides,
  };
}

beforeEach(() => {
  logged.length = 0;
  revalidateRestaurantPages.mockReset();
  deliverPendingEmails.mockReset();
  deliverPendingEmails.mockResolvedValue({
    claimed: 6,
    sent: 5,
    failed: 1,
    errorCodes: ['smtp_econnection'],
    truncated: false,
  });
  getMailer.mockReset();
});

describe('runExpirationJob : quatre étapes indépendantes, un journal d’exécution', () => {
  it('exécute l’expiration, les rappels et l’envoi, invalide les pages et clôt le journal', async () => {
    const { admin, calls } = fakeAdmin(healthy());
    const summary = await runExpirationJob({ requestId: 'req_a', admin, mailer: MAILER });

    expect(summary).toMatchObject({
      ok: true,
      status: 'succeeded',
      expired: 2,
      expirationFailures: 0,
      remindersCreated: 6,
      emailsSent: 5,
      emailsFailed: 1,
      emailsSkipped: null,
      failedSteps: [],
    });
    expect(calls.map((call) => call.name)).toEqual([
      'start_scheduled_job_run',
      'expire_due_subscriptions',
      'expire_due_sponsorships',
      'enqueue_expiry_reminders',
      'finish_scheduled_job_run',
    ]);
    expect(calls[0]?.args).toEqual({ p_job_name: EXPIRATION_JOB_NAME, p_request_id: 'req_a' });
    // Les pages publiques des deux restaurants désactivés sont invalidées tout de suite.
    expect(revalidateRestaurantPages.mock.calls).toEqual([['chez-awa'], ['le-baobab']]);
    // Un e-mail refusé n'est pas une erreur de la tâche (il a sa propre reprise).
    expect(calls[4]?.args).toMatchObject({
      p_run_id: RUN_ID,
      p_status: 'succeeded',
      p_processed: 2 + 6 + 5,
      p_errors: 0,
    });
  });

  it('le journal consigne des compteurs et des codes, JAMAIS d’identifiant de restaurant, d’adresse ni de nom', async () => {
    const { admin, calls } = fakeAdmin(healthy());
    await runExpirationJob({ requestId: 'req_b', admin, mailer: MAILER });
    const finish = calls.find((call) => call.name === 'finish_scheduled_job_run');
    const details = JSON.stringify(finish?.args.p_details);
    expect(details).not.toContain('chez-awa');
    expect(details).not.toContain('le-baobab');
    expect(details).not.toContain('@');
    expect(JSON.parse(details)).toMatchObject({
      expire: { processed: 2, failed: 0 },
      reminders: { created: 6 },
      emails: { sent: 5, failed: 1, errorCodes: ['smtp_econnection'] },
    });
    expect(JSON.stringify(logged)).not.toContain('chez-awa');
  });

  it('sans SMTP configuré, aucun e-mail ne part et la tâche le dit ; le reste fonctionne', async () => {
    const { admin } = fakeAdmin(healthy());
    getMailer.mockReturnValue(null);
    const summary = await runExpirationJob({ requestId: 'req_c', admin });
    expect(summary).toMatchObject({
      ok: true,
      status: 'succeeded',
      emailsSkipped: 'smtp_not_configured',
      emailsSent: 0,
    });
    expect(deliverPendingEmails).not.toHaveBeenCalled();
  });

  it('une panne de l’expiration n’empêche NI les rappels NI l’envoi : statut « failed », réponse non ok', async () => {
    const { admin, calls } = fakeAdmin(
      healthy({ expire_due_subscriptions: () => ({ data: null, error: { code: '57014' } }) }),
    );
    const summary = await runExpirationJob({ requestId: 'req_d', admin, mailer: MAILER });
    expect(summary).toMatchObject({
      ok: false,
      status: 'failed',
      failedSteps: ['expire'],
      remindersCreated: 6,
    });
    expect(deliverPendingEmails).toHaveBeenCalledTimes(1);
    expect(calls.find((call) => call.name === 'finish_scheduled_job_run')?.args).toMatchObject({
      p_status: 'failed',
      p_errors: 1,
    });
    expect(
      logged.some(
        (entry) => entry.level === 'error' && entry.event === 'cron_expire_subscriptions',
      ),
    ).toBe(true);
  });

  it('une exception dans une étape est contenue : les autres s’exécutent', async () => {
    const { admin } = fakeAdmin(
      healthy({
        enqueue_expiry_reminders: () => {
          throw new Error('panne inattendue');
        },
      }),
    );
    const summary = await runExpirationJob({ requestId: 'req_e', admin, mailer: MAILER });
    expect(summary.failedSteps).toEqual(['reminders']);
    expect(summary.expired).toBe(2);
    expect(summary.emailsSent).toBe(5);
    expect(summary.status).toBe('failed');
  });

  it('des lignes en échec donnent « partial » (elles sont reprises à la prochaine exécution), réponse ok', async () => {
    const { admin, calls } = fakeAdmin(
      healthy({
        expire_due_subscriptions: () =>
          ok({
            scanned: 3,
            processed: 2,
            failed: 1,
            failed_ids: ['72000000-0000-4000-8000-0000000000aa'],
            error_codes: ['P0001'],
            slugs: ['chez-awa'],
          }),
      }),
    );
    const summary = await runExpirationJob({ requestId: 'req_f', admin, mailer: MAILER });
    expect(summary).toMatchObject({
      ok: true,
      status: 'partial',
      expired: 2,
      expirationFailures: 1,
    });
    expect(calls.find((call) => call.name === 'finish_scheduled_job_run')?.args).toMatchObject({
      p_status: 'partial',
      p_errors: 1,
    });
    expect(
      logged.some((entry) => entry.level === 'error' && entry.fields.status === 'partial'),
    ).toBe(true);
  });

  it('une panne du journal d’exécution n’empêche pas la tâche de s’exécuter', async () => {
    const { admin } = fakeAdmin(
      healthy({
        start_scheduled_job_run: () => ({ data: null, error: { code: '42501' } }),
        finish_scheduled_job_run: () => ({ data: null, error: { code: '42501' } }),
      }),
    );
    const summary = await runExpirationJob({ requestId: 'req_g', admin, mailer: MAILER });
    expect(summary).toMatchObject({ ok: true, expired: 2 });
    expect(logged.filter((entry) => entry.event === 'cron_run_log_failed')).toHaveLength(1);
  });

  it('une erreur d’envoi (réservation des e-mails) est une étape en échec, sans exception', async () => {
    const { admin } = fakeAdmin(healthy());
    deliverPendingEmails.mockResolvedValue({
      claimed: 0,
      sent: 0,
      failed: 0,
      errorCodes: [],
      truncated: false,
      rpcError: '57014',
    });
    const summary = await runExpirationJob({ requestId: 'req_h', admin, mailer: MAILER });
    expect(summary.failedSteps).toEqual(['emails']);
    expect(summary.status).toBe('failed');
  });

  it('limite le nombre de pages invalidées par exécution (le reste expire de lui-même en dix minutes)', async () => {
    const slugs = Array.from({ length: 700 }, (_, index) => `resto-${index}`);
    let calls = 0;
    const { admin } = fakeAdmin(
      healthy({
        // Un seul lot (de 700 lignes, pour l'essai), puis plus rien.
        expire_due_subscriptions: () => {
          calls += 1;
          return calls === 1
            ? ok({
                scanned: 700,
                processed: 700,
                failed: 0,
                failed_ids: [],
                error_codes: [],
                slugs,
              })
            : ok({
                scanned: 0,
                processed: 0,
                failed: 0,
                failed_ids: [],
                error_codes: [],
                slugs: [],
              });
        },
      }),
    );
    await runExpirationJob({ requestId: 'req_i', admin, mailer: MAILER });
    expect(revalidateRestaurantPages).toHaveBeenCalledTimes(500);
  });

  it('termine les mises en avant échues et les compte au journal', async () => {
    const { admin, calls } = fakeAdmin(
      healthy({ expire_due_sponsorships: () => ok({ ended: 2, canceled: 1 }) }),
    );
    const summary = await runExpirationJob({ requestId: 'req_j', admin, mailer: MAILER });

    expect(summary).toMatchObject({ ok: true, status: 'succeeded', sponsorshipsEnded: 2 });
    expect(calls.find((call) => call.name === 'expire_due_sponsorships')?.args).toEqual({
      p_limit: 500,
      p_request_id: 'req_j',
    });
    const finish = calls.find((call) => call.name === 'finish_scheduled_job_run');
    expect(finish?.args).toMatchObject({ p_processed: 2 + 2 + 6 + 5 });
    expect(finish?.args.p_details).toMatchObject({ sponsorships: { ended: 2, canceled: 1 } });
  });

  it('une panne des mises en avant n’empêche ni les rappels ni l’envoi', async () => {
    const { admin } = fakeAdmin(
      healthy({ expire_due_sponsorships: () => ({ data: null, error: { code: '57014' } }) }),
    );
    const summary = await runExpirationJob({ requestId: 'req_k', admin, mailer: MAILER });

    expect(summary).toMatchObject({
      ok: false,
      status: 'failed',
      failedSteps: ['sponsorships'],
      expired: 2,
      remindersCreated: 6,
    });
    expect(deliverPendingEmails).toHaveBeenCalledTimes(1);
  });
});
