// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { LocateButton } from '../components/LocateButton';
import { LocationStatus } from '../components/LocationStatus';
import { STORED_POSITION_KEY } from '../services/stored-position';
import { useGeolocation } from '../services/use-geolocation';

const t = fr.geolocation;

function withIntl(node: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="fr" messages={{ geolocation: fr.geolocation }}>
      {node}
    </NextIntlClientProvider>
  );
}

type Behavior = 'granted' | 'denied' | 'unavailable' | 'timeout';
function stubGeolocation(behavior: Behavior) {
  const getCurrentPosition = vi.fn(
    (success: (position: unknown) => void, failure: (error: { code: number }) => void) => {
      if (behavior === 'granted') success({ coords: { latitude: 14.693425, longitude: -17.446789 } });
      else failure({ code: behavior === 'denied' ? 1 : behavior === 'timeout' ? 3 : 2 });
    },
  );
  Object.defineProperty(window.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
  return getCurrentPosition;
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window.navigator, 'geolocation');
});

describe('LocateButton : le bouton « Autour de moi »', () => {
  it('grand bouton avec le pictogramme de position et une phrase d\'aide', () => {
    render(withIntl(<LocateButton phase="idle" onLocate={vi.fn()} />));
    const button = screen.getByRole('button', { name: t.button });

    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.className).toMatch(/min-h-12/);
    expect(screen.getByText(t.hint)).toBeTruthy();
  });

  it('un clic appelle la demande de position (et rien d\'autre ne le fait)', async () => {
    const onLocate = vi.fn();
    render(withIntl(<LocateButton phase="idle" onLocate={onLocate} />));
    expect(onLocate).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: t.button }));

    expect(onLocate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ready', t.refresh],
    ['denied', t.retry],
    ['unavailable', t.retry],
    ['timeout', t.retry],
    ['unsupported', t.retry],
  ] as const)('phase %s : libellé « %s »', (phase, label) => {
    render(withIntl(<LocateButton phase={phase} onLocate={vi.fn()} />));

    expect(screen.getByRole('button', { name: label })).toBeTruthy();
  });

  it('pendant la recherche de la position : annonce l\'attente et le bouton est occupé', () => {
    render(withIntl(<LocateButton phase="locating" onLocate={vi.fn()} />));
    const button = screen.getByRole('button', { name: new RegExp(t.button) });

    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('status').textContent).toContain(t.locating);
  });

  it('accessibilité : aucune violation (axe)', async () => {
    const { container } = render(withIntl(<LocateButton phase="idle" onLocate={vi.fn()} />));

    await expectNoA11yViolations(container);
  });
});

