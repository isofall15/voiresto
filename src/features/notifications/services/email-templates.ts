import { createTranslator } from 'next-intl';
import type { Locale } from '@/i18n/config';
import type { Messages } from '@/i18n/messages';

/**
 * Composition des e-mails de notification (phase 19). TEXTE SEUL : léger sur les réseaux faibles, sans risque d'injection de
 * balises, lisible partout. Les textes viennent des fichiers de traduction (`notifications.email.*`), dans la langue du
 * destinataire ; rien n'est écrit en dur ici.
 *
 * Données utilisées : type, paramètres du message (jours restants, échéance), nom du restaurant et adresse du site. Jamais le nom ni
 * l'adresse e-mail du destinataire dans le corps (l'adresse n'est utilisée que par l'envoi).
 */

/** Types de notification qui partent par e-mail (les autres restent dans l'application). */
export const EMAIL_NOTIFICATION_TYPES = ['subscription_expiring', 'subscription_expired'] as const;

export type EmailNotificationType = (typeof EMAIL_NOTIFICATION_TYPES)[number];

export type ComposedEmail = { subject: string; text: string };

export type ComposeInput = {
  type: string;
  locale: Locale;
  messages: Messages;
  /** Paramètres du message tels qu'ils sont en base (`notifications.payload`). */
  payload: unknown;
  restaurantName: string | null;
  /** Adresse du site (NEXT_PUBLIC_SITE_URL), pour le lien vers la page « Abonnements ». */
  siteUrl: string;
};

function isEmailType(type: string): type is EmailNotificationType {
  return (EMAIL_NOTIFICATION_TYPES as readonly string[]).includes(type);
}

/** Le nom d'un restaurant ne doit jamais casser un en-tête : sauts de ligne et espaces multiples remplacés, longueur bornée. */
export function cleanRestaurantName(name: string | null | undefined): string | null {
  if (typeof name !== 'string') return null;
  const cleaned = name
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned === '' ? null : cleaned;
}

function readDays(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const days = (payload as Record<string, unknown>).days;
  return typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= 31
    ? days
    : null;
}

function readExpiry(payload: unknown): Date | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const value = (payload as Record<string, unknown>).expires_at;
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Date lisible dans la langue du destinataire, en UTC (l'échéance est une date de la plateforme, pas d'un fuseau). */
export function formatEmailDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}

/** Adresse de la page « Abonnements » du restaurateur, dans sa langue. Aucune donnée variable : jamais d'identifiant dans l'adresse. */
export function subscriptionsUrl(siteUrl: string, locale: Locale): string {
  return `${siteUrl.replace(/\/+$/, '')}/${locale}/dashboard/subscriptions`;
}

/**
 * Compose le sujet et le texte d'un e-mail, ou `null` si le type n'est pas un type d'e-mail ou si ses paramètres sont inutilisables
 * (le message est alors consigné en échec, jamais envoyé à moitié rempli).
 */
export function composeNotificationEmail(input: ComposeInput): ComposedEmail | null {
  if (!isEmailType(input.type)) return null;

  const expiry = readExpiry(input.payload);
  if (!expiry) return null;
  const days = input.type === 'subscription_expiring' ? readDays(input.payload) : 0;
  if (days === null) return null;

  const t = createTranslator({
    locale: input.locale,
    messages: input.messages,
    namespace: 'notifications',
  });
  const restaurant = cleanRestaurantName(input.restaurantName) ?? t('thisRestaurant');
  const values = {
    restaurant,
    days,
    date: formatEmailDate(expiry, input.locale),
    link: subscriptionsUrl(input.siteUrl, input.locale),
  };

  const subject =
    input.type === 'subscription_expiring'
      ? t('email.subscription_expiring.subject', values)
      : t('email.subscription_expired.subject', values);
  const body =
    input.type === 'subscription_expiring'
      ? t('email.subscription_expiring.body', values)
      : t('email.subscription_expired.body', values);

  // Un sujet tient sur UNE ligne : tout saut de ligne est remplacé (défense en plus de celle de la bibliothèque d'envoi).
  const text = [t('email.greeting'), body, t('email.reason'), t('email.signature')].join('\n\n');
  return { subject: subject.replace(/[\r\n]+/g, ' ').trim(), text };
}
