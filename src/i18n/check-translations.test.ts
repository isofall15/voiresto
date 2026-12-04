import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// Teste scripts/check-translations.mjs de bout en bout : le script est lancé comme en
// intégration continue, sur des dossiers de traductions de test (cas valides et invalides).
const script = join(process.cwd(), 'scripts', 'check-translations.mjs');
const NBSP = ' ';

const namespaces = [
  'common',
  'nav',
  'home',
  'auth',
  'dashboard',
  'restaurant',
  'menu',
  'search',
  'subscription',
  'admin',
  'errors',
  'seo',
];

type Messages = Record<string, unknown>;

/** Messages complets et valides : un titre par espace de noms obligatoire. */
function valid(overrides: Messages = {}): Messages {
  const messages: Messages = Object.fromEntries(namespaces.map((ns) => [ns, { title: 'Titre' }]));
  return { ...messages, ...overrides };
}

/** Les cinq langues, complètes : le français d'une part, le même contenu pour les quatre autres. */
function everyLocale(fr: Messages, others: Messages = fr): Record<string, Messages> {
  return { fr, en: others, es: others, pt: others, ar: others };
}

const created: string[] = [];

/** Écrit les fichiers dans un dossier temporaire puis lance le script dessus. */
function run(files: Record<string, Messages | string>, args: string[] = [], strictEnv = '') {
  const dir = mkdtempSync(join(tmpdir(), 'nearesto-i18n-'));
  created.push(dir);
  for (const [locale, content] of Object.entries(files)) {
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    writeFileSync(join(dir, `${locale}.json`), text, 'utf8');
  }
  const result = spawnSync(process.execPath, [script, '--dir', dir, ...args], {
    encoding: 'utf8',
    env: { ...process.env, STRICT_LOCALES: strictEnv },
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

describe('check-translations : cas valides', () => {
  it('accepte les vraies traductions du projet', () => {
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('aucune erreur');
  });

  it('avec STRICT_LOCALES=false, accepte fr et en complets, es, pt et ar pouvant être absents (avertissements)', () => {
    const result = run({ fr: valid(), en: valid() }, [], 'false');

    expect(result.status, result.out).toBe(0);
    expect(result.out).toContain('AVERTISSEMENT [es] fichier absent');
    expect(result.out).toContain('aucune erreur');
  });

  it('avec STRICT_LOCALES=false, accepte une langue facultative incomplète en la signalant par un avertissement', () => {
    const files = { fr: valid(), en: valid(), es: { common: { title: 'Título' } } };
    const result = run(files, [], 'false');

    expect(result.status, result.out).toBe(0);
    expect(result.out).toMatch(/AVERTISSEMENT \[es\] \d+ clé\(s\) manquante\(s\)/);
  });

  it('accepte une typographie française correcte', () => {
    const text = `Attention${NBSP}: «${NBSP}texte${NBSP}» à lire${NBSP}! Vraiment${NBSP}? Et voilà…`;
    const result = run(everyLocale(valid({ home: { title: text } }), valid({ home: { title: 'x' } })));

    expect(result.status, result.out).toBe(0);
  });

  it('accepte les mêmes arguments dans toutes les langues', () => {
    const result = run(
      everyLocale(
        valid({ home: { title: 'Bonjour {name}' } }),
        valid({ home: { title: 'Hello {name}' } }),
      ),
    );

    expect(result.status, result.out).toBe(0);
  });
});

describe('check-translations : cas invalides', () => {
  it('refuse une clé manquante en anglais (langue obligatoire)', () => {
    const result = run({
      fr: valid({ home: { title: 'A', extra: 'B' } }),
      en: valid({ home: { title: 'A' } }),
    });

    expect(result.status).toBe(1);
    expect(result.out).toContain('ERREUR [en] clé manquante : home.extra');
  });

  it('refuse une valeur vide', () => {
    const result = run({ fr: valid({ home: { title: '' } }), en: valid() });

    expect(result.status).toBe(1);
    expect(result.out).toContain('valeur vide : home.title');
  });

  it('refuse une valeur non textuelle et une clé contenant un point', () => {
    const result = run({ fr: valid({ home: { title: 42, 'a.b': 'x' } }), en: valid() });

    expect(result.status).toBe(1);
    expect(result.out).toContain('valeur non textuelle');
    expect(result.out).toContain('ne doit pas contenir de point');
  });

  it('refuse une clé orpheline (absente du français)', () => {
    const result = run({ fr: valid(), en: valid({ home: { title: 'T', seul: 'X' } }) });

    expect(result.status).toBe(1);
    expect(result.out).toContain('ERREUR [en] clé orpheline (absente du français) : home.seul');
  });

  it('refuse des arguments différents entre le français et l’anglais', () => {
    const result = run({
      fr: valid({ home: { title: 'Bonjour {name}' } }),
      en: valid({ home: { title: 'Hello' } }),
    });

    expect(result.status).toBe(1);
    expect(result.out).toContain('arguments différents du français');
  });

  it('refuse un espace de noms obligatoire absent du français', () => {
    const withoutAdmin = Object.fromEntries(
      Object.entries(valid()).filter(([namespace]) => namespace !== 'admin'),
    );
    const result = run({ fr: withoutAdmin, en: valid() });

    expect(result.status).toBe(1);
    expect(result.out).toContain('espace de noms absent : admin');
  });

  it('refuse un fichier JSON invalide et un fichier de référence absent', () => {
    expect(run({ fr: valid(), en: '{ pas du json' }).out).toContain('ERREUR [en] JSON invalide');
    expect(run({ fr: valid(), en: '{ pas du json' }).status).toBe(1);

    const missingFrench = run({ en: valid() });
    expect(missingFrench.status).toBe(1);
    expect(missingFrench.out).toContain('ERREUR [fr] fichier absent');
  });
});

describe('check-translations : typographie française', () => {
  const frenchError = (text: string) => run({ fr: valid({ home: { title: text } }), en: valid() });

  it('refuse une espace ordinaire avant « : ; ? ! » et à l’intérieur des guillemets', () => {
    for (const text of ['Bonjour : ami', 'Oui ; non', 'Vraiment ?', 'Attention !', '« texte »']) {
      const result = frenchError(text);
      expect(result.status, text).toBe(1);
      expect(result.out, text).toContain('espace ordinaire');
    }
  });

  it('refuse l’absence d’espace insécable avant « : ; ? ! »', () => {
    for (const text of ['Bonjour: ami', 'Vraiment?', 'Attention!', 'Oui; non']) {
      const result = frenchError(text);
      expect(result.status, text).toBe(1);
      expect(result.out, text).toContain('espace insécable manquante');
    }
  });

  it('refuse les guillemets droits ou anglais, les guillemets non appariés et les trois points', () => {
    expect(frenchError('Un "mot" ici').out).toContain('guillemets droits ou anglais');
    expect(frenchError('Un “mot” ici').out).toContain('guillemets droits ou anglais');
    expect(frenchError(`«${NBSP}ouvert`).out).toContain('non appariés');
    expect(frenchError('Chargement...').out).toContain('trois points');
  });

  it('ne signale pas les heures, les adresses ni les rapports comme des fautes', () => {
    for (const text of ['Ouvert à 10:30', 'https://exemple.org/page', 'Contraste 7:1']) {
      const french = valid({ home: { title: text } });
      const result = run(everyLocale(french, valid()));
      expect(result.status, `${text}\n${result.out}`).toBe(0);
    }
  });
});

describe('check-translations : indicateur STRICT_LOCALES', () => {
  const incomplete = { fr: valid(), en: valid(), es: { common: { title: 'Título' } } };

  it('est activé par défaut : es, pt et ar sont obligatoires', () => {
    const result = run(incomplete);

    expect(result.status, result.out).toBe(1);
    expect(result.out).toContain('ERREUR [es] clé manquante');
    expect(result.out).toContain('ERREUR [ar] fichier absent');
  });

  it('ne s’assouplit qu’avec STRICT_LOCALES=false', () => {
    expect(run(incomplete, [], 'false').status).toBe(0);
  });

  it('rend es, pt et ar obligatoires avec --strict ou STRICT_LOCALES=true', () => {
    const withFlag = run(incomplete, ['--strict']);
    expect(withFlag.status).toBe(1);
    expect(withFlag.out).toContain('ERREUR [es] clé manquante');
    expect(withFlag.out).toContain('ERREUR [pt] fichier absent');

    expect(run(incomplete, [], 'true').status).toBe(1);
  });
});

describe('check-translations : les cinq langues', () => {
  const title = (value: string) => valid({ home: { title: value } });

  /** Traductions complètes dont une seule langue porte le texte à contrôler. */
  const withText = (locale: string, value: string, french = 'Titre') => ({
    ...everyLocale(title(french), title('x')),
    [locale]: title(value),
  });

  it('les vraies traductions sont complètes, sans aucun avertissement, en mode strict', () => {
    const result = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      env: { ...process.env, STRICT_LOCALES: '' },
    });

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('0 avertissement(s), mode strict');
  });

  it('refuse une valeur vide et des paramètres différents dans une langue autre que fr et en', () => {
    const empty = run(withText('pt', ' '));
    expect(empty.status).toBe(1);
    expect(empty.out).toContain('ERREUR [pt] valeur vide : home.title');

    const params = run(withText('es', 'Hola', 'Bonjour {name}'));
    expect(params.status).toBe(1);
    expect(params.out).toContain('ERREUR [es] arguments différents du français');
  });

  it('exige toutes les formes plurielles de l’arabe', () => {
    const french = '{count, plural, one {# plat} other {# plats}}';
    const files = (arabic: string) => ({
      ...everyLocale(title(french)),
      ar: title(arabic),
    });

    const missing = run(files('{count, plural, one {طبق} other {# طبق}}'));
    expect(missing.status).toBe(1);
    expect(missing.out).toContain('forme(s) plurielle(s) manquante(s), home.title : two, few, many');

    const complete = run(
      files('{count, plural, =1 {طبق} =2 {طبقان} few {# أطباق} many {# طبقًا} other {# طبق}}'),
    );
    expect(complete.status, complete.out).toBe(0);
  });

  it('exige les formes « one » et « other » des autres langues', () => {
    const french = '{count, plural, one {# plat} other {# plats}}';
    const result = run({
      ...everyLocale(title(french)),
      en: title('{count, plural, other {# dishes}}'),
    });

    expect(result.status).toBe(1);
    expect(result.out).toContain('ERREUR [en] forme(s) plurielle(s) manquante(s), home.title : one');
  });

  it.each([
    ['en', 'Loading...', 'trois points'],
    ['en', 'Really ?', 'pas d’espace avant'],
    ['en', 'A « word »', 'guillemets français'],
    ['es', 'Seguro?', 's’ouvre par « ¿ »'],
    ['es', 'Cuidado!', 's’ouvre par « ¡ »'],
    ['pt', 'Atenção : perigo', 'pas d’espace avant'],
    ['ar', 'هل أنت متأكد?', 'point d’interrogation latin'],
    ['ar', 'نعم, لا', 'virgule latine'],
    ['ar', 'نعم; لا', 'point-virgule latin'],
  ])('refuse la ponctuation fautive en « %s » : %s', (locale, value, message) => {
    const result = run(withText(locale, value));

    expect(result.status, result.out).toBe(1);
    expect(result.out.replaceAll("'", '’')).toContain(message);
  });

  it.each([
    ['en', 'Opens at 10:30. Sure? “Yes”…'],
    ['es', '¿Seguro? ¡Sí! Abre a las 10:30…'],
    ['pt', 'Tem a certeza? Abre às 10:30…'],
    ['ar', 'هل أنت متأكد؟ نعم، لا؛ 10:30…'],
  ])('accepte la ponctuation correcte en « %s »', (locale, value) => {
    const result = run(withText(locale, value));

    expect(result.status, result.out).toBe(0);
  });
});
