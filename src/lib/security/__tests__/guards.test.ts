import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ForbiddenError,
  NotFoundError,
  SessionExpiredError,
  UnauthenticatedError,
} from '../errors';
import { IdentityLookupError } from '../identity';
import type { AppRole } from '../permissions';
import { startActivity, type SessionActivity } from '../session-activity';
import {
  OTHER_ID,
  RESTAURANT_ID,
  USER_ID,
  account,
  fakeSupabase,
  type FakeOptions,
} from './fake-supabase';

vi.mock('server-only', () => ({}));

let current: ReturnType<typeof fakeSupabase>;
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current) }));

// Cookie d'activité de la session (politique d'expiration, phase 11) : un double, valable par défaut (session qui vient de
// s'ouvrir), vieilli par les tests de la politique d'expiration.
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
let activity: SessionActivity | null;
vi.mock('../session-cookie', () => ({
  readSessionActivity: vi.fn(async () => activity),
  currentSessionMaxAgeSeconds: () => 30 * 24 * 60 * 60,
}));

const {
  assertRestaurantOwnership,
  requirePermission,
  requireRestaurantOwnership,
  requireRole,
  requireUser,
} = await import('../guards');

function connect(options: FakeOptions) {
  current = fakeSupabase(options);
  // Par défaut, la session est VALABLE et son cookie d'activité correspond aux rôles du compte connecté (limite d'inactivité
  // de 7 jours ou de 30 minutes) ; les tests de la politique d'expiration le remplacent.
  const userId = options.user?.id ?? USER_ID;
  const roles = (options.tables?.user_roles ?? [])
    .filter((row) => row.user_id === userId)
    .map((row) => row.role as AppRole);
  activity = startActivity(userId, roles, Date.now());
}

beforeEach(() => {
  connect({});
});

/** Session ouverte il y a `startedAgo` ms, dont la dernière activité date de `idleFor` ms. */
function sessionAged(
  roles: Array<'restaurateur' | 'admin'>,
  idleFor: number,
  startedAgo = idleFor,
): SessionActivity {
  const now = Date.now();
  return { ...startActivity(USER_ID, roles, now - startedAgo), lastActivity: now - idleFor };
}

describe('requireUser : politique d’expiration des sessions', () => {
  it('une session sans cookie d’activité est refusée (SessionExpiredError, cas particulier de « non authentifié »)', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });
    activity = null;

    const failure = await requireUser().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SessionExpiredError);
    expect(failure).toBeInstanceOf(UnauthenticatedError);
    expect((failure as SessionExpiredError).reason).toBe('missing');
  });

  it('restaurateur : valable après 6 jours d’inactivité, expirée après 8 jours', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });

    activity = sessionAged(['restaurateur'], 6 * DAY);
    await expect(requireUser()).resolves.toMatchObject({ userId: USER_ID });

    activity = sessionAged(['restaurateur'], 8 * DAY);
    await expect(requireUser()).rejects.toMatchObject({ reason: 'idle' });
  });

  it('administrateur : valable après 29 minutes d’inactivité, expirée après 31 minutes', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['admin'] }) });

    activity = sessionAged(['admin'], 29 * MINUTE);
    await expect(requireUser()).resolves.toMatchObject({ roles: ['admin'] });

    activity = sessionAged(['admin'], 31 * MINUTE);
    await expect(requireUser()).rejects.toMatchObject({ reason: 'idle' });
  });

  it('un restaurateur promu administrateur doit se reconnecter : la limite de 30 minutes ne se règle qu’à la connexion', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['admin'] }) });
    // Cookie ouvert quand il n'était que restaurateur (limite de 7 jours) ; ses rôles actuels imposent 30 minutes.
    activity = sessionAged(['restaurateur'], MINUTE);

    await expect(requireUser()).rejects.toMatchObject({ reason: 'role_changed' });
  });

  it('un administrateur rétrogradé doit lui aussi se reconnecter', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });
    activity = sessionAged(['admin'], MINUTE);

    await expect(requireUser()).rejects.toMatchObject({ reason: 'role_changed' });
  });

  it('une session trop ancienne expire même si elle est active (durée absolue maximale)', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });
    activity = sessionAged(['restaurateur'], MINUTE, 31 * DAY);

    await expect(requireUser()).rejects.toMatchObject({ reason: 'max_age' });
  });

  it('le cookie d’activité d’un autre compte n’est jamais valable', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });
    activity = { ...startActivity(OTHER_ID, ['restaurateur'], Date.now()) };

    await expect(requireUser()).rejects.toMatchObject({ reason: 'wrong_user' });
  });

  it('requireRole et requirePermission refusent aussi une session expirée', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['admin'] }) });
    activity = sessionAged(['admin'], 2 * 60 * MINUTE);

    await expect(requireRole('admin')).rejects.toBeInstanceOf(SessionExpiredError);
    await expect(requirePermission('users:read')).rejects.toBeInstanceOf(SessionExpiredError);
  });
});

