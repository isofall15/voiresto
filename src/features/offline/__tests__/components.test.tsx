// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { AppNotices } from '../components/AppNotices';
import { OfflineBanner } from '../components/OfflineBanner';
import { OfflineGuard } from '../components/OfflineGuard';
import { SavedCopy } from '../components/SavedCopy';
import { INSTALL_DISMISSED_KEY } from '../hooks/use-install-prompt';
import { useServiceWorker } from '../hooks/use-service-worker';
import { resetSavedMark } from '../services/saved-mark';

const pwa = fr.pwa;

function setOnline(value: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
}

const wrap = (children: ReactNode) =>
  render(
    <NextIntlClientProvider locale="fr" messages={{ pwa }} timeZone="UTC">
      {children}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  window.localStorage.clear();
  resetSavedMark();
  document.head.innerHTML = '';
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('bandeau d’absence de connexion', () => {
  it('apparaît hors connexion et disparaît au retour du réseau', async () => {
    const { container } = wrap(<OfflineBanner />);
    expect(screen.queryByText(pwa.banner.offline)).toBeNull();

    setOnline(false);
    expect(screen.getByText(pwa.banner.offline)).toBeTruthy();
    await expectNoA11yViolations(container);

    setOnline(true);
    expect(screen.queryByText(pwa.banner.offline)).toBeNull();
  });
});

describe('aucune écriture hors connexion', () => {
  const form = (onSubmit: () => void) => (
    <OfflineGuard>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <label htmlFor="name">Nom</label>
        <input id="name" />
        <button type="submit">Payer</button>
      </form>
      <a href="#accueil">Accueil</a>
    </OfflineGuard>
  );

  it('champs et boutons désactivés avec un message clair, saisie conservée, aucun envoi mis en attente', async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    const { container } = wrap(form(onSubmit));
    await user.type(screen.getByLabelText('Nom'), 'Awa');

    setOnline(false);
    expect(screen.getByRole('alert').textContent).toContain(pwa.guard.message.replace(/ /g, ' ').slice(0, 15));
    await user.click(screen.getByRole('button', { name: 'Payer' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Payer' }).matches(':disabled')).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Nom').value).toBe('Awa');
    expect(screen.getByRole('link', { name: 'Accueil' })).toBeTruthy();
    await expectNoA11yViolations(container);

    setOnline(true);
    // Rien ne part tout seul au retour du réseau : il faut appuyer de nouveau.
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Payer' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('invitation à installer', () => {
  const raise = () => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn(async () => undefined) });
    act(() => {
      window.dispatchEvent(event);
    });
    return event;
  };

  it('rien tant que le navigateur ne propose pas l’installation ; puis « Installer » ouvre la sienne', async () => {
    const { container } = wrap(<AppNotices />);
    expect(screen.queryByRole('region')).toBeNull();

    const event = raise();
    expect(event.defaultPrevented).toBe(true);
    await expectNoA11yViolations(container);
    await userEvent.setup().click(screen.getByRole('button', { name: pwa.install.action }));
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('« Plus tard » : l’invitation ne revient pas avant trente jours', async () => {
    wrap(<AppNotices />);
    raise();
    await userEvent.setup().click(screen.getByRole('button', { name: pwa.install.dismiss }));
    expect(Number(window.localStorage.getItem(INSTALL_DISMISSED_KEY))).toBeGreaterThan(0);

    raise();
    expect(screen.queryByRole('region')).toBeNull();

    window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now() - 31 * 86_400_000));
    raise();
    expect(screen.getByRole('region')).toBeTruthy();
  });
});

describe('mise à jour du service worker', () => {
  it('une version en attente est signalée ; elle ne prend la main que sur demande', async () => {
    const waiting = { postMessage: vi.fn() };
    const registration = { waiting, addEventListener: vi.fn() };
    const container = { controller: {}, register: vi.fn(async () => registration), addEventListener: vi.fn() };
    vi.stubGlobal('navigator', { ...window.navigator, onLine: true, serviceWorker: container });

    function Probe() {
      const worker = useServiceWorker(true);
      return worker.updateAvailable ? <button onClick={worker.apply}>Mettre à jour</button> : <p>à jour</p>;
    }
    render(<Probe />);
    await waitFor(() => expect(screen.getByRole('button')).toBeTruthy());
    expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' });
    expect(waiting.postMessage).not.toHaveBeenCalled();

    await userEvent.setup().click(screen.getByRole('button'));
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(container.addEventListener).toHaveBeenCalledWith('controllerchange', expect.any(Function), { once: true });
    vi.unstubAllGlobals();
  });
});

describe('copie enregistrée d’une page', () => {
  const props = { slug: 'chez-awa', name: 'Chez Awa', place: 'Plateau', locale: 'fr', kind: 'restaurant' } as const;

  it('page venue du réseau : aucune mention', async () => {
    wrap(<SavedCopy {...props} />);
    await act(async () => {});
    expect(screen.queryByTestId('saved-copy')).toBeNull();
  });

  it('première visite : la demande de garder la page attend la fin de l’installation du service worker', async () => {
    const active = { postMessage: vi.fn() };
    let install: (registration: unknown) => void = () => {};
    const ready = new Promise((resolve) => {
      install = resolve;
    });
    // « controller » est vide : la page a été chargée avant le service worker (lien partagé).
    vi.stubGlobal('navigator', { ...window.navigator, onLine: true, serviceWorker: { controller: null, ready } });
    wrap(<SavedCopy {...props} />);
    await act(async () => {});
    expect(active.postMessage).not.toHaveBeenCalled();

    install({ active });
    await waitFor(() =>
      expect(active.postMessage).toHaveBeenCalledWith({ type: 'CACHE_PAGE', url: window.location.pathname, photos: [] }),
    );
    vi.unstubAllGlobals();
  });

  it('page servie depuis le cache : « Données enregistrées » et la date de la copie', async () => {
    document.head.innerHTML = '<meta name="voiresto-saved" content="2026-12-04T10:00:00.000Z">';
    wrap(<SavedCopy {...props} />);
    await waitFor(() => expect(screen.getByTestId('saved-copy').textContent).toContain(pwa.saved.title));
    expect(screen.getByTestId('saved-copy').textContent).toContain('2026');
  });
});
