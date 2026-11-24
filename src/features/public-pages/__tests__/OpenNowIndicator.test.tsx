// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';
import { OpenNowIndicator } from '../components/OpenNowIndicator';
import type { TimedService } from '../services/open-now';

const services: TimedService[] = [
  { kind: 'lunch', startTime: '11:00', endTime: '15:00' },
  { kind: 'dinner', startTime: '22:00', endTime: '02:00' },
];

function ui(timezone = 'Africa/Dakar', list: readonly TimedService[] = services) {
  return (
    <NextIntlClientProvider locale="fr" messages={fr}>
      <OpenNowIndicator timezone={timezone} services={list} />
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('OpenNowIndicator (îlot client)', () => {
  it('rendu serveur : AUCUN état (la page mise en cache ne contient jamais « ouvert » ni « fermé »)', () => {
    vi.setSystemTime(new Date('2026-11-24T12:30:00Z'));

    const html = renderToString(ui());

    expect(html).not.toContain('Ouvert');
    expect(html).not.toContain('Fermé');
    expect(html).toContain('aria-hidden="true"');
  });

  it('ouvert : pastille avec pictogramme du service en cours et heure de fermeture', () => {
    vi.setSystemTime(new Date('2026-11-24T12:30:00Z'));
    render(ui());

    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Ouvert maintenant');
    expect(status.textContent).toContain('Déjeuner, jusqu’à 15:00');
    expect(status.querySelector('svg')).not.toBeNull();
  });

  it('fermé : pastille neutre avec horloge et prochain service', () => {
    vi.setSystemTime(new Date('2026-11-24T16:00:00Z'));
    render(ui());

    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Fermé pour le moment');
    // Typographie française : espace insécable avant « : ».
    expect(status.textContent).toContain('Prochain service : Dîner à 22:00');
    expect(status.querySelector('svg')).not.toBeNull();
  });

  it('utilise le fuseau du restaurant, pas celui du visiteur', () => {
    vi.setSystemTime(new Date('2026-11-24T12:30:00Z'));
    // 15:30 à Nairobi : le déjeuner est terminé.
    render(ui('Africa/Nairobi'));

    expect(screen.getByRole('status').textContent).toContain('Fermé pour le moment');
  });

  it('service qui passe minuit : ouvert à 00:30', () => {
    vi.setSystemTime(new Date('2026-11-25T00:30:00Z'));
    render(ui());

    expect(screen.getByRole('status').textContent).toContain('jusqu’à 02:00');
  });

  it('se met à jour tout seul quand l’heure avance (l’état suit la minute)', () => {
    vi.setSystemTime(new Date('2026-11-24T14:59:10Z'));
    render(ui());
    expect(screen.getByRole('status').textContent).toContain('Ouvert maintenant');

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByRole('status').textContent).toContain('Fermé pour le moment');
  });

  it('sans service horodaté ou avec un fuseau inconnu : aucune pastille (jamais un état inexact)', () => {
    vi.setSystemTime(new Date('2026-11-24T12:30:00Z'));

    const none = render(ui('Africa/Dakar', [{ kind: 'lunch', startTime: null, endTime: null }]));
    expect(screen.queryByRole('status')).toBeNull();
    none.unmount();

    render(ui('Mars/Olympus'));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
