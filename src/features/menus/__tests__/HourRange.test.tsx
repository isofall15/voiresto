// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';
import type { Locale } from '@/i18n/config';
import ar from '@/messages/ar.json';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import { HourRange } from '../components/HourRange';

// Plage horaire d’un service (prompt 23) : écrite selon l’usage de la langue et dans son sens de lecture.
afterEach(cleanup);

const catalogues = { fr, en, ar };

function renderRange(locale: keyof typeof catalogues, withLabel = true) {
  const { container } = render(
    <NextIntlClientProvider locale={locale satisfies Locale} messages={{ menus: catalogues[locale].menus }}>
      <HourRange start="11:00" end="15:00" withLabel={withLabel} />
    </NextIntlClientProvider>,
  );
  return {
    spoken: container.querySelector('.sr-only'),
    shown: container.querySelector('span[dir]') as HTMLElement,
  };
}

const plain = (text: string) => text.replace(/[  ]/g, ' ');

describe('HourRange', () => {
  it('en français : « 11:00 – 15:00 » de gauche à droite, avec la phrase des lecteurs d’écran', () => {
    const { shown, spoken } = renderRange('fr');

    expect(shown.getAttribute('dir')).toBe('ltr');
    expect(plain(shown.textContent ?? '')).toBe('11:00 – 15:00');
    expect(shown.getAttribute('aria-hidden')).toBe('true');
    expect(plain(spoken?.textContent ?? '')).toBe('Horaires du service : de 11:00 à 15:00');
  });

  it('en anglais : heures sur douze', () => {
    const { shown } = renderRange('en');

    expect(plain(shown.textContent ?? '')).toBe('11:00 AM – 3:00 PM');
  });

  it('en arabe : sens de droite à gauche, chaque heure isolée', () => {
    const { shown } = renderRange('ar');

    expect(shown.getAttribute('dir')).toBe('rtl');
    expect(shown.textContent?.match(/⁨/g)).toHaveLength(2);
    expect(shown.textContent?.match(/⁩/g)).toHaveLength(2);
  });

  it('sans phrase d’accompagnement : le texte visible reste lu', () => {
    const { shown, spoken } = renderRange('fr', false);

    expect(spoken).toBeNull();
    expect(shown.getAttribute('aria-hidden')).toBeNull();
  });
});
