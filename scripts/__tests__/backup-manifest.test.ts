import { describe, expect, it } from 'vitest';
import {
  buildManifest,
  countCopyRows,
  CopyRowCounter,
  diffRowCounts,
  parseManifest,
  sha256Hex,
} from '../backup/lib/manifest.mjs';

const dump = [
  '-- PostgreSQL database dump',
  '',
  'COPY "public"."countries" ("id", "iso2") FROM stdin;',
  '1\tSN',
  '2\tCI',
  '\\.',
  '',
  'COPY "public"."vide" ("id") FROM stdin;',
  '\\.',
  '',
  'COPY "auth"."users" ("id", "email") FROM stdin;',
  'a\tb@exemple.test',
  '\\N\t\\N',
  '\\.',
  '',
  'COPY "public"."a""b" ("id") FROM stdin;',
  '1',
  '\\.',
  '',
  'RESET ALL;',
].join('\n');

describe('comptage des lignes d’un export COPY', () => {
  it('compte les lignes de chaque table, tables vides comprises', () => {
    expect(countCopyRows(dump)).toEqual({
      'auth.users': 2,
      'public.a"b': 1,
      'public.countries': 2,
      'public.vide': 0,
    });
  });

  it('accepte des fins de ligne Windows', () => {
    expect(countCopyRows(dump.replaceAll('\n', '\r\n'))['public.countries']).toBe(2);
  });

  it('ne prend pas une ligne de données qui ressemble à un en-tête pour une nouvelle table', () => {
    const text = ['COPY "public"."t" ("c") FROM stdin;', 'COPY "public"."x" ("c") FROM stdin;', '\\.'].join('\n');

    expect(countCopyRows(text)).toEqual({ 'public.t': 1 });
  });

  it('refuse un export tronqué (bloc COPY jamais refermé)', () => {
    expect(() => countCopyRows('COPY "public"."t" ("c") FROM stdin;\n1\n2')).toThrow(/tronqué/);
  });

  it('indique par isOpen qu’un bloc est resté ouvert', () => {
    const counter = new CopyRowCounter();
    counter.feed('COPY "public"."t" ("c") FROM stdin;');
    expect(counter.isOpen).toBe(true);
    counter.feed('\\.');
    expect(counter.isOpen).toBe(false);
  });

  it('retourne un objet vide quand il n’y a aucun bloc', () => {
    expect(countCopyRows('SET x = 1;\nRESET ALL;')).toEqual({});
  });
});

describe('manifeste', () => {
  const file = { name: 'data.sql', bytes: 12, sha256: sha256Hex('contenu') };

  it('décrit l’archive sans aucune donnée et totalise les lignes', () => {
    const manifest = buildManifest({
      createdAt: new Date('2026-12-10T02:00:00Z'),
      files: [file, { ...file, name: 'schema.sql' }],
      rows: { 'public.a': 3, 'public.b': 4 },
    });

    expect(manifest.totalRows).toBe(7);
    expect(manifest.files.map((f) => f.name)).toEqual(['data.sql', 'schema.sql']);
    expect(manifest.createdAt).toBe('2026-12-10T02:00:00.000Z');
    expect(parseManifest(JSON.stringify(manifest))).toEqual(manifest);
  });

  it.each([
    ['du texte', 'pas du json'],
    ['un autre format', JSON.stringify({ format: 99, files: [file], rows: {} })],
    ['aucun fichier', JSON.stringify({ format: 1, files: [], rows: {} })],
    ['un chemin dans un nom', JSON.stringify({ format: 1, files: [{ ...file, name: '../x.sql' }], rows: {} })],
    ['une empreinte invalide', JSON.stringify({ format: 1, files: [{ ...file, sha256: 'abc' }], rows: {} })],
    ['un comptage négatif', JSON.stringify({ format: 1, files: [file], rows: { 'public.a': -1 } })],
    ['un nom de table sans schéma', JSON.stringify({ format: 1, files: [file], rows: { a: 1 } })],
    ['des comptages absents', JSON.stringify({ format: 1, files: [file] })],
  ])('refuse %s', (_name, text) => {
    expect(() => parseManifest(text)).toThrow();
  });
});

describe('comparaison des comptages après restauration', () => {
  it('ne signale rien quand tout concorde', () => {
    expect(diffRowCounts({ 'public.a': 2, 'public.b': 0 }, { 'public.a': 2, 'public.b': 0 })).toEqual([]);
  });

  it('signale une table à la mauvaise taille et une table absente', () => {
    expect(diffRowCounts({ 'public.a': 2, 'public.b': 5 }, { 'public.a': 1 })).toEqual([
      { table: 'public.a', expected: 2, actual: 1 },
      { table: 'public.b', expected: 5, actual: null },
    ]);
  });
});
