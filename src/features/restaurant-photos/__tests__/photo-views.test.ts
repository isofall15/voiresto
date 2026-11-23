import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import type { DbClient } from '@/lib/security/identity';
import { createRecordingClient } from './recording-client';

vi.mock('server-only', () => ({}));

const { signStoragePaths, SIGNED_URL_SECONDS } = await import('../queries/photo-views');

let logged: LogEntry[];

beforeEach(() => {
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

describe('signStoragePaths : adresses signées des seaux privés', () => {
  it('signe tous les chemins en UNE requête, pour une heure, et rend une adresse par chemin', async () => {
    const env = createRecordingClient();
    env.storage.createSignedUrls.mockResolvedValue({
      data: [
        { path: 'r/a.webp', signedUrl: 'https://exemple.test/sign/a?token=1', error: null },
        { path: 'r/b.webp', signedUrl: 'https://exemple.test/sign/b?token=2', error: null },
      ],
      error: null,
    });

    const urls = await signStoragePaths(env.client as unknown as DbClient, 'menu-photos', ['r/a.webp', 'r/b.webp']);

    expect(env.storage.createSignedUrls).toHaveBeenCalledTimes(1);
    expect(env.storage.createSignedUrls).toHaveBeenCalledWith(['r/a.webp', 'r/b.webp'], SIGNED_URL_SECONDS);
    expect(SIGNED_URL_SECONDS).toBe(3600);
    expect([...urls.keys()]).toEqual(['r/a.webp', 'r/b.webp']);
  });

  it('aucun chemin : aucune requête', async () => {
    const env = createRecordingClient();

    expect((await signStoragePaths(env.client as unknown as DbClient, 'menu-photos', [])).size).toBe(0);
    expect(env.storage.createSignedUrls).not.toHaveBeenCalled();
  });

  it('un fichier introuvable est simplement absent du résultat', async () => {
    const env = createRecordingClient();
    env.storage.createSignedUrls.mockResolvedValue({
      data: [
        { path: 'r/a.webp', signedUrl: 'https://exemple.test/sign/a?token=1', error: null },
        { path: 'r/absent.webp', signedUrl: null, error: 'Object not found' },
      ],
      error: null,
    });

    const urls = await signStoragePaths(env.client as unknown as DbClient, 'menu-photos', ['r/a.webp', 'r/absent.webp']);

    expect([...urls.keys()]).toEqual(['r/a.webp']);
  });

  it('une panne du stockage (erreur ou exception) ne fait PAS échouer la page : aucune photo, incident journalisé sans chemin ni adresse', async () => {
    const failing = createRecordingClient();
    failing.storage.createSignedUrls.mockResolvedValue({ data: null, error: { message: 'service indisponible' } });
    const throwing = createRecordingClient();
    throwing.storage.createSignedUrls.mockRejectedValue(new Error('délai dépassé'));

    expect((await signStoragePaths(failing.client as unknown as DbClient, 'menu-photos', ['r/a.webp'])).size).toBe(0);
    expect((await signStoragePaths(throwing.client as unknown as DbClient, 'menu-photos', ['r/a.webp'])).size).toBe(0);

    expect(logged.filter((entry) => entry.event === 'signed_urls_unavailable')).toHaveLength(2);
    expect(JSON.stringify(logged)).not.toContain('r/a.webp');
  });
});
