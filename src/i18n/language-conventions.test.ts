import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Relecture complète des traductions (phase 32, 11/12/2026) : les conventions décidées ici sont gardées par des tests, pour
// qu'une correction ne se perde pas au prochain ajout de texte. Décisions du propriétaire (11/12/2026) : espagnol au
// vouvoiement partout (comme le français) ; portugais du Portugal partout. Choix de l'équipe : anglais américain (comme le
// slogan « Savor »), « email » sans trait d'union, arabe avec le signe du tanwin partout et au singulier pour les consignes.
// Les listes de mots sont des garde-fous contre les formes les plus courantes : elles ne remplacent pas une relecture.

type Messages = { [key: string]: string | Messages };

function load(locale: string): Messages {
  return JSON.parse(
    readFileSync(join(process.cwd(), 'src', 'messages', `${locale}.json`), 'utf8'),
  ) as Messages;
}

/** Tous les textes d'un fichier, avec leur clé complète. */
function flatten(messages: Messages, prefix = ''): [string, string][] {
  return Object.entries(messages).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[prefix + key, value] as [string, string]]
      : flatten(value, `${prefix}${key}.`),
  );
}

const texts = Object.fromEntries(
  ['fr', 'en', 'es', 'pt', 'ar'].map((locale) => [locale, flatten(load(locale))]),
) as Record<string, [string, string][]>;

/** Mots d'un texte : lettres et marques (signe du tanwin compris), sans ponctuation. */
function words(text: string): string[] {
  return text.match(/[\p{L}\p{M}’]+/gu) ?? [];
}

/** Clés des textes qui contiennent l'un des mots donnés (comparaison exacte, sans tenir compte de la casse). */
function keysWithWord(locale: string, forbidden: readonly string[]): string[] {
  const set = new Set(forbidden.map((word) => word.toLowerCase()));
  return texts[locale]!.filter(([, text]) =>
    words(text).some((word) => set.has(word.toLowerCase())),
  ).map(([key]) => key);
}

/** Clés des textes qui correspondent à l'un des motifs donnés. */
function keysMatching(locale: string, patterns: readonly RegExp[]): string[] {
  return texts[locale]!.filter(([, text]) => patterns.some((pattern) => pattern.test(text))).map(
    ([key]) => key,
  );
}

