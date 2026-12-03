import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n/config';
import { loadMessages } from '@/i18n/messages';
import {
  cleanRestaurantName,
  composeNotificationEmail,
  EMAIL_NOTIFICATION_TYPES,
  formatEmailDate,
  subscriptionsUrl,
} from '../services/email-templates';

const SITE = 'https://nearesto.test';
const EXPIRES = '2026-12-03T10:30:00.000Z';

const messagesByLocale = Object.fromEntries(
  await Promise.all(locales.map(async (locale) => [locale, await loadMessages(locale)] as const)),
);

function compose(
  locale: (typeof locales)[number],
  type: string,
  overrides: { payload?: unknown; restaurantName?: string | null } = {},
) {
  return composeNotificationEmail({
    type,
    locale,
    messages: messagesByLocale[locale]!,
    payload: 'payload' in overrides ? overrides.payload : { days: 3, expires_at: EXPIRES },
    restaurantName: overrides.restaurantName === undefined ? 'Chez Awa' : overrides.restaurantName,
    siteUrl: SITE,
  });
}

describe('composeNotificationEmail : e-mails de notification, texte seul', () => {
  it('ne produit un e-mail que pour les rappels et l’expiration', () => {
    expect([...EMAIL_NOTIFICATION_TYPES]).toEqual([
      'subscription_expiring',
      'subscription_expired',
    ]);
    for (const type of ['restaurant_reactivated', 'payment_succeeded', 'inconnu', '']) {
      expect(compose('fr', type), type).toBeNull();
    }
  });

  it.each(locales)(
    'langue « %s » : sujet, texte, nom du restaurant, date et lien vers la page « Abonnements »',
    (locale) => {
      for (const type of EMAIL_NOTIFICATION_TYPES) {
        const email = compose(locale, type);
        expect(email, `${locale}/${type}`).not.toBeNull();
        const { subject, text } = email!;
        expect(subject.trim().length).toBeGreaterThan(10);
        expect(subject).not.toMatch(/[\r\n]/);
        expect(subject + text).toContain('Chez Awa');
        expect(text).toContain(`${SITE}/${locale}/dashboard/subscriptions`);
        expect(text).toContain(formatEmailDate(new Date(EXPIRES), locale));
        // Aucun paramètre du gabarit n'est resté sans valeur.
        expect(subject + text).not.toMatch(/\{|\}/);
        expect(text.startsWith(messagesByLocale[locale]!.notifications.email.greeting)).toBe(true);
        expect(text.endsWith(messagesByLocale[locale]!.notifications.email.signature)).toBe(true);
      }
    },
  );

  it('les rappels portent le nombre de jours (singulier et pluriel) dans les cinq langues', () => {
    expect(
      compose('fr', 'subscription_expiring', { payload: { days: 1, expires_at: EXPIRES } })
        ?.subject,
    ).toBe('Voiresto : votre abonnement expire dans 1 jour');
    expect(
      compose('fr', 'subscription_expiring', { payload: { days: 7, expires_at: EXPIRES } })
        ?.subject,
    ).toBe('Voiresto : votre abonnement expire dans 7 jours');
    expect(
      compose('en', 'subscription_expiring', { payload: { days: 3, expires_at: EXPIRES } })
        ?.subject,
    ).toBe('Voiresto: your subscription expires in 3 days');
    for (const locale of locales) {
      const one = compose(locale, 'subscription_expiring', {
        payload: { days: 1, expires_at: EXPIRES },
      });
      const seven = compose(locale, 'subscription_expiring', {
        payload: { days: 7, expires_at: EXPIRES },
      });
      expect(one?.subject, locale).not.toBe(seven?.subject);
    }
  });

  it('l’e-mail d’expiration ne parle pas de jours restants et dit que l’accès à l’espace est conservé', () => {
    const email = compose('fr', 'subscription_expired', { payload: { expires_at: EXPIRES } });
    expect(email?.subject).toBe('Voiresto : l’abonnement de Chez Awa a expiré');
    expect(email?.text).toContain('vous gardez l’accès à votre espace');
    expect(email?.text).toContain('3 décembre 2026');
  });

  it('refuse (null) un message dont les paramètres sont inutilisables : jamais d’e-mail à moitié rempli', () => {
    expect(compose('fr', 'subscription_expiring', { payload: { days: 3 } })).toBeNull();
    expect(compose('fr', 'subscription_expiring', { payload: { expires_at: EXPIRES } })).toBeNull();
    expect(
      compose('fr', 'subscription_expiring', { payload: { days: 0, expires_at: EXPIRES } }),
    ).toBeNull();
    expect(
      compose('fr', 'subscription_expiring', { payload: { days: 'trois', expires_at: EXPIRES } }),
    ).toBeNull();
    expect(
      compose('fr', 'subscription_expired', { payload: { expires_at: 'pas une date' } }),
    ).toBeNull();
    expect(compose('fr', 'subscription_expired', { payload: null })).toBeNull();
  });

  it('un nom de restaurant absent est remplacé par « votre restaurant »', () => {
    const email = compose('fr', 'subscription_expired', {
      payload: { expires_at: EXPIRES },
      restaurantName: null,
    });
    expect(email?.subject).toContain('votre restaurant');
  });

  it('un nom de restaurant piégé ne peut pas casser l’en-tête (sauts de ligne) ni dépasser une longueur raisonnable', () => {
    const email = compose('fr', 'subscription_expired', {
      payload: { expires_at: EXPIRES },
      restaurantName: `Chez Awa\r\nBcc: pirate@exemple.test${String.fromCharCode(0x2028)}Autre`,
    });
    expect(email?.subject).not.toMatch(/[\r\n]/);
    expect(email?.subject).not.toContain(String.fromCharCode(0x2028));
    expect(email?.subject).toContain('Chez Awa Bcc: pirate@exemple.test Autre');
    expect(cleanRestaurantName('x'.repeat(500))).toHaveLength(120);
    expect(cleanRestaurantName('   ')).toBeNull();
    expect(cleanRestaurantName(null)).toBeNull();
  });

  it('n’emploie jamais l’adresse du destinataire : le gabarit ne la reçoit pas', () => {
    const email = compose('fr', 'subscription_expiring');
    expect(`${email?.subject}\n${email?.text}`).not.toMatch(/@/);
  });

  it('le lien ne porte aucun identifiant et gère une adresse de site avec « / » final', () => {
    expect(subscriptionsUrl('https://nearesto.test/', 'ar')).toBe(
      'https://nearesto.test/ar/dashboard/subscriptions',
    );
    expect(subscriptionsUrl('https://nearesto.test///', 'fr')).toBe(
      'https://nearesto.test/fr/dashboard/subscriptions',
    );
  });

  it('formate l’échéance en UTC, dans la langue du destinataire', () => {
    expect(formatEmailDate(new Date('2026-12-03T23:59:00.000Z'), 'fr')).toBe('3 décembre 2026');
    expect(formatEmailDate(new Date('2026-12-03T23:59:00.000Z'), 'en')).toBe('December 3, 2026');
  });
});
