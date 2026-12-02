import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const env: Record<string, unknown> = {};
vi.mock('@/lib/env/server', () => ({ serverEnv: env }));

const { buildTransportOptions, createSmtpMailer, getMailer, isLocalHost } =
  await import('../services/smtp-transport');

const remote = {
  host: 'smtp.exemple.com',
  port: 587,
  secure: false,
  user: 'compte-essai',
  password: 'mot-de-passe-essai-0000',
  from: 'notifications@exemple.com',
};

beforeEach(() => {
  for (const key of Object.keys(env)) delete env[key];
});

describe('buildTransportOptions : le chiffrement est exigé hors serveur local', () => {
  it('un serveur distant en STARTTLS exige le chiffrement (l’envoi échoue plutôt que d’exposer le mot de passe)', () => {
    const options = buildTransportOptions(remote);
    expect(options).toMatchObject({
      host: 'smtp.exemple.com',
      port: 587,
      secure: false,
      requireTLS: true,
      ignoreTLS: false,
      auth: { user: 'compte-essai', pass: 'mot-de-passe-essai-0000' },
    });
    expect(options.tls.minVersion).toBe('TLSv1.2');
  });

  it('un serveur distant en TLS dès la connexion (465) n’a pas besoin de STARTTLS', () => {
    const options = buildTransportOptions({ ...remote, port: 465, secure: true });
    expect(options).toMatchObject({ secure: true, requireTLS: false, ignoreTLS: false });
  });

  it('un serveur local de test (sans compte) n’impose ni chiffrement ni authentification', () => {
    const options = buildTransportOptions({
      host: '127.0.0.1',
      port: 54425,
      secure: false,
      from: 'essai@exemple.test',
    });
    expect(options).toMatchObject({ requireTLS: false, ignoreTLS: true, auth: undefined });
  });

  it('n’envoie les identifiants que si l’identifiant ET le mot de passe sont fournis', () => {
    expect(buildTransportOptions({ ...remote, password: undefined }).auth).toBeUndefined();
    expect(buildTransportOptions({ ...remote, user: undefined }).auth).toBeUndefined();
  });

  it('borne les délais : une fonction planifiée a une durée maximale', () => {
    const options = buildTransportOptions(remote);
    for (const timeout of [
      options.connectionTimeout,
      options.greetingTimeout,
      options.socketTimeout,
    ]) {
      expect(timeout).toBeGreaterThan(0);
      expect(timeout).toBeLessThanOrEqual(30_000);
    }
  });

  it('ne reconnaît comme « local » que les noms de la machine elle-même', () => {
    for (const host of ['localhost', '127.0.0.1', '::1', 'LOCALHOST'])
      expect(isLocalHost(host)).toBe(true);
    for (const host of ['smtp.exemple.com', 'localhost.exemple.com', '127.0.0.2', '10.0.0.1'])
      expect(isLocalHost(host)).toBe(false);
  });
});

describe('createSmtpMailer : un message texte seul, expéditeur fixé par le code', () => {
  it('envoie un texte seul avec le nom d’expéditeur du projet et l’en-tête « message automatique »', async () => {
    const sendMail = vi.fn<(options: Record<string, unknown>) => Promise<object>>(async () => ({}));
    const createTransport = vi.fn(() => ({ sendMail }));
    const mailer = createSmtpMailer(remote, createTransport as never);

    await mailer.send({ to: 'awa@exemple.test', subject: 'Sujet', text: 'Corps' });

    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith({
      from: { name: 'Voiresto', address: 'notifications@exemple.com' },
      to: 'awa@exemple.test',
      subject: 'Sujet',
      text: 'Corps',
      headers: { 'Auto-Submitted': 'auto-generated' },
    });
    // Texte seul : aucun contenu HTML n'est envoyé.
    expect(Object.keys(sendMail.mock.calls[0]?.[0] as object)).not.toContain('html');
  });

  it('laisse remonter l’erreur de la bibliothèque (le service d’envoi n’en garde que le code)', async () => {
    const failure = Object.assign(new Error('refus'), { code: 'EAUTH' });
    const mailer = createSmtpMailer(remote, (() => ({
      sendMail: vi.fn().mockRejectedValue(failure),
    })) as never);
    await expect(mailer.send({ to: 'a@b.test', subject: 's', text: 't' })).rejects.toBe(failure);
  });
});

describe('getMailer : le transport de l’environnement', () => {
  it('retourne null sans SMTP configuré : aucun e-mail ne part', () => {
    expect(getMailer()).toBeNull();
    env.SMTP_HOST = 'smtp.exemple.com';
    expect(getMailer()).toBeNull();
    env.SMTP_PORT = 587;
    expect(getMailer()).toBeNull();
  });

  it('retourne un transport quand l’hôte, le port et l’expéditeur sont fournis', () => {
    Object.assign(env, {
      SMTP_HOST: 'smtp.exemple.com',
      SMTP_PORT: 587,
      SMTP_FROM: 'a@exemple.com',
    });
    expect(getMailer()).not.toBeNull();
  });
});
