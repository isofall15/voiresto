import { describe, expect, it } from 'vitest';
import { readZip } from '../lib/zip.mjs';
import { columnIndex, decodeXml, readXlsx } from '../lib/xlsx.mjs';
import { makeXlsx, makeZip } from './helpers/make-zip';

describe('readZip : lecteur d’archives sans dépendance', () => {
  it.each([8, 0] as const)(
    'lit des entrées compressées (méthode %i) et leur contenu exact',
    (method) => {
      const archive = makeZip({ 'a.txt': 'Bonjour é', 'dossier/b.txt': 'x'.repeat(5000) }, method);
      const zip = readZip(archive);
      expect([...zip.keys()]).toEqual(['a.txt', 'dossier/b.txt']);
      expect(zip.get('a.txt')?.read().toString('utf8')).toBe('Bonjour é');
      expect(zip.get('dossier/b.txt')?.read().toString('utf8')).toHaveLength(5000);
    },
  );

  it('refuse un fichier qui n’est pas une archive ZIP', () => {
    expect(() => readZip(Buffer.from('ceci n’est pas une archive, loin de là'.repeat(5)))).toThrow(
      /fin d’index/,
    );
  });

  it('refuse un index central corrompu', () => {
    const archive = makeZip({ 'a.txt': 'abc' });
    // La signature de l'entrée de l'index central (juste avant la fin) est écrasée.
    const centralOffset = archive.readUInt32LE(archive.length - 22 + 16);
    archive.writeUInt32LE(0xdeadbeef, centralOffset);
    expect(() => readZip(archive)).toThrow(/index central corrompu/);
  });

  it('refuse le format ZIP64 (hors périmètre) avec un message clair', () => {
    const archive = makeZip({ 'a.txt': 'abc' });
    archive.writeUInt16LE(0xffff, archive.length - 22 + 10);
    expect(() => readZip(archive)).toThrow(/ZIP64/);
  });

  it('refuse une entrée chiffrée et une méthode de compression inconnue', () => {
    const encrypted = makeZip({ 'a.txt': 'abc' });
    const centralOffset = encrypted.readUInt32LE(encrypted.length - 22 + 16);
    encrypted.writeUInt16LE(0x1, centralOffset + 8);
    expect(() => readZip(encrypted).get('a.txt')?.read()).toThrow(/chiffrée/);

    const unknown = makeZip({ 'a.txt': 'abc' });
    const offset = unknown.readUInt32LE(unknown.length - 22 + 16);
    unknown.writeUInt16LE(99, offset + 10);
    expect(() => readZip(unknown).get('a.txt')?.read()).toThrow(/Méthode de compression 99/);
  });
});

describe('decodeXml et columnIndex', () => {
  it('décode les entités nommées et numériques, et laisse les inconnues telles quelles', () => {
    expect(decodeXml('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;')).toBe(
      'a & b <c> "d" \'e\'',
    );
    expect(decodeXml('caf&#233; &#xE9;t&#xe9;')).toBe('café été');
    expect(decodeXml('&inconnue;')).toBe('&inconnue;');
  });

  it.each([
    ['A', 0],
    ['B', 1],
    ['Z', 25],
    ['AA', 26],
    ['AB', 27],
  ])('la colonne %s est à l’index %i', (letters, index) => {
    expect(columnIndex(letters)).toBe(index);
  });
});

describe('readXlsx : classeurs OOXML', () => {
  it('lit les feuilles, les chaînes partagées (accents, entités) et comble les cellules vides', () => {
    const workbook = makeXlsx({
      sen_admin1: [
        ['nom', 'code', 'note'],
        ['Kédougou', 'SN11', ''],
        ['Saint-Louis & fils', '', 'x'],
      ],
      autre: [['seule']],
    });
    const sheets = readXlsx(workbook);
    expect(Object.keys(sheets)).toEqual(['sen_admin1', 'autre']);
    expect(sheets.sen_admin1).toEqual([
      ['nom', 'code', 'note'],
      ['Kédougou', 'SN11'],
      ['Saint-Louis & fils', '', 'x'],
    ]);
    expect(sheets.autre).toEqual([['seule']]);
  });

  it('assemble une chaîne partagée découpée en plusieurs segments (texte riche)', () => {
    const zip = makeZip({
      'xl/workbook.xml':
        '<workbook xmlns:r="x"><sheets><sheet name="F1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml':
        '<sst><si><r><t>Saint</t></r><r><t xml:space="preserve">-Louis</t></r></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>12.5</v></c></row></sheetData></worksheet>',
    });
    expect(readXlsx(zip).F1).toEqual([['Saint-Louis', '', '12.5']]);
  });

  it('refuse un classeur sans définition de feuilles', () => {
    expect(() => readXlsx(makeZip({ 'autre.txt': 'x' }))).toThrow(/illisible/);
  });
});
