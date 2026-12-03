import type { DbClient } from '../identity';

/**
 * Faux client Supabase pour les tests des gardes : une base de lignes en mémoire, interrogée par la même syntaxe que le
 * vrai client (`from(table).select(...).eq(colonne, valeur).maybeSingle()`), et un `auth.getUser()` configurable.
 * Aucun réseau, aucune base : seule la LOGIQUE d'autorisation est testée ici ; la comparaison avec la vraie base et sa
 * RLS est faite par le test d'intégration (tests/supabase/guards.test.ts).
 */
type Row = Record<string, unknown>;

export type FakeOptions = {
  /** Lignes par table. */
  tables?: Record<string, Row[]>;
  /** Utilisateur renvoyé par `auth.getUser()` ; `null` : aucune session. */
  user?: { id: string } | null;
  /** `auth.getUser()` renvoie une erreur (jeton invalide, service indisponible). */
  authError?: boolean;
  /** Niveau d'authentification du jeton, renvoyé par `auth.getClaims()` (« aal2 » par défaut : deux facteurs). */
  aal?: 'aal1' | 'aal2';
  /** `auth.getClaims()` renvoie une erreur. */
  claimsError?: boolean;
  /** Tables dont la lecture échoue (panne de base). */
  failingTables?: string[];
};

export function fakeSupabase(options: FakeOptions = {}): DbClient & { reads: string[] } {
  const reads: string[] = [];

  function builder(table: string) {
    const filters: Array<[string, unknown]> = [];
    const result = () => {
      reads.push(table);
      if (options.failingTables?.includes(table)) return { data: null, error: { code: 'XX000' } };
      const rows = (options.tables?.[table] ?? []).filter((row) =>
        filters.every(([column, value]) => row[column] === value),
      );
      return { data: rows, error: null };
    };

    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return query;
      },
      maybeSingle: async () => {
        const { data, error } = result();
        return { data: data ? (data[0] ?? null) : null, error };
      },
      // « await from(...).select().eq() » : liste de lignes.
      then: (resolve: (value: unknown) => void) => resolve(result()),
    };
    return query;
  }

  return {
    from: (table: string) => builder(table),
    auth: {
      getUser: async () => {
        if (options.authError) return { data: { user: null }, error: { message: 'jwt invalide' } };
        if (!options.user)
          return { data: { user: null }, error: { message: 'Auth session missing!' } };
        return { data: { user: options.user }, error: null };
      },
      getClaims: async () =>
        options.claimsError
          ? { data: null, error: { message: 'revendications illisibles' } }
          : { data: { claims: { aal: options.aal ?? 'aal2' } }, error: null },
    },
    reads,
  } as unknown as DbClient & { reads: string[] };
}

export const USER_ID = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';
export const OTHER_ID = '3d9f7e10-1c2b-4d5e-8a6f-7b8c9d0e1f2a';
export const RESTAURANT_ID = '4b7e9a31-5c2d-4e6f-9a8b-1c3d5e7f9a0b';

/** Lignes d'un compte : profil actif ou non, rôles et permissions individuelles. */
export function account(options: {
  id?: string;
  active?: boolean;
  roles?: string[];
  permissions?: string[];
  rolePermissions?: string[];
}): Record<string, Row[]> {
  const id = options.id ?? USER_ID;
  return {
    profiles: [{ id, is_active: options.active ?? true }],
    user_roles: (options.roles ?? []).map((role) => ({ user_id: id, role })),
    user_permissions: (options.permissions ?? []).map((code) => ({
      user_id: id,
      permission_code: code,
    })),
    role_permissions: (options.rolePermissions ?? []).map((code) => ({
      role: 'superadmin',
      permission_code: code,
    })),
  };
}
