import { describe, expect, it, vi } from 'vitest';
import type { DbClient } from '@/lib/security/identity';
import { listAudit } from '../audit/queries/list-audit';
import { isOnlySuperadmin, listGrantablePermissions } from '../roles/queries/role-context';
import { getUserDetail } from '../users/queries/get-user';
import { listUsers } from '../users/queries/list-users';
import { fakeDb } from './fake-db';

vi.mock('server-only', () => ({}));

const ID = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';
const client = (db: ReturnType<typeof fakeDb>) => db.client as unknown as DbClient;

const row = {
  id: ID,
  full_name: 'Awa Diop',
  email: 'awa-essai@exemple.test',
  phone: null,
  preferred_locale: 'fr',
  is_active: true,
  created_at: '2026-12-01T10:00:00Z',
  user_roles: [{ role: 'restaurateur' }, { role: 'admin' }],
};

describe('liste des comptes', () => {
  it('ne charge jamais plus de 20 comptes par page', async () => {
    const db = fakeDb();
    db.answer('profiles.select', { data: [row], count: 45 });

    const page = await listUsers(client(db), { page: 2 });

    expect(db.to('profiles', 'select')[0]?.range).toEqual([20, 39]);
    expect(page).toMatchObject({ total: 45, page: 2, pageCount: 3 });
    expect(page.users[0]).toEqual({
      id: ID,
      fullName: 'Awa Diop',
      email: 'awa-essai@exemple.test',
      active: true,
      createdAt: '2026-12-01T10:00:00Z',
      roles: ['admin', 'restaurateur'],
    });
  });

  it('applique le rôle, l’état, les dates (jour de fin compris) et le texte', async () => {
    const db = fakeDb();

    await listUsers(client(db), {
      page: 1,
      role: 'admin',
      status: 'suspended',
      from: '2026-01-01',
      to: '2026-01-31',
      q: 'awa',
    });

    const [call] = db.to('profiles', 'select');
    expect(call?.columns).toContain('role_filter:user_roles!user_roles_user_id_fkey!inner(role)');
    expect(call?.filters).toEqual([
      ['eq', 'role_filter.role', 'admin'],
      ['eq', 'is_active', false],
      ['gte', 'created_at', '2026-01-01T00:00:00.000Z'],
      ['lt', 'created_at', '2026-02-01T00:00:00.000Z'],
      ['or', 'full_name.ilike.*awa*,email.ilike.*awa*'],
    ]);
  });

  it('une page au-delà de la dernière revient à la première', async () => {
    const db = fakeDb();
    db.answer('profiles.select', { data: null, error: { code: 'PGRST103' } }, { data: [row], count: 1 });

    expect(await listUsers(client(db), { page: 9 })).toMatchObject({ page: 1, total: 1 });
  });
});

describe('fiche d’un compte', () => {
  it('un identifiant mal formé n’atteint jamais la base', async () => {
    const db = fakeDb();

    expect(await getUserDetail(client(db), "1' or '1'='1", { withPermissions: true })).toBeNull();
    expect(db.calls).toEqual([]);
  });

  it('ne lit les permissions que pour qui peut les accorder', async () => {
    const db = fakeDb();
    db.answer('profiles.select', { data: row });

    const detail = await getUserDetail(client(db), ID, { withPermissions: false });

    expect(detail?.permissions).toBeNull();
    expect(db.to('user_permissions', 'select')).toEqual([]);

    db.answer('user_permissions.select', { data: [{ permission_code: 'audit:read' }] });
    expect((await getUserDetail(client(db), ID, { withPermissions: true }))?.permissions).toEqual([
      'audit:read',
    ]);
  });
});

describe('journal d’audit', () => {
  const entry = {
    id: 'e1',
    occurred_at: '2026-12-03T09:00:00Z',
    actor_id: ID,
    actor_role: 'superadmin',
    action: 'role.grant',
    resource_type: 'user',
    resource_id: ID,
    outcome: 'success',
    before_state: null,
    after_state: { role: 'admin' },
  };

  it('ne demande ni l’empreinte de l’adresse IP ni l’identifiant de requête', async () => {
    const db = fakeDb();
    db.answer('audit_logs.select', { data: [entry], count: 1 });
    db.answer('profiles.select', { data: [{ id: ID, full_name: 'Fatou Ndiaye' }] });

    const page = await listAudit(client(db), { page: 1 }, { withNames: true });

    const [call] = db.to('audit_logs', 'select');
    expect(call?.columns).not.toMatch(/ip_hash|request_id/);
    expect(call?.range).toEqual([0, 19]);
    expect(page.entries[0]).toMatchObject({ actorName: 'Fatou Ndiaye', after: '{"role":"admin"}' });
  });

  it('sans « users:read », aucun nom n’est lu', async () => {
    const db = fakeDb();
    db.answer('audit_logs.select', { data: [entry], count: 1 });

    const page = await listAudit(client(db), { page: 1 }, { withNames: false });

    expect(page.entries[0]?.actorName).toBeNull();
    expect(db.to('profiles', 'select')).toEqual([]);
  });

  it('un auteur inconnu donne une liste vide, jamais tout le journal', async () => {
    const db = fakeDb();
    db.answer('profiles.select', { data: [] });

    const page = await listAudit(
      client(db),
      { page: 1, actor: 'personne@exemple.test' },
      { withNames: false },
    );

    expect(page.entries).toEqual([]);
    expect(db.to('audit_logs', 'select')).toEqual([]);
  });
});

describe('contexte des rôles', () => {
  it('seules les permissions non réservées sont proposées', async () => {
    const db = fakeDb();
    db.answer('permissions.select', { data: [{ code: 'users:read' }] });

    expect(await listGrantablePermissions(client(db))).toEqual(['users:read']);
    expect(db.to('permissions', 'select')[0]?.filters).toEqual([['eq', 'is_reserved', false]]);
  });

  it('reconnaît le dernier superadministrateur', async () => {
    const db = fakeDb();
    db.answer('user_roles.select', { count: 1 }, { count: 2 });

    expect(await isOnlySuperadmin(client(db))).toBe(true);
    expect(await isOnlySuperadmin(client(db))).toBe(false);
  });
});
