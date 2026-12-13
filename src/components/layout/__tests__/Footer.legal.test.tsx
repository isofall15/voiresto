// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Footer } from '../Footer';

vi.mock('next-intl/server', async () => {
  const { fakeGetTranslations } = await import('./layout-mocks');
  return { getTranslations: (namespace?: string) => fakeGetTranslations(namespace)() };
});
vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('./layout-mocks');
  return { Link: FakeLink };
});

afterEach(cleanup);

describe('Footer : informations légales', () => {
  it('propose la confidentialité, les conditions et les mentions, avec le même style que les autres liens', async () => {
    render(await Footer());

    const links = within(screen.getByRole('navigation', { name: 'Informations légales' })).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/fr/privacy', '/fr/terms', '/fr/legal-notice']);
    for (const link of links) {
      expect(link.className).toContain('min-h-12');
      expect(link.className).toContain('text-gold-300');
    }
  });
});
