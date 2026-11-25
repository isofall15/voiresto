import { describe, expect, it } from 'vitest';
import { EnvValidationError, findExposedSecrets, validateEnvironment } from '../schema';

/** Environnement valide de base (valeurs d'essai), comme dans saaspay-env.test.ts. */
const valid = {
  APP_ENV: 'local',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique-000000000000',
  SUPABASE_SERVICE_ROLE_KEY: 'essai-cle-secrete-0000000000000000',
  UPSTASH_REDIS_REST_URL: 'https://essai.invalid',
  UPSTASH_REDIS_REST_TOKEN: 'essai-jeton-upstash-00000000',
  CRON_SECRET: 'essai-cron-0000000000000000000000000000',
  SECURITY_HMAC_KEY: 'essai-hmac-000000000000000000000000000',
  PRODUCTION_SUPABASE_URLS: 'https://prodproject.supabase.co',
};

const smtp = {
  ...valid,
  SMTP_HOST: 'smtp.exemple.com',
  SMTP_PORT: '587',
  SMTP_FROM: 'notifications@exemple.com',
};

function failure(env: Record<string, string | undefined>): EnvValidationError {
  try {
    validateEnvironment(env);
  } catch (error) {
    if (error instanceof EnvValidationError) return error;
    throw error;
  }
  throw new Error('La validation aurait dû échouer.');
}

describe('SMTP : variables d’environnement des e-mails de notification', () => {
  it('sont facultatives : sans elles, aucun e-mail ne part et l’environnement reste valide', () => {
    const { server } = validateEnvironment(valid);
    expect(server.SMTP_HOST).toBeUndefined();
    expect(server.SMTP_PORT).toBeUndefined();
    expect(server.SMTP_FROM).toBeUndefined();
    expect(server.SMTP_USER).toBeUndefined();
    expect(server.SMTP_PASSWORD).toBeUndefined();
  });

  it('acceptent un serveur d’envoi complet (hôte, port, expéditeur, compte)', () => {
    const { server } = validateEnvironment({
      ...smtp,
      SMTP_SECURE: 'false',
      SMTP_USER: 'compte-essai',
      SMTP_PASSWORD: 'mot de passe avec espaces 123',
    });
    expect(server).toMatchObject({
      SMTP_HOST: 'smtp.exemple.com',
      SMTP_PORT: 587,
      SMTP_SECURE: 'false',
      SMTP_FROM: 'notifications@exemple.com',
      SMTP_USER: 'compte-essai',
      SMTP_PASSWORD: 'mot de passe avec espaces 123',
    });
  });

  it('acceptent un serveur local de test sans compte', () => {
    expect(() =>
      validateEnvironment({
        ...valid,
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '54425',
        SMTP_FROM: 'essai@exemple.test',
      }),
    ).not.toThrow();
  });

  it('exigent l’hôte, le port et l’expéditeur ENSEMBLE', () => {
    for (const partial of [
      { SMTP_HOST: 'smtp.exemple.com' },
      { SMTP_PORT: '587' },
      { SMTP_FROM: 'a@exemple.com' },
      { SMTP_HOST: 'smtp.exemple.com', SMTP_PORT: '587' },
      { SMTP_PORT: '587', SMTP_FROM: 'a@exemple.com' },
    ]) {
      expect(failure({ ...valid, ...partial }).issues.join('\n')).toContain(
        'SMTP_HOST, SMTP_PORT et SMTP_FROM : à renseigner ensemble',
      );
    }
  });

  it('exigent l’identifiant et le mot de passe ENSEMBLE', () => {
    expect(failure({ ...smtp, SMTP_USER: 'compte' }).issues.join('\n')).toContain(
      'SMTP_USER et SMTP_PASSWORD : à renseigner ensemble',
    );
    expect(failure({ ...smtp, SMTP_PASSWORD: 'essai-secret-0000-0000' }).issues.join('\n')).toContain(
      'SMTP_USER et SMTP_PASSWORD : à renseigner ensemble',
    );
  });

  it('refusent un hôte qui n’est pas un nom d’hôte (schéma, chemin, espace, port collé)', () => {
    for (const host of [
      'smtp://smtp.exemple.com',
      'smtp.exemple.com/chemin',
      'smtp exemple',
      'smtp.exemple.com:587',
      '-x.com',
    ]) {
      expect(failure({ ...smtp, SMTP_HOST: host }).issues.join('\n'), host).toContain('SMTP_HOST');
    }
  });

  it('refusent un port hors limites ou non numérique, et une valeur « SMTP_SECURE » inconnue', () => {
    for (const port of ['0', '65536', 'abc', '587.5', '-1']) {
      expect(failure({ ...smtp, SMTP_PORT: port }).issues.join('\n'), port).toContain('SMTP_PORT');
    }
    expect(failure({ ...smtp, SMTP_SECURE: 'oui' }).issues.join('\n')).toContain('SMTP_SECURE');
  });

  it('refusent un expéditeur qui n’est pas une adresse seule (nom affiché, plusieurs adresses, espace)', () => {
    for (const from of [
      'Nearesto <a@exemple.com>',
      'a@exemple.com, b@exemple.com',
      'a b@exemple.com',
      'sans-arobase',
      'a@b',
    ]) {
      expect(failure({ ...smtp, SMTP_FROM: from }).issues.join('\n'), from).toContain('SMTP_FROM');
    }
  });

  it('refusent un caractère de contrôle dans l’identifiant ou le mot de passe (injection de commande SMTP)', () => {
    expect(
      failure({ ...smtp, SMTP_USER: 'compte\r\nRCPT', SMTP_PASSWORD: 'x' }).issues.join('\n'),
    ).toContain('SMTP_USER');
    expect(
      failure({ ...smtp, SMTP_USER: 'compte', SMTP_PASSWORD: 'x\ny' }).issues.join('\n'),
    ).toContain('SMTP_PASSWORD');
  });

  it('les messages d’erreur citent des NOMS de variables, jamais leurs valeurs', () => {
    const issues = failure({
      ...smtp,
      SMTP_USER: 'compte-secret-essai',
      SMTP_PASSWORD: 'mdp\nsecret-essai',
    }).issues.join('\n');
    expect(issues).not.toContain('secret-essai');
  });

  it('le mot de passe SMTP est un secret : il ne peut pas être publié dans une variable NEXT_PUBLIC_', () => {
    const exposed = findExposedSecrets({
      ...smtp,
      SMTP_PASSWORD: 'essai-mot-de-passe-smtp-0000',
      NEXT_PUBLIC_AUTRE: 'essai-mot-de-passe-smtp-0000',
    });
    expect(exposed).toEqual(['NEXT_PUBLIC_AUTRE']);
    expect(failure({ ...smtp, NEXT_PUBLIC_SMTP_PASSWORD: 'x' }).issues.join('\n')).toContain(
      'NEXT_PUBLIC_SMTP_PASSWORD',
    );
  });
});
