import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jwtRole } from '../../src/lib/env/schema';
import { localSupabase, type LocalSupabase } from './helpers';

// Test de connexion à Supabase LOCAL (« npm run test:supabase »). La pile doit tourner (« npm run db:start »)
// et .env.local exister (« npm run db:env »). Ces tests vérifient aussi, de bout en bout, la configuration de
// supabase/config.toml : code à six chiffres envoyé par e-mail, durée du jeton d'accès, rotation des jetons.
let local: LocalSupabase;
let admin: SupabaseClient;

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;

beforeAll(() => {
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
});

/** Texte brut d'un message de Mailpit pour une adresse, en attendant son arrivée (au plus 20 s). */
async function waitForMail(email: string): Promise<{ text: string; html: string }> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const search = await fetch(
      `${local.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    );
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    const id = messages[0]?.ID;
    if (id) {
      const message = await fetch(`${local.mailpitUrl}/api/v1/message/${id}`);
      const { Text, HTML } = (await message.json()) as { Text: string; HTML: string };
      return { text: Text, html: HTML };
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Aucun e-mail reçu dans Mailpit pour l'adresse d'essai (${local.mailpitUrl}).`);
}

// Deux nouvelles tentatives au plus : le premier appel à un service resté inactif (réserve de connexions
// de Storage, par exemple) peut dépasser son délai sur un poste chargé. Une vraie panne échoue toujours.
describe('services de la pile locale', { retry: 2 }, () => {
  it('Auth répond', async () => {
    const response = await fetch(`${local.url}/auth/v1/health`, {
      headers: { apikey: local.anonKey },
    });

    expect(response.status).toBe(200);
    expect(((await response.json()) as { name: string }).name).toBe('GoTrue');
  });

  it('l’API de la base (PostgREST) répond avec la clé publique', async () => {
    const response = await fetch(`${local.url}/rest/v1/`, { headers: { apikey: local.anonKey } });

    expect(response.status).toBe(200);
  });

  it('la base PostgreSQL accepte les connexions sur son port', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = connect({ host: local.dbHost, port: local.dbPort, timeout: 5000 });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', reject);
      socket.once('timeout', () => reject(new Error('Délai dépassé vers la base locale.')));
    });
  });

  it('Storage répond au client administrateur', async () => {
    const { error } = await admin.storage.listBuckets();

    expect(error).toBeNull();
  });

  it('Realtime répond', async () => {
    const response = await fetch(`${local.url}/realtime/v1/api/ping`, {
      headers: { apikey: local.anonKey },
    });

    expect(response.status).toBe(200);
  });

  it('le courrier de test (Mailpit) répond', async () => {
    const response = await fetch(`${local.mailpitUrl}/api/v1/info`);

    expect(response.status).toBe(200);
  });

  it('les clés de .env.local ont les bons rôles (publique : anon ; secrète : service_role)', () => {
    expect(jwtRole(local.anonKey)).toBe('anon');
    expect(jwtRole(local.serviceKey)).toBe('service_role');
  });

  it('la clé publique ne peut pas administrer les utilisateurs', async () => {
    const publicClient = createClient(local.url, local.anonKey, noSession);

    const { error } = await publicClient.auth.admin.listUsers();

    expect(error).not.toBeNull();
  });
});

