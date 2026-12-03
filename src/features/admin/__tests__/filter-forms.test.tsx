// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createTranslator } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';

// Formulaires de filtres de l'administration (prompt 20). Le passage d'une liste filtrée à la liste complète se fait sans
// recharger la page : les champs doivent alors reprendre les filtres APPLIQUÉS, et non garder l'ancienne saisie (une adresse
// e-mail restait affichée au-dessus d'une liste non filtrée).
vi.mock('server-only', () => ({}));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace?: string) =>
    createTranslator({ locale: 'fr', messages: fr, namespace: namespace as 'admin' }),
  getFormatter: async () => ({ dateTime: () => 'date' }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('../components/Pagination', () => ({ Pagination: () => null }));
vi.mock('../audit/actions/search-audit', () => ({ searchAuditAction: vi.fn() }));
vi.mock('../users/actions/search-users', () => ({ searchUsersAction: vi.fn() }));

const { AuditList } = await import('../audit/components/AuditList');
const { UserList } = await import('../users/components/UserList');

afterEach(cleanup);

const journal = { entries: [], total: 0, page: 1, pageCount: 1 };
const accounts = { users: [], total: 0, page: 1, pageCount: 1 };

describe('filtres de l’administration : les champs suivent les filtres appliqués', () => {
  it('journal : revenir à la liste complète vide le champ « Auteur »', async () => {
    const view = render(await AuditList({ filters: { page: 1 }, result: journal, locale: 'fr' }));
    const field = () => screen.getByLabelText<HTMLInputElement>(fr.admin.audit.actorLabel);
    await userEvent.type(field(), 'awa@exemple.test');

    // Recherche envoyée : la page revient avec le filtre appliqué.
    view.rerender(
      await AuditList({ filters: { page: 1, actor: 'awa@exemple.test' }, result: journal, locale: 'fr' }),
    );
    expect(field().value).toBe('awa@exemple.test');

    // Retour à la rubrique sans filtre.
    view.rerender(await AuditList({ filters: { page: 1 }, result: journal, locale: 'fr' }));
    expect(field().value).toBe('');
  });

  it('comptes : revenir à la liste complète vide la recherche et les menus', async () => {
    const view = render(await UserList({ filters: { page: 1 }, result: accounts, locale: 'fr' }));
    const search = () => screen.getByLabelText<HTMLInputElement>(fr.admin.users.searchLabel);
    const status = () => screen.getByLabelText<HTMLSelectElement>(fr.admin.users.statusLabel);
    await userEvent.type(search(), 'Awa');
    await userEvent.selectOptions(status(), 'suspended');

    view.rerender(
      await UserList({ filters: { page: 1, q: 'Awa', status: 'suspended' }, result: accounts, locale: 'fr' }),
    );
    expect(search().value).toBe('Awa');
    expect(status().value).toBe('suspended');

    view.rerender(await UserList({ filters: { page: 1 }, result: accounts, locale: 'fr' }));
    expect(search().value).toBe('');
    expect(status().value).toBe('');
  });
});