describe('requireUser', () => {
  it('lève UnauthenticatedError sans session', async () => {
    connect({ user: null });

    await expect(requireUser()).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('lève UnauthenticatedError quand auth.getUser() échoue (jeton invalide)', async () => {
    connect({ authError: true });

    await expect(requireUser()).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('lève ForbiddenError pour un compte suspendu', async () => {
    connect({ user: { id: USER_ID }, tables: account({ active: false, roles: ['restaurateur'] }) });

    await expect(requireUser()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lève ForbiddenError pour un compte sans profil', async () => {
    connect({ user: { id: USER_ID }, tables: { profiles: [], user_roles: [] } });

    await expect(requireUser()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('retourne l’identité, les rôles et le client de l’utilisateur', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });

    const context = await requireUser();
    expect(context.userId).toBe(USER_ID);
    expect(context.roles).toEqual(['restaurateur']);
    expect(context.supabase).toBe(current);
  });

  it('une erreur de lecture des autorisations n’accorde jamais l’accès', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ roles: ['admin'] }),
      failingTables: ['user_roles'],
    });

    await expect(requireUser()).rejects.toBeInstanceOf(IdentityLookupError);
  });
});

describe('requireRole', () => {
  it('refuse un utilisateur non connecté', async () => {
    connect({ user: null });

    await expect(requireRole('admin')).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('refuse un mauvais rôle', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });

    await expect(requireRole('admin')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('le superadministrateur n’est pas « administrateur » (rôle exact)', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['superadmin'] }) });

    await expect(requireRole('admin')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('accepte le bon rôle, même parmi plusieurs', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur', 'admin'] }) });

    expect((await requireRole('admin')).userId).toBe(USER_ID);
  });

  it('refuse un compte suspendu même s’il a le rôle', async () => {
    connect({ user: { id: USER_ID }, tables: account({ active: false, roles: ['admin'] }) });

    await expect(requireRole('admin')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('requirePermission', () => {
  it('refuse un utilisateur non connecté', async () => {
    connect({ user: null });

    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('refuse un restaurateur', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });

    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuse un administrateur sans cette permission', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ roles: ['admin'], permissions: ['users:read'] }),
    });

    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('accepte un administrateur qui la détient', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ roles: ['admin'], permissions: ['audit:read'] }),
    });

    expect((await requirePermission('audit:read')).userId).toBe(USER_ID);
  });

  it('accepte le superadministrateur pour une permission de son rôle', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ roles: ['superadmin'], rolePermissions: ['roles:manage'] }),
    });

    expect((await requirePermission('roles:manage')).userId).toBe(USER_ID);
  });

  it('refuse un administrateur suspendu', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ active: false, roles: ['admin'], permissions: ['audit:read'] }),
    });

    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('requireRestaurantOwnership', () => {
  const owned = { restaurants: [{ id: RESTAURANT_ID, owner_id: USER_ID }] };

  it('refuse un utilisateur non connecté', async () => {
    connect({ user: null });

    await expect(requireRestaurantOwnership(RESTAURANT_ID)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it('accepte le propriétaire', async () => {
    connect({
      user: { id: USER_ID },
      tables: { ...account({ roles: ['restaurateur'] }), ...owned },
    });

    const context = await requireRestaurantOwnership(RESTAURANT_ID);
    expect(context).toMatchObject({ userId: USER_ID, restaurantId: RESTAURANT_ID });
  });

  it('répond « introuvable » pour le restaurant d’un autre (indiscernable d’un restaurant inexistant)', async () => {
    connect({
      user: { id: OTHER_ID },
      tables: { ...account({ id: OTHER_ID, roles: ['restaurateur'] }), ...owned },
    });
    // La session de cet autre compte est la sienne : son cookie d'activité porte son identifiant.
    activity = startActivity(OTHER_ID, ['restaurateur'], Date.now());

    await expect(requireRestaurantOwnership(RESTAURANT_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('répond « introuvable » pour un restaurant inexistant', async () => {
    connect({
      user: { id: USER_ID },
      tables: { ...account({ roles: ['restaurateur'] }), restaurants: [] },
    });

    await expect(requireRestaurantOwnership(RESTAURANT_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuse un identifiant mal formé sans interroger la base', async () => {
    connect({
      user: { id: USER_ID },
      tables: { ...account({ roles: ['restaurateur'] }), ...owned },
    });
    const context = await requireUser();
    current.reads.length = 0;

    for (const bad of [
      '',
      'abc',
      '1; drop table restaurants',
      `${RESTAURANT_ID}x`,
      '../etc/passwd',
    ]) {
      await expect(assertRestaurantOwnership(context, bad)).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(current.reads).toEqual([]);
  });

  it('refuse un compte suspendu propriétaire', async () => {
    connect({
      user: { id: USER_ID },
      tables: { ...account({ active: false, roles: ['restaurateur'] }), ...owned },
    });

    await expect(requireRestaurantOwnership(RESTAURANT_ID)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
