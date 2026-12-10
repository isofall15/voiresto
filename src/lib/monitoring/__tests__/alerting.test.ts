import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addLogListener, logger, setLogSink, type LogEntry } from '@/lib/security/logger';
import { SEND_TIMEOUT_MS, createAlerter, type AlerterDependencies } from '../alerting';
import { createAlertStore } from '../alert-store';
import type { AlertMessage } from '../alert-message';

const entry = (level: LogEntry['level'], event: string, extra: Record<string, unknown> = {}): LogEntry =>
  ({ level, time: '2026-12-10T10:00:00.000Z', event, ...extra }) as LogEntry;

/** Alerter de test : les tâches « en arrière-plan » sont conservées pour être attendues. */
function build(overrides: Partial<AlerterDependencies> = {}) {
  const sent: AlertMessage[] = [];
  const reports: Array<{ event: string; fields: Record<string, unknown> }> = [];
  const tasks: Array<Promise<unknown>> = [];
  const alerter = createAlerter({
    send: async (message) => {
      sent.push(message);
    },
    store: createAlertStore(),
    schedule: (task) => {
      tasks.push(task);
    },
    report: (event, fields) => {
      reports.push({ event, fields });
    },
    brand: 'Voiresto',
    ...overrides,
  });
  return { alerter, sent, reports, settle: () => Promise.all(tasks.splice(0)) };
}

describe('alertes : événements graves', () => {
  it('envoie une alerte pour une erreur, sans bloquer (tâche en arrière-plan)', async () => {
    const { alerter, sent, settle } = build();

    alerter.handle(entry('error', 'cron_failed', { job: 'expire-subscriptions', requestId: 'req_1' }));
    expect(sent).toHaveLength(0);
    await settle();

    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toBe('[Voiresto] Alerte (tâche planifiée) : cron_failed');
    expect(sent[0]?.text).toContain('Tâche : expire-subscriptions');
  });

  it('une panne répétée ne donne qu’un message par heure et par événement', async () => {
    const { alerter, sent, settle } = build();

    for (let index = 0; index < 20; index += 1) alerter.handle(entry('error', 'server_error'));
    alerter.handle(entry('error', 'cron_failed'));
    await settle();

    expect(sent.map((message) => message.subject)).toEqual([
      '[Voiresto] Alerte (erreur du serveur) : server_error',
      '[Voiresto] Alerte (tâche planifiée) : cron_failed',
    ]);
  });

  it('plafonne à six alertes par heure en tout, et le signale sans alerter', async () => {
    const { alerter, sent, reports, settle } = build();

    for (let index = 0; index < 9; index += 1) alerter.handle(entry('error', `panne_numero_${index}`));
    await settle();

    expect(sent).toHaveLength(6);
    expect(reports.filter(({ event }) => event === 'alert_budget_exceeded')).toHaveLength(3);
  });

  it('ignore les événements ordinaires', async () => {
    const { alerter, sent, settle } = build();

    alerter.handle(entry('info', 'cron_finished'));
    alerter.handle(entry('warn', 'turnstile_not_configured'));
    await settle();

    expect(sent).toHaveLength(0);
  });
});

describe('alertes : pics d’événements surveillés', () => {
  it('n’alerte qu’au seuil, une seule fois, avec le nombre d’événements', async () => {
    const { alerter, sent, settle } = build();

    for (let index = 0; index < 4; index += 1) alerter.handle(entry('warn', 'payment_webhook_rejected', { provider: 'saaspay' }));
    await settle();
    expect(sent).toHaveLength(0);

    alerter.handle(entry('warn', 'payment_webhook_rejected', { provider: 'saaspay' }));
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text.split('\n')[0]).toBe('5 événements « payment_webhook_rejected » en 10 minutes.');

    // Après l'alerte, l'instance ne recompte plus cet événement pendant la fenêtre : aucun envoi de plus.
    for (let index = 0; index < 50; index += 1) alerter.handle(entry('warn', 'payment_webhook_rejected'));
    await settle();
    expect(sent).toHaveLength(1);
  });

  it('les événements d’une autre fenêtre ne s’additionnent pas', async () => {
    let now = Date.UTC(2026, 11, 10, 10, 0, 0);
    const { alerter, sent, settle } = build({ now: () => now, store: createAlertStore({ now: () => now }) });

    for (let index = 0; index < 2; index += 1) alerter.handle(entry('warn', 'cron_rejected'));
    await settle();
    now += 601 * 1000;
    alerter.handle(entry('warn', 'cron_rejected'));
    await settle();

    expect(sent).toHaveLength(0);
  });
});