describe('LocationStatus : les issues expliquées', () => {
  const state = (patch: Partial<Parameters<typeof LocationStatus>[0]['state']> = {}) => ({
    phase: 'idle' as const,
    savedAt: null,
    source: null,
    ...patch,
  });

  it.each([
    ['denied', t.denied],
    ['unavailable', t.unavailable],
    ['timeout', t.timeout],
    ['unsupported', t.unsupported],
  ] as const)('%s : message clair avec une icône (jamais la couleur seule)', (phase, message) => {
    const { container } = render(withIntl(<LocationStatus state={state({ phase })} onForget={vi.fn()} />));

    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(container.querySelector('[role="alert"] svg')).not.toBeNull();
  });

  it('refus : explique aussi comment autoriser la position', () => {
    render(withIntl(<LocationStatus state={state({ phase: 'denied' })} onForget={vi.fn()} />));

    expect(screen.getByText(t.deniedHelp)).toBeTruthy();
  });

  it('aucun message quand tout va bien ou quand rien n\'est demandé', () => {
    const { container } = render(withIntl(<LocationStatus state={state()} onForget={vi.fn()} />));

    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('position mémorisée : sa date et « Oublier ma position »', async () => {
    const onForget = vi.fn();
    render(
      withIntl(
        <LocationStatus
          state={state({ phase: 'ready', source: 'saved', savedAt: Date.now() - 3 * 3_600_000 })}
          onForget={onForget}
        />,
      ),
    );

    expect(screen.getByText(/Position mémorisée il y a 3 heures/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: t.forget }));
    expect(onForget).toHaveBeenCalledTimes(1);
  });

  it('une mesure toute fraîche n\'affiche pas de date de mémorisation', () => {
    render(withIntl(<LocationStatus state={state({ phase: 'ready', source: 'device' })} onForget={vi.fn()} />));

    expect(screen.queryByText(/Position mémorisée/)).toBeNull();
  });
});

describe('useGeolocation', () => {
  it('au départ : rien demandé, rien mémorisé', () => {
    const geolocation = stubGeolocation('granted');
    const { result } = renderHook(() => useGeolocation());

    expect(result.current).toMatchObject({ phase: 'idle', position: null, source: null });
    expect(geolocation).not.toHaveBeenCalled();
  });

  it('locate() : position arrondie, mémorisée, état « ready » (mesure fraîche)', async () => {
    stubGeolocation('granted');
    const { result } = renderHook(() => useGeolocation());

    await act(async () => result.current.locate());

    await waitFor(() => expect(result.current.phase).toBe('ready'));
    expect(result.current.position).toEqual({ latitude: 14.693, longitude: -17.447 });
    expect(result.current.source).toBe('device');
    expect(JSON.parse(window.localStorage.getItem(STORED_POSITION_KEY) ?? '{}')).toMatchObject({
      latitude: 14.693,
      longitude: -17.447,
    });
  });

  it.each(['denied', 'unavailable', 'timeout'] as const)('%s : l\'état le dit, aucune position, rien de mémorisé', async (behavior) => {
    stubGeolocation(behavior);
    const { result } = renderHook(() => useGeolocation());

    await act(async () => result.current.locate());

    await waitFor(() => expect(result.current.phase).toBe(behavior));
    expect(result.current.position).toBeNull();
    expect(window.localStorage.getItem(STORED_POSITION_KEY)).toBeNull();
  });

  it('navigateur sans géolocalisation : « unsupported »', async () => {
    const { result } = renderHook(() => useGeolocation());

    await act(async () => result.current.locate());

    await waitFor(() => expect(result.current.phase).toBe('unsupported'));
  });

  it('lit la position mémorisée SANS rien demander au navigateur', () => {
    const geolocation = stubGeolocation('granted');
    window.localStorage.setItem(
      STORED_POSITION_KEY,
      JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt: Date.now() - 120_000 }),
    );

    const { result } = renderHook(() => useGeolocation());

    expect(result.current).toMatchObject({ phase: 'ready', source: 'saved', position: { latitude: 14.693, longitude: -17.447 } });
    expect(result.current.savedAt).not.toBeNull();
    expect(geolocation).not.toHaveBeenCalled();
  });

  it('un échec après une position mémorisée : l\'échec est dit, la position mémorisée reste utilisable', async () => {
    stubGeolocation('denied');
    window.localStorage.setItem(
      STORED_POSITION_KEY,
      JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt: Date.now() - 120_000 }),
    );
    const { result } = renderHook(() => useGeolocation());

    await act(async () => result.current.locate());

    await waitFor(() => expect(result.current.phase).toBe('denied'));
    expect(result.current.position).toEqual({ latitude: 14.693, longitude: -17.447 });
  });

  it('« Actualiser ma position » exige une mesure NEUVE : jamais la position gardée par le navigateur (défaut du 05/12/2026)', async () => {
    const getCurrentPosition = stubGeolocation('granted');
    const { result } = renderHook(() => useGeolocation());

    // Première demande : une position récente du navigateur suffit (batterie).
    await act(async () => result.current.locate());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    // Le visiteur a une position et demande à l'actualiser : sans cela, le bouton ne fait rien pendant cinq minutes.
    await act(async () => result.current.locate());

    const options = getCurrentPosition.mock.calls.map((call) => (call as unknown[])[2] as PositionOptions);
    expect(options.map((option) => option.maximumAge)).toEqual([5 * 60_000, 0]);
  });

  it('une position mémorisée d’une visite précédente est, elle aussi, mesurée de nouveau quand on l’actualise', async () => {
    const getCurrentPosition = stubGeolocation('granted');
    window.localStorage.setItem(
      STORED_POSITION_KEY,
      JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt: Date.now() - 120_000 }),
    );
    const { result } = renderHook(() => useGeolocation());

    await act(async () => result.current.locate());

    expect(((getCurrentPosition.mock.calls[0] as unknown[])[2] as PositionOptions).maximumAge).toBe(0);
  });

  it('forget() : efface la mémoire et revient à « idle »', async () => {
    window.localStorage.setItem(
      STORED_POSITION_KEY,
      JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt: Date.now() - 120_000 }),
    );
    const { result } = renderHook(() => useGeolocation());

    await act(async () => result.current.forget());

    await waitFor(() => expect(result.current).toMatchObject({ phase: 'idle', position: null }));
    expect(window.localStorage.getItem(STORED_POSITION_KEY)).toBeNull();
  });

  it('une réponse arrivée après un « Oublier ma position » est ignorée', async () => {
    let answer: ((position: unknown) => void) | undefined;
    Object.defineProperty(window.navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((success: (position: unknown) => void) => {
          answer = success;
        }),
      },
    });
    const { result } = renderHook(() => useGeolocation());

    act(() => result.current.locate());
    expect(result.current.phase).toBe('locating');
    await act(async () => result.current.forget());
    await act(async () => answer?.({ coords: { latitude: 5, longitude: 5 } }));

    expect(result.current).toMatchObject({ phase: 'idle', position: null });
  });
});
