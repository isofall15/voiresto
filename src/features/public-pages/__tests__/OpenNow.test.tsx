// @vitest-environment jsdom
import { isValidElement, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';
import { OpenNowIndicator } from '../components/OpenNowIndicator';

vi.mock('next-intl/server', async () => {
  const messages = (await import('@/messages/fr.json')).default;
  return { getMessages: async () => messages };
});

const { OpenNow } = await import('../components/OpenNow');

describe('OpenNow (enveloppe serveur de l’îlot)', () => {
  it('n’envoie au navigateur que l’état « ouvert maintenant », les noms des services et les horaires utiles', async () => {
    const element = (await OpenNow({
      locale: 'fr',
      timezone: 'Africa/Dakar',
      services: [
        {
          id: '44000000-0000-4000-8000-000000000002',
          kind: 'lunch',
          startTime: '11:00',
          endTime: '15:00',
          menus: [{ id: '66000000-0000-4000-8000-000000000001', name: 'Plat secret', description: 'Description', photoUrl: 'https://exemple.test/x' }],
        },
      ],
    })) as ReactElement<{ messages: Record<string, unknown>; children: ReactElement<{ services: unknown[]; timezone: string }> }>;

    expect(isValidElement(element)).toBe(true);
    // Messages : seulement l'état et les noms de services.
    expect(Object.keys(element.props.messages).sort()).toEqual(['menus', 'publicPages']);
    expect(element.props.messages.publicPages).toEqual({ openNow: fr.publicPages.openNow });
    expect(element.props.messages.menus).toEqual({ categories: fr.menus.categories });
    // Données : ni plat, ni description, ni adresse d'image n'atteignent le navigateur.
    const island = element.props.children;
    expect(island.type).toBe(OpenNowIndicator);
    expect(island.props.timezone).toBe('Africa/Dakar');
    expect(island.props.services).toEqual([{ kind: 'lunch', startTime: '11:00', endTime: '15:00' }]);
    expect(JSON.stringify(island.props)).not.toContain('Plat secret');
  });
});
