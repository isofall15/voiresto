import 'server-only';
import nodemailer from 'nodemailer';
import { serverEnv } from '@/lib/env/server';

/**
 * Envoi des e-mails de notification par SMTP (phase 19). Le prestataire est interchangeable : tout service d'envoi transactionnel
 * qui accepte l'authentification SMTP convient (docs/runbooks/email.md). Les identifiants sont des SECRETS d'environnement
 * (SMTP_USER, SMTP_PASSWORD) : ils ne sont jamais écrits dans le code, ni dans un journal, ni dans une réponse.
 *
 * Sans SMTP_HOST, SMTP_PORT et SMTP_FROM, `getMailer()` retourne `null` : aucun e-mail ne part, les notifications dans l'application
 * fonctionnent toujours et les messages restent en attente (ils sont envoyés dès que le SMTP est configuré, s'ils ont moins de
 * trois jours).
 */

export type MailMessage = { to: string; subject: string; text: string };

/** Ce que le service d'envoi attend d'un transport : remplaçable par un double dans les tests. */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string | undefined;
  password?: string | undefined;
  from: string;
};

/**
 * Nom affiché de l'expéditeur : fixé ici, jamais fourni par une donnée du navigateur. « Voiresto », comme le domaine d'envoi
 * (voiresto.com) et comme le réglage SMTP de Supabase Auth : décision du propriétaire du 02/12/2026. Ce n'est pas le nom de marque
 * affiché dans l'interface (`BRAND_NAME`).
 */
const SENDER_NAME = 'Voiresto';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host.toLowerCase());
}

/**
 * Options du transport. Hors serveur local, le chiffrement est EXIGÉ (TLS dès la connexion, ou STARTTLS obligatoire : sans lui
 * l'envoi échoue plutôt que d'exposer le mot de passe), avec TLS 1.2 au moins. Les délais sont courts : une fonction planifiée a une
 * durée maximale.
 */
export function buildTransportOptions(config: SmtpConfig) {
  const local = isLocalHost(config.host);
  return {
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure && !local,
    ignoreTLS: local && !config.secure,
    auth:
      config.user !== undefined && config.password !== undefined
        ? { user: config.user, pass: config.password }
        : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    tls: { minVersion: 'TLSv1.2' as const },
  };
}

/** Crée un transport SMTP. `createTransport` est injectable pour les tests. */
export function createSmtpMailer(
  config: SmtpConfig,
  createTransport: typeof nodemailer.createTransport = nodemailer.createTransport,
): Mailer {
  const transport = createTransport(buildTransportOptions(config));
  return {
    async send(message) {
      await transport.sendMail({
        from: { name: SENDER_NAME, address: config.from },
        to: message.to,
        subject: message.subject,
        text: message.text,
        // Message automatique : les répondeurs automatiques n'y répondent pas.
        headers: { 'Auto-Submitted': 'auto-generated' },
      });
    },
  };
}

/** Transport de l'environnement, ou `null` si le SMTP n'est pas configuré. */
export function getMailer(): Mailer | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD } = serverEnv;
  if (SMTP_HOST === undefined || SMTP_PORT === undefined || SMTP_FROM === undefined) return null;
  return createSmtpMailer({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE === undefined ? SMTP_PORT === 465 : SMTP_SECURE === 'true',
    user: SMTP_USER,
    password: SMTP_PASSWORD,
    from: SMTP_FROM,
  });
}