describe('apostrophes (cinq langues)', () => {
  it.each(['fr', 'en', 'es', 'pt', 'ar'])(
    '%s : aucune apostrophe droite (l’apostrophe typographique ’ est la seule permise)',
    (locale) => {
      expect(keysMatching(locale, [/'/])).toEqual([]);
    },
  );
});

describe('espagnol : vouvoiement partout, comme le français', () => {
  // Formes du tutoiement : pronoms, verbes conjugués et impératifs sans équivalent à la troisième personne, formes à
  // pronom collé (« escríbelo »). Les mots qui existent aussi à la troisième personne ou comme noms (« usa », « busca »,
  // « muestra », « vuelve », « espera », « prueba »…) ne sont pas listés : ils sont corrects dans « se muestra »,
  // « El idioma en el que escribe » ou « vuelve a ser visible ».
  const tuteo = [
    'tu',
    'tus',
    'ti',
    'te',
    'tienes',
    'tengas',
    'puedes',
    'quieres',
    'eres',
    'estás',
    'has',
    'sabes',
    'necesitas',
    'recibirás',
    'verás',
    'podrás',
    'tendrás',
    'elige',
    'comprueba',
    'solicita',
    'introduce',
    'inicia',
    'recarga',
    'escríbelo',
    'llámalo',
    'inténtalo',
    'revísalos',
    'compruébalo',
    'elígelo',
    'revisa',
    'corrige',
    'evita',
  ];

  it('aucun texte ne contient une forme de tutoiement', () => {
    expect(keysWithWord('es', tuteo)).toEqual([]);
  });

  it('les textes à l’impératif de politesse existent bien (le contrôle ne passe pas par absence de textes)', () => {
    const polite = keysWithWord('es', ['elija', 'escriba', 'compruebe', 'inténtelo', 'su']);
    expect(polite.length).toBeGreaterThan(100);
  });
});

describe('portugais : portugais du Portugal partout', () => {
  const brazilian = [
    'você',
    'vocês',
    'conexão',
    'conexões',
    'carregando',
    'procurando',
    'pesquisando',
    'preparando',
    'aguardando',
    'demorando',
    'aparelho',
    'configurações',
    'contato',
    'contatos',
    'contatar',
    'salvos',
    'informado',
    'informar',
  ];

  it('aucun texte ne contient un mot propre au portugais du Brésil', () => {
    expect(keysWithWord('pt', brazilian)).toEqual([]);
  });

  it('aucune formule brésilienne (« por enquanto », « no momento », « em um », « em uma », « tamanho grande »)', () => {
    expect(
      keysMatching('pt', [/por enquanto/i, /no momento/i, /\bem uma?\b/i, /tamanho grande/i]),
    ).toEqual([]);
  });

  it('un possessif est toujours précédé de son article (« o seu », « a minha »), jamais seul (« seu », « minha »)', () => {
    const articles = new Set([
      'o',
      'a',
      'os',
      'as',
      'do',
      'da',
      'dos',
      'das',
      'no',
      'na',
      'nos',
      'nas',
      'ao',
      'à',
      'aos',
      'às',
      'pelo',
      'pela',
      'pelos',
      'pelas',
      'num',
      'numa',
      'deste',
      'desta',
      'neste',
      'nesta',
      'dum',
      'duma',
      'um',
      'uma',
    ]);
    const possessives = new Set(['sua', 'suas', 'seu', 'seus', 'minha', 'minhas', 'meu', 'meus']);
    const without = texts.pt!.filter(([, text]) => {
      const list = words(text).map((word) => word.toLowerCase());
      return list.some(
        (word, index) => possessives.has(word) && (index === 0 || !articles.has(list[index - 1]!)),
      );
    });
    expect(without.map(([key]) => key)).toEqual([]);
  });

  it('les mots du Portugal restent employés (le contrôle ne passe pas par absence de textes)', () => {
    expect(keysWithWord('pt', ['ligação']).length).toBeGreaterThan(5);
    expect(keysWithWord('pt', ['palavra-passe', 'palavra']).length).toBeGreaterThan(5);
  });
});

describe('anglais : américain, « email » sans trait d’union, tournures naturelles', () => {
  it('orthographe américaine partout (comme « Savor » du slogan)', () => {
    const british = [
      'neighbourhood',
      'neighbourhoods',
      'kilometre',
      'kilometres',
      'centre',
      'dialling',
      'cancelled',
      'colour',
      'favourite',
      'organise',
      'licence',
      'grey',
      'behaviour',
      'catalogue',
    ];
    expect(keysWithWord('en', british)).toEqual([]);
  });

  it('« email » partout, jamais « e-mail »', () => {
    expect(keysMatching('en', [/e-mail/i])).toEqual([]);
  });

  it('« Internet » prend toujours sa majuscule', () => {
    expect(keysMatching('en', [/\binternet\b/])).toEqual([]);
  });

  it('aucune tournure calquée sur le français', () => {
    const calques = [
      /Write on WhatsApp/,
      /You refused/,
      /One line per return/,
      /lightened/,
      /too heavy/,
      /Professional space/,
      /read with the image/,
    ];
    expect(keysMatching('en', calques)).toEqual([]);
  });
});

describe('arabe : graphie et vocabulaire cohérents', () => {
  // Adverbes à tanwin d'accusatif (« جدًا ») : le signe est écrit partout ou nulle part ; il est écrit partout.
  const withoutTanwin = [
    'أبدا',
    'ارتفاعا',
    'اسما',
    'أولا',
    'بلدا',
    'تلقائيا',
    'جدا',
    'حرفا',
    'دائما',
    'سابقا',
    'شهريا',
    'صالحا',
    'عرضا',
    'فارغا',
    'مؤقتا',
    'مبلغا',
    'مثلا',
    'مموَّلا',
    'موجبا',
    'يدويا',
  ];

  it('le signe du tanwin est écrit sur tous les adverbes et compléments à l’accusatif indéfini', () => {
    expect(keysWithWord('ar', withoutTanwin)).toEqual([]);
  });

  it('les consignes sont au singulier, comme dans tout le reste du fichier (pas « أضيفوا », « اتركوا », « أدخلوا »)', () => {
    expect(keysWithWord('ar', ['أضيفوا', 'اتركوا', 'أدخلوا'])).toEqual([]);
  });

  it('un seul terme pour le superadministrateur (« المدير العام ») et une seule formule pour « jusqu’au »', () => {
    expect(keysMatching('ar', [/المدير الأعلى/, /إلى غاية/])).toEqual([]);
  });
});

describe('modèles d’e-mail de Supabase (cinq langues dans chaque message)', () => {
  const files = ['confirmation', 'recovery', 'password_changed_notification'];
  const read = (name: string) =>
    readFileSync(join(process.cwd(), 'supabase', 'templates', `${name}.html`), 'utf8');
  /** Partie d'un modèle écrite dans une langue (de sa balise « html » à la suivante). */
  const part = (html: string, locale: string) =>
    html.split('<html ').find((block) => block.startsWith(`lang="${locale}"`)) ?? '';

  it.each(files)(
    '%s : espagnol au vouvoiement, portugais du Portugal, apostrophes typographiques en français',
    (name) => {
      const html = read(name);
      const spanish = (part(html, 'es').match(/[\p{L}\p{M}’]+/gu) ?? []).map((word) =>
        word.toLowerCase(),
      );
      expect(spanish.length).toBeGreaterThan(10);
      expect(
        spanish.filter((word) =>
          [
            'tu',
            'tus',
            'tienes',
            'has',
            'escribe',
            'confirma',
            'restablece',
            'ignóralo',
            'elige',
            'abre',
            'contacta',
          ].includes(word),
        ),
      ).toEqual([]);
      expect(part(html, 'pt')).not.toMatch(/você/i);
      expect(part(html, 'fr')).not.toMatch(/\p{L}'\p{L}/u);
    },
  );
});
