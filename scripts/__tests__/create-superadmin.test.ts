import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  main,
  promoteFirstSuperadmin,
  readTarget,
  Refusal,
  resetSecondFactor,
} from '../create-superadmin.mjs';

// Le script d'amorçage (prompt 20) avec un faux client : ses refus et ses écritures. Son essai sur la vraie pile locale est
// fait par le parcours de l'administration ; la base, elle, est éprouvée par supabase/tests/database/34-admin-space.test.sql.
const ID = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';
const EMAIL = 'awa-essai@exemple.test';

type State = {
  profile?: { id: string; is_active: boolean } | null;
  roles?: string[];
  superadmins?: number;
  confirmed?: boolean;
  factors?: string[];
};

function fakeClient(state: State) {
  const inserts: [string, unknown][] = [];
  const deleted: string[] = [];
  const profile = state.profile === undefined ? { id: ID, is_active: true } : state.profile;
  const client = {
    from: (table: string) => ({
      select: (_columns: string, options?: { head?: boolean }) => ({
        eq: () => {
          if (table === 'profiles') {
            return { maybeSingle: async () => ({ data: profile, error: null }) };
          }
          return Promise.resolve(
            options?.head
              ? { count: state.superadmins ?? 0, error: null }
              : { data: (state.roles ?? []).map((role) => ({ role })), error: null },
          );
        },
      }),
      insert: async (payload: unknown) => {
        inserts.push([table, payload]);
        return { error: null };
      },
    }),
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: { email_confirmed_at: state.confirmed === false ? null : '2026-12-01' } },
          error: null,
        }),
        mfa: {
          listFactors: async () => ({
            data: { factors: (state.factors ?? []).map((id) => ({ id })) },
            error: null,
          }),
          deleteFactor: async ({ id }: { id: string }) => {
            deleted.push(id);
            return { error: null };
          },
        },
      },
    },
  };
  return { client: client as unknown as SupabaseClient, inserts, deleted };
}

describe('premier superadministrateur', () => {
  it('donne le rôle à un compte inscrit, actif et vérifié', async () => {
    const fake = fakeClient({ roles: ['restaurateur'] });

    expect(await promoteFirstSuperadmin(fake.client, EMAIL)).toBe('promoted');
    expect(fake.inserts).toEqual([['user_roles', { user_id: ID, role: 'superadmin' }]]);
  });

  it.each([
    ['aucun compte', { profile: null }],
    ['compte suspendu', { profile: { id: ID, is_active: false } }],
    ['adresse non vérifiée', { confirmed: false }],
    ['un superadministrateur existe déjà', { superadmins: 1 }],
  ] satisfies [string, State][])('refuse : %s, sans rien écrire', async (_name, state) => {
    const fake = fakeClient(state);

    await expect(promoteFirstSuperadmin(fake.client, EMAIL)).rejects.toBeInstanceOf(Refusal);
    expect(fake.inserts).toEqual([]);
  });

  it('ne fait rien si ce compte l’est déjà', async () => {
    const fake = fakeClient({ roles: ['superadmin'], superadmins: 1 });

    expect(await promoteFirstSuperadmin(fake.client, EMAIL)).toBe('already');
    expect(fake.inserts).toEqual([]);
  });
});

describe('téléphone perdu', () => {
  it('retire les facteurs d’un compte d’administration et trace l’opération', async () => {
    const fake = fakeClient({ roles: ['admin'], factors: ['a', 'b'] });

    expect(await resetSecondFactor(fake.client, EMAIL)).toBe(2);
    expect(fake.deleted).toEqual(['a', 'b']);
    expect(fake.inserts).toEqual([
      ['audit_logs', expect.objectContaining({ action: 'user.mfa_reset', resource_id: ID })],
    ]);
    expect(JSON.stringify(fake.inserts)).not.toContain(EMAIL);
  });

  it('refuse un compte qui n’est pas d’administration', async () => {
    const fake = fakeClient({ roles: ['restaurateur'], factors: ['a'] });

    await expect(resetSecondFactor(fake.client, EMAIL)).rejects.toBeInstanceOf(Refusal);
    expect(fake.deleted).toEqual([]);
  });
});

describe('base visée', () => {
  const local = {
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
    SUPABASE_SERVICE_ROLE_KEY: 'essai-cle-secrete',
  };
  const remote = { ...local, NEXT_PUBLIC_SUPABASE_URL: 'https://essaiprojet.supabase.co' };

  it('une base locale ne demande aucune confirmation', () => {
    expect(readTarget(local, undefined).host).toBe('127.0.0.1');
  });

  it('une base distante exige l’hôte exact', () => {
    expect(() => readTarget(remote, undefined)).toThrow(Refusal);
    expect(() => readTarget(remote, 'autre.supabase.co')).toThrow(Refusal);
    expect(readTarget(remote, 'essaiprojet.supabase.co').host).toBe('essaiprojet.supabase.co');
  });

  it('exige l’adresse et la clé', () => {
    expect(() => readTarget({}, undefined)).toThrow(Refusal);
  });
});

describe('ligne de commande', () => {
  afterEach(() => vi.restoreAllMocks());

  it('explique son usage sans adresse ou avec une option inconnue', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    for (const argv of [[], ['--email', 'pas-une-adresse'], ['--force']]) {
      expect(await main(argv, {})).toBe(2);
    }
    expect(error).toHaveBeenCalled();
  });

  it('n’affiche jamais la clé secrète, même en refusant', async () => {
    const output: string[] = [];
    for (const method of ['log', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void output.push(args.join(' ')));
    }

    const status = await main(['--email', EMAIL], {
      NEXT_PUBLIC_SUPABASE_URL: 'https://essaiprojet.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'essai-cle-secrete',
    });

    expect(status).toBe(1);
    expect(output.join('\n')).toContain('--confirm essaiprojet.supabase.co');
    expect(output.join('\n')).not.toContain('essai-cle-secrete');
  });
});