describe('alertes : robustesse', () => {
  it('un envoi qui échoue est signalé (sans alerte en retour) et ne lève jamais', async () => {
    const { alerter, reports, settle } = build({
      send: async () => {
        throw new Error('SMTP indisponible pour fatou.diop@exemple.com');
      },
    });

    expect(() => alerter.handle(entry('error', 'server_error'))).not.toThrow();
    await settle();

    expect(reports).toEqual([{ event: 'alert_delivery_failed', fields: { event: 'server_error', cause: 'Error' } }]);
    // Le message d'erreur (qui pourrait contenir une adresse) n'est jamais repris.
    expect(JSON.stringify(reports)).not.toContain('fatou.diop');
  });

  describe('délai maximal', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('abandonne un envoi qui ne répond pas', async () => {
      const { alerter, reports, settle } = build({ send: () => new Promise<void>(() => undefined) });

      alerter.handle(entry('error', 'server_error'));
      const settled = settle();
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS + 1);
      await settled;

      expect(reports[0]).toMatchObject({ event: 'alert_delivery_failed' });
    });
  });

  it('un magasin défaillant n’empêche pas de rendre la main', async () => {
    const failing = {
      claim: async () => {
        throw new Error('panne');
      },
      budget: async () => true,
      count: async () => 1,
    };
    const { alerter, sent, reports, settle } = build({ store: failing });

    expect(() => alerter.handle(entry('error', 'server_error'))).not.toThrow();
    await settle();

    expect(sent).toHaveLength(0);
    expect(reports[0]?.event).toBe('alert_delivery_failed');
  });

  it('une planification qui échoue ne se propage jamais au code qui journalise', () => {
    const { alerter } = build({
      schedule: () => {
        throw new Error('pas de contexte');
      },
    });

    expect(() => alerter.handle(entry('error', 'server_error'))).not.toThrow();
  });
});

describe('alertes de bout en bout : du journal au message', () => {
  const lines: string[] = [];
  let remove: () => void = () => undefined;

  afterEach(() => {
    remove();
    setLogSink();
    lines.length = 0;
  });

  it('une erreur journalisée avec des données personnelles donne un message qui n’en contient aucune', async () => {
    setLogSink((_level, line) => {
      lines.push(line);
    });
    const { alerter, sent, settle } = build();
    remove = addLogListener((logged) => alerter.handle(logged));

    logger.error('server_error', {
      errorId: '3892014471',
      path: '/fr/dashboard',
      method: 'POST',
      email: 'fatou.diop@exemple.com',
      phone: '+221 77 123 45 67',
      password: 'mot-de-passe-secret',
      body: { nom: 'Fatou Diop', adresse: 'rue 12' },
      cause: new Error('échec pour fatou.diop@exemple.com au +221 77 123 45 67'),
    });
    await settle();

    expect(sent).toHaveLength(1);
    const everything = `${sent[0]?.subject}\n${sent[0]?.text}`;
    for (const personal of ['fatou.diop', '+221', '77 123', 'mot-de-passe-secret', 'Fatou Diop', 'rue 12', 'échec pour']) {
      expect(everything).not.toContain(personal);
    }
    expect(everything).toContain('3892014471');
    expect(everything).toContain('/fr/dashboard');
    // Et la ligne de journal reste, elle aussi, expurgée.
    expect(lines[0]).not.toContain('fatou.diop@exemple.com');
  });
});
