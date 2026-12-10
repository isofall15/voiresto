import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const env: Record<string, unknown> = {};
vi.mock('@/lib/env/server', () => ({ serverEnv: env }));

const { alertMailerFromEnv, buildAlertTransportOptions, createAlertMailer, parseAlertRecipients } = await import(
  '../alert-mailer'
);

const config = { host: 'smtp.exemple.com', port: 587, secure: false, user: 'compte', password: 'mdp-essai', from: 'alertes@exemple.com' };

describe('envoi des alertes : destinataires', () => {
  it('découpe une liste d’adresses séparées par des virgules', () => {
    expect(parseAlertRecipients('a@exemple.com, b@exemple.com ,c@exemple.com')).toEqual([
      'a@exemple.com',
      'b@exemple.com',
      'c@exemple.com',
    ]);
    expect(parseAlertRecipients(undefined)).toEqual([]);
    expect(parseAlertRecipients(' , ')).toEqual([]);
  });
});

describe('envoi des alertes : transport SMTP', () => {
  it('exige le chiffrement hors serveur local (STARTTLS obligatoire, TLS 1.2 au moins)', () => {
    expect(buildAlertTransportOptions(config)).toMatchObject({
      host: 'smtp.exemple.com',
      port: 587,
      secure: false,
      requireTLS: true,
      ignoreTLS: false,
      auth: { user: 'compte', pass: 'mdp-essai' },
      tls: { minVersion: 'TLSv1.2' },
    });
  });

  it('accepte un serveur local de test sans chiffrement ni compte', () => {
    expect(buildAlertTransportOptions({ host: 'localhost', port: 1025, secure: false, from: 'a@exemple.com' })).toMatchObject({
      requireTLS: false,
      ignoreTLS: true,
      auth: undefined,
    });
  });

  it('a des délais courts : une alerte ne doit pas rester suspendue', () => {
    const options = buildAlertTransportOptions(config);
    expect(options.connectionTimeout).toBeLessThanOrEqual(10_000);
    expect(options.socketTimeout).toBeLessThanOrEqual(10_000);
  });

  it('envoie à tous les destinataires, sous le nom de la marque, en message automatique', async () => {
    const sendMail = vi.fn(async () => undefined);
    const createTransport = vi.fn(() => ({ sendMail }));
    const send = createAlertMailer({
      config,
      recipients: ['a@exemple.com', 'b@exemple.com'],
      brand: 'Voiresto',
      createTransport: createTransport as never,
    });

    await send({ subject: 'Sujet', text: 'Corps' });

    expect(sendMail).toHaveBeenCalledWith({
      from: { name: 'Voiresto', address: 'alertes@exemple.com' },
      to: ['a@exemple.com', 'b@exemple.com'],
      subject: 'Sujet',
      text: 'Corps',
      headers: { 'Auto-Submitted': 'auto-generated', 'X-Priority': '1' },
    });
  });
});

describe('envoi des alertes : activation par l’environnement', () => {
  beforeEach(() => {
    for (const key of Object.keys(env)) delete env[key];
  });

  it('sans destinataire, les alertes sont désactivées', () => {
    Object.assign(env, { SMTP_HOST: 'smtp.exemple.com', SMTP_PORT: 587, SMTP_FROM: 'a@exemple.com' });
    expect(alertMailerFromEnv('Voiresto')).toBeNull();
  });

  it('sans SMTP, les alertes sont désactivées même avec un destinataire', () => {
    Object.assign(env, { ALERT_EMAIL_TO: 'proprietaire@exemple.com' });
    expect(alertMailerFromEnv('Voiresto')).toBeNull();
  });

  it('avec un destinataire et le SMTP, les alertes sont actives', () => {
    Object.assign(env, {
      ALERT_EMAIL_TO: 'proprietaire@exemple.com',
      SMTP_HOST: 'smtp.exemple.com',
      SMTP_PORT: 587,
      SMTP_FROM: 'a@exemple.com',
    });
    expect(alertMailerFromEnv('Voiresto')).toBeTypeOf('function');
  });
});
