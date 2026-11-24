// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOnlineStatus } from '../use-online-status';

function Probe() {
  return <p>{useOnlineStatus() ? 'en ligne' : 'hors connexion'}</p>;
}

function setOnline(value: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useOnlineStatus', () => {
  it('rendu serveur : « en ligne » (aucun message hors connexion à tort)', () => {
    expect(renderToString(<Probe />)).toContain('en ligne');
  });

  it('suit les événements « offline » et « online » du navigateur', () => {
    setOnline(true);
    render(<Probe />);
    expect(screen.getByText('en ligne')).toBeTruthy();

    act(() => {
      setOnline(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText('hors connexion')).toBeTruthy();

    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.getByText('en ligne')).toBeTruthy();
  });

  it('se désabonne au démontage (aucun écouteur ne reste)', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    const view = render(<Probe />);

    view.unmount();

    expect(remove.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining(['online', 'offline']));
  });
});
