import 'server-only';
import nodemailer from 'nodemailer';
import { serverEnv } from '@/lib/env/server';
import type { AlertMessage } from './alert-message';

/**
 * Envoi des alertes par e-mail (phase 31), par le SMTP de l'application (docs/runbooks/email.md). Les identifiants SMTP sont des
 * secrets d'environnement : jamais dans le code ni dans un message. Sans SMTP ou sans ALERT_EMAIL_TO, rien ne part (`null`).
 */

export type AlertSmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string | undefined;
  password?: string | undefined;
  from: string;
};

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Liste d'adresses séparées par des virgules (la validité est déjà contrôlée par le schéma d'environnement). */
export function parseAlertRecipients(value: string | undefined): string[] {
  if (value === undefined) return [];
  return value
    .split(',')
    .map((address) => address.trim())
    .filter((address) => address !== '');
}

/** Hors serveur local, le chiffrement est EXIGÉ (comme pour les e-mails de notification) ; délais courts. */
export function buildAlertTransportOptions(config: AlertSmtpConfig) {
  const local = LOCAL_HOSTS.has(config.host.toLowerCase());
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
    connectionTimeout: 6_000,
    greetingTimeout: 6_000,
    socketTimeout: 7_000,
    tls: { minVersion: 'TLSv1.2' as const },
  };
}

export function createAlertMailer(options: {
  config: AlertSmtpConfig;
  recipients: string[];
  brand: string;
  createTransport?: typeof nodemailer.createTransport;
}): (message: AlertMessage) => Promise<void> {
  const transport = (options.createTransport ?? nodemailer.createTransport)(buildAlertTransportOptions(options.config));
  return async (message) => {
    await transport.sendMail({
      from: { name: options.brand, address: options.config.from },
      to: options.recipients,
      subject: message.subject,
      text: message.text,
      headers: { 'Auto-Submitted': 'auto-generated', 'X-Priority': '1' },
    });
  };
}

/** Envoi configuré par l'environnement, ou `null` si les alertes ne sont pas activées. */
export function alertMailerFromEnv(brand: string): ((message: AlertMessage) => Promise<void>) | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, ALERT_EMAIL_TO } = serverEnv;
  const recipients = parseAlertRecipients(ALERT_EMAIL_TO);
  if (recipients.length === 0) return null;
  if (SMTP_HOST === undefined || SMTP_PORT === undefined || SMTP_FROM === undefined) return null;
  return createAlertMailer({
    config: {
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE === undefined ? SMTP_PORT === 465 : SMTP_SECURE === 'true',
      user: SMTP_USER,
      password: SMTP_PASSWORD,
      from: SMTP_FROM,
    },
    recipients,
    brand,
  });
}