describe('vérification de l’adresse e-mail par un code à six chiffres', () => {
  const email = `essai-${randomUUID()}@exemple.test`;
  const password = `Essai-${randomUUID()}`;
  let userId: string | undefined;

  afterAll(async () => {
    // Nettoyage : l'utilisateur d'essai n'est jamais conservé.
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('exige la confirmation de l’adresse e-mail avant de connecter l’utilisateur', async () => {
    const publicClient = createClient(local.url, local.anonKey, noSession);

    // La gâchette d'inscription exige un nom complet dans les métadonnées de l'inscription.
    const { data, error } = await publicClient.auth.signUp({
      email,
      password,
      options: { data: { full_name: 'Essai Connexion' } },
    });

    expect(error).toBeNull();
    userId = data.user?.id;
    expect(userId).toBeDefined();
    // Confirmation obligatoire (enable_confirmations) : aucune session tant que le code n'est pas saisi.
    expect(data.session).toBeNull();
  });

  it('envoie un e-mail qui contient un code à six chiffres, et non un lien', async () => {
    const { text, html } = await waitForMail(email);

    // Mailpit rend la balise <strong> du modèle par des astérisques dans le texte brut.
    expect(text).toMatch(/Votre code de vérification\s*:\s*\*?\d{6}\*?/);
    expect(`${text}${html}`).not.toContain('/auth/v1/verify');
  });

  it('refuse un mauvais code', async () => {
    const publicClient = createClient(local.url, local.anonKey, noSession);

    const { data, error } = await publicClient.auth.verifyOtp({
      email,
      token: '000000',
      type: 'signup',
    });

    expect(error).not.toBeNull();
    expect(data.session).toBeNull();
  });

  it('accepte le bon code, avec un jeton d’accès de quinze minutes, et fait tourner les jetons de rafraîchissement', async () => {
    const { text } = await waitForMail(email);
    const code = /Votre code de vérification\s*:\s*\*?(\d{6})\*?/.exec(text)?.[1];
    expect(code).toBeDefined();
    const publicClient = createClient(local.url, local.anonKey, noSession);

    const { data, error } = await publicClient.auth.verifyOtp({
      email,
      token: code!,
      type: 'signup',
    });

    expect(error).toBeNull();
    const session = data.session;
    expect(session?.access_token).toBeTruthy();

    // Durée de vie du jeton d'accès : jwt_expiry = 900 s (3 600 avant la campagne d'attaque, constat F5).
    expect(session?.expires_in).toBe(900);

    // Rotation : chaque rafraîchissement émet un NOUVEAU jeton de rafraîchissement.
    const first = session!.refresh_token;
    const refreshed = await publicClient.auth.refreshSession({ refresh_token: first });
    expect(refreshed.error).toBeNull();
    expect(refreshed.data.session?.refresh_token).toBeTruthy();
    expect(refreshed.data.session?.refresh_token).not.toBe(first);
  }, 60_000);
});

describe('rotation des jetons : un ancien jeton rejoué est refusé', () => {
  const email = `rotation-${randomUUID()}@exemple.test`;
  const password = `Essai-${randomUUID()}`;
  let userId: string | undefined;

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('refuse un ancien jeton rejoué une fois la tolérance (10 s) écoulée', async () => {
    // Utilisateur créé déjà confirmé par l'administration : le parcours du code est testé plus haut.
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Essai Rotation' },
    });
    userId = created.data.user?.id;
    expect(userId).toBeDefined();
    const publicClient = createClient(local.url, local.anonKey, noSession);
    const signedIn = await publicClient.auth.signInWithPassword({ email, password });
    const first = signedIn.data.session?.refresh_token;
    expect(first).toBeTruthy();

    // Deux rafraîchissements successifs : chaque jeton est remplacé par un nouveau (rotation).
    const second = await publicClient.auth.refreshSession({ refresh_token: first! });
    expect(second.error).toBeNull();
    const third = await publicClient.auth.refreshSession({
      refresh_token: second.data.session!.refresh_token,
    });
    expect(third.error).toBeNull();
    expect(
      new Set([first, second.data.session!.refresh_token, third.data.session!.refresh_token]).size,
    ).toBe(3);

    // refresh_token_reuse_interval = 10 s : le premier jeton, plus ancien que le parent du jeton actif, est
    // refusé une fois cette tolérance écoulée (un jeton volé et rejoué ne donne plus accès).
    await new Promise((resolve) => setTimeout(resolve, 11_000));
    const replay = await publicClient.auth.refreshSession({ refresh_token: first! });
    expect(replay.error).not.toBeNull();
  }, 60_000);
});
