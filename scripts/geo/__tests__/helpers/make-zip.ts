import { deflateRawSync } from 'node:zlib';

/** Calcul CRC-32 (exigé par le format ZIP ; le lecteur du projet ne le vérifie pas, mais les archives de test restent valides). */
function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Construit une archive ZIP en mémoire : `method` 8 (deflate) ou 0 (stockée). Sert uniquement aux tests. */
export function makeZip(files: Record<string, string | Buffer>, method: 0 | 8 = 8): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const nameBuffer = Buffer.from(name, 'utf8');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    locals.push(local, nameBuffer, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc32(raw), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuffer);

    offset += local.length + nameBuffer.length + data.length;
  }

  const centralSize = centrals.reduce((total, part) => total + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/** Classeur XLSX minimal : une feuille par entrée (lignes de texte), avec chaînes partagées. Sert uniquement aux tests. */
export function makeXlsx(sheets: Record<string, string[][]>): Buffer {
  const shared: string[] = [];
  const indexOf = (text: string) => {
    const found = shared.indexOf(text);
    if (found >= 0) return found;
    shared.push(text);
    return shared.length - 1;
  };
  const escape = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const letter = (index: number) => String.fromCharCode(65 + index);

  const files: Record<string, string> = {};
  const names = Object.keys(sheets);
  names.forEach((name, position) => {
    const rows = sheets[name] ?? [];
    const xml = rows
      .map((row, rowIndex) => {
        const cells = row
          .map((value, columnIndex) =>
            value === ''
              ? ''
              : `<c r="${letter(columnIndex)}${rowIndex + 1}" t="s"><v>${indexOf(value)}</v></c>`,
          )
          .join('');
        return `<row r="${rowIndex + 1}">${cells}</row>`;
      })
      .join('');
    files[`xl/worksheets/sheet${position + 1}.xml`] =
      `<?xml version="1.0"?><worksheet><sheetData>${xml}</sheetData></worksheet>`;
  });
  files['xl/workbook.xml'] =
    `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
      .map(
        (name, position) =>
          `<sheet name="${escape(name)}" sheetId="${position + 1}" r:id="rId${position + 1}"/>`,
      )
      .join('')}</sheets></workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0"?><Relationships>${names
    .map(
      (_, position) =>
        `<Relationship Id="rId${position + 1}" Type="worksheet" Target="worksheets/sheet${position + 1}.xml"/>`,
    )
    .join('')}</Relationships>`;
  files['xl/sharedStrings.xml'] =
    `<?xml version="1.0"?><sst>${shared.map((text) => `<si><t>${escape(text)}</t></si>`).join('')}</sst>`;
  return makeZip(files);
}
