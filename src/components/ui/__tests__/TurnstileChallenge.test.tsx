// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TurnstileChallenge } from '../TurnstileChallenge';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type Options = {
  sitekey: string;
  callback: (token: string) => void;
  'error-callback'?: () => void;
  'expired-callback'?: () => void;
  [option: string]: unknown;
};

const render_ = vi.fn<(container: HTMLElement, options: Options) => string>();
const remove = vi.fn<(widgetId: string) => void>();
let lastOptions: Options | undefined;

function installFakeTurnstile() {
  (window as unknown as { turnstile: unknown }).turnstile = { render: render_, remove };
}

const scripts = () => [
  ...document.querySelectorAll<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`),
];

beforeEach(() => {
  render_.mockReset().mockImplementation((_container, options) => {
    lastOptions = options;
    return 'widget-1';
  });
  remove.mockReset();
  lastOptions = undefined;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { turnstile?: unknown }).turnstile;
  for (const script of scripts()) script.remove();
});

const props = {
  siteKey: '1x00000000000000000000AA',
  language: 'fr',
  loadingLabel: 'Chargement de la vérification…',
  errorLabel: 'La vérification n’a pas pu se charger.',
};

// L'ordre des deux premiers tests compte : le chargement du script est mémorisé pour la page entière (un seul script), et un échec
// est oublié pour permettre un nouvel essai.
describe('TurnstileChallenge : chargement différé du script de Cloudflare', () => {
  it('ne charge rien tant que le composant n’est pas affiché', () => {
    expect(scripts()).toHaveLength(0);
  });

  it('un script qui ne se charge pas (réseau coupé, bloqué) affiche le message d’erreur et ne reste pas dans la page', async () => {
    render(<TurnstileChallenge {...props} onToken={vi.fn()} />);

    expect(screen.getByRole('status').textContent).toBe(props.loadingLabel);
    expect(scripts()).toHaveLength(1);
    const script = scripts()[0] as HTMLScriptElement;
    expect(script.async).toBe(true);

    await act(async () => {
      script.onerror?.(new Event('error'));
    });

    expect(await screen.findByText(props.errorLabel)).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    // Le script en échec est retiré : un nouvel affichage peut réessayer.
    expect(scripts()).toHaveLength(0);
  });

  it('charge le script UNE fois (rendu explicite), puis crée le widget avec la clé, la langue et les options attendues', async () => {
    render(<TurnstileChallenge {...props} onToken={vi.fn()} />);

    expect(scripts()).toHaveLength(1);
    const script = scripts()[0] as HTMLScriptElement;
    installFakeTurnstile();
    await act(async () => {
      script.onload?.(new Event('load'));
    });

    await waitFor(() => expect(render_).toHaveBeenCalledOnce());
    expect(lastOptions).toMatchObject({
      sitekey: props.siteKey,
      language: 'fr',
      theme: 'light',
      size: 'flexible',
      retry: 'auto',
      'refresh-expired': 'auto',
    });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('TurnstileChallenge : le widget', () => {
  beforeEach(installFakeTurnstile);

  it('n’ajoute aucun script quand celui de Cloudflare est déjà présent', async () => {
    render(<TurnstileChallenge {...props} onToken={vi.fn()} />);

    await waitFor(() => expect(render_).toHaveBeenCalledOnce());
    expect(scripts()).toHaveLength(0);
  });

  it('transmet le jeton obtenu au parent', async () => {
    const onToken = vi.fn();
    render(<TurnstileChallenge {...props} onToken={onToken} />);
    await waitFor(() => expect(render_).toHaveBeenCalled());

    lastOptions?.callback('jeton-essai');

    expect(onToken).toHaveBeenCalledExactlyOnceWith('jeton-essai');
  });

  it('prévient le parent quand le jeton expire', async () => {
    const onExpire = vi.fn();
    render(<TurnstileChallenge {...props} onToken={vi.fn()} onExpire={onExpire} />);
    await waitFor(() => expect(render_).toHaveBeenCalled());

    lastOptions?.['expired-callback']?.();

    expect(onExpire).toHaveBeenCalledOnce();
  });

  it('une erreur du widget affiche le message d’erreur', async () => {
    render(<TurnstileChallenge {...props} onToken={vi.fn()} />);
    await waitFor(() => expect(render_).toHaveBeenCalled());

    await act(async () => {
      lastOptions?.['error-callback']?.();
    });

    expect(await screen.findByText(props.errorLabel)).toBeTruthy();
  });

  it('utilise toujours le DERNIER rappel du parent sans recréer le widget quand le parent se redessine', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<TurnstileChallenge {...props} onToken={first} />);
    await waitFor(() => expect(render_).toHaveBeenCalledOnce());

    rerender(<TurnstileChallenge {...props} onToken={second} />);
    lastOptions?.callback('jeton');

    expect(render_).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledExactlyOnceWith('jeton');
  });

  it('retire le widget quand le composant disparaît', async () => {
    const { unmount } = render(<TurnstileChallenge {...props} onToken={vi.fn()} />);
    await waitFor(() => expect(render_).toHaveBeenCalledOnce());

    unmount();

    expect(remove).toHaveBeenCalledExactlyOnceWith('widget-1');
  });

  it('ne crée pas de widget si le composant a disparu avant la fin du chargement', async () => {
    const { unmount } = render(<TurnstileChallenge {...props} onToken={vi.fn()} />);
    unmount();
    await Promise.resolve();

    expect(remove).not.toHaveBeenCalled();
  });
});
