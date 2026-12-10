import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { configPort, localSupabase, type LocalSupabase } from './helpers';

// Alertes d'exploitation (phase 31) : de la ligne de journal à l'e-mail REÇU, avec le vrai transport SMTP (nodemailer) vers le courrier de
// test local (Mailpit). La pile doit tourner (« npm run db:start »). Vérifie que l'alerte part, qu'elle est lisible, et qu'aucune
// donnée personnelle présente dans l'événement n'arrive dans la boîte du propriétaire.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/server', () => ({ serverEnv: {} }));

const { createAlertMailer } = await import('../../src/lib/monitoring/alert-mailer');
const { createAlerter } = await import('../../src/lib/monitoring/alerting');
const { createAlertStore } = await import('../../src/lib/monitoring/alert-store');
const { addLogListener, logger, setLogSink } = await import('../../src/lib/security/logger');

let local: LocalSupabase;
beforeAll(() => {
  local = localSupabase();
});

/** Message de Mailpit pour une adresse, en attendant son arrivée (au plus 20 s). */
async function waitForMail(recipient: string): Promise<{ subject: string; text: string; from: string }> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const search = await fetch(`${local.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${recipient}`)}`);
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    const id = messages[0]?.ID;
    if (id) {
      const message = await fetch(`${local.mailpitUrl}/api/v1/message/${id}`);
      const body = (await message.json()) as { Subject: string; Text: string; From: { Name: string; Address: string } };
      return { subject: body.Subject, text: body.Text, from: `${body.From.Name} <${body.From.Address}>` };
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('Aucune alerte reçue dans le courrier de test.');
}

describe('alerte d’exploitation : e-mail réellement envoyé par SMTP', () => {
  it('une erreur journalisée arrive dans la boîte, lisible, sans aucune donnée personnelle', async () => {
    const recipient = `alerte-${randomUUID().slice(0, 8)}@exemple.test`;
    const send = createAlertMailer({
      config: { host: '127.0.0.1', port: configPort('local_smtp', 'smtp_port'), secure: false, from: 'alertes@exemple.test' },
      recipients: [recipient],
      brand: 'Voiresto',
    });
    const tasks: Array<Promise<unknown>> = [];
    const alerter = createAlerter({
      send,
      store: createAlertStore(),
      schedule: (task) => tasks.push(task),
      report: () => undefined,
      brand: 'Voiresto',
    });
    setLogSink(() => undefined);
    const remove = addLogListener((entry) => alerter.handle(entry));

    logger.error('payment_webhook_apply_failed', {
      requestId: 'req_alerte_essai',
      provider: 'saaspay',
      email: 'fatou.diop@exemple.com',
      phone: '+221 77 123 45 67',
      password: 'mot-de-passe-secret',
      cause: new Error('échec pour fatou.diop@exemple.com au +221 77 123 45 67'),
    });
    await Promise.all(tasks);
    remove();
    setLogSink();

    const mail = await waitForMail(recipient);

    expect(mail.subject).toBe('[Voiresto] Alerte (paiement) : payment_webhook_apply_failed');
    expect(mail.from).toBe('Voiresto <alertes@exemple.test>');
    expect(mail.text).toContain('req_alerte_essai');
    expect(mail.text).toContain('Prestataire : saaspay');
    for (const personal of ['fatou.diop', '+221', '77 123', 'mot-de-passe-secret', 'échec pour']) {
      expect(`${mail.subject}\n${mail.text}`).not.toContain(personal);
    }
  });
});
