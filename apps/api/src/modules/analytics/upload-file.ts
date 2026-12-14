import { unzipSync } from 'fflate';

/**
 * Turns an uploaded `.csv` or `.xlsx` buffer into a plain table of strings.
 * Only reads data; schema rules live in `upload.ts`.
 */

export type UploadFileFormat = 'csv' | 'xlsx';

export interface UploadTable {
  readonly format: UploadFileFormat;
  /** Header cells exactly as written in the file (trimmed). */
  readonly headers: readonly string[];
  /** Data rows, each padded to the header length. `line` is the 1-based spreadsheet row. */
  readonly rows: readonly UploadTableRow[];
}

export interface UploadTableRow {
  readonly line: number;
  readonly cells: readonly string[];
}

export class UploadFileError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'UploadFileError';
  }
}

/** Uncompressed size cap for the parts of an xlsx we read (zip-bomb guard). */
export const MAX_XLSX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04] as const;

export function detectUploadFormat(fileName: string): UploadFileFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  return null;
}

function isZip(buffer: Uint8Array): boolean {
  return ZIP_SIGNATURE.every((byte, index) => buffer[index] === byte);
}

export function readUploadTable(buffer: Uint8Array, fileName: string): UploadTable {
  const format = detectUploadFormat(fileName);
  if (!format) {
    throw new UploadFileError('Format file tidak didukung. Gunakan file .csv atau .xlsx.');
  }
  if (buffer.length === 0) {
    throw new UploadFileError('File kosong.');
  }

  const grid = format === 'xlsx' ? readXlsxGrid(buffer) : readCsvGrid(buffer);
  return toTable(format, grid);
}

function toTable(format: UploadFileFormat, grid: readonly (readonly string[])[]): UploadTable {
  const headerIndex = grid.findIndex((row) => row.some((cell) => cell.trim().length > 0));
  if (headerIndex === -1) {
    throw new UploadFileError('File tidak berisi data. Baris pertama harus berisi nama kolom.');
  }

  const headerRow = grid[headerIndex] ?? [];
  let width = headerRow.length;
  while (width > 0 && (headerRow[width - 1] ?? '').trim().length === 0) width -= 1;
  const headers = headerRow.slice(0, width).map((cell) => cell.trim());

  const rows: UploadTableRow[] = [];
  for (let index = headerIndex + 1; index < grid.length; index += 1) {
    const raw = grid[index] ?? [];
    const cells = headers.map((_, column) => (raw[column] ?? '').trim());
    const hasExtraValues = raw.slice(width).some((cell) => cell.trim().length > 0);
    if (hasExtraValues) {
      throw new UploadFileError(
        `Baris ${index + 1}: ada nilai di luar kolom yang memiliki judul. Hapus nilai tersebut atau beri judul kolomnya.`,
      );
    }
    if (cells.every((cell) => cell.length === 0)) continue;
    rows.push({ line: index + 1, cells });
  }

  return { format, headers, rows };
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function decodeText(buffer: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    // Excel "CSV (Comma delimited)" on Windows saves as Windows-1252.
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/** Picks `,`, `;` or tab by counting them in the first line, outside quotes. */
export function detectCsvDelimiter(text: string): string {
  const counts = new Map<string, number>([
    [',', 0],
    [';', 0],
    ['\t', 0],
  ]);
  let inQuotes = false;
  for (const char of text) {
    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (char === '\n' || char === '\r')) break;
    else if (!inQuotes && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let best = ',';
  let bestCount = 0;
  for (const [delimiter, count] of counts) {
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

export function parseCsvText(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (text.includes('\u0000')) {
    throw new UploadFileError('Isi file bukan teks CSV. Pastikan file disimpan sebagai .csv.');
  }

  const delimiter = detectCsvDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let index = 0;

  while (index < text.length) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }

    if (char === '"' && field.length === 0) {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (char === '\r' && text[index + 1] === '\n') index += 1;
    } else {
      field += char;
    }
    index += 1;
  }

  if (inQuotes) {
    throw new UploadFileError('Format CSV rusak: ada tanda kutip (") yang tidak ditutup.');
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function readCsvGrid(buffer: Uint8Array): string[][] {
  if (isZip(buffer)) {
    throw new UploadFileError(
      'Isi file adalah Excel (.xlsx), bukan CSV. Ganti ekstensi menjadi .xlsx atau simpan ulang sebagai CSV.',
    );
  }
  return parseCsvText(decodeText(buffer));
}

// ---------------------------------------------------------------------------
// XLSX (first worksheet only; values as displayed in raw form)
// ---------------------------------------------------------------------------

const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export function decodeXmlText(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return XML_ENTITIES[entity] ?? match;
  });
}

function readAttribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes);
  return match ? decodeXmlText(match[1] ?? '') : undefined;
}

/** Concatenates every `<t>` run inside a fragment (handles rich text). */
function collectTextRuns(fragment: string): string {
  let text = '';
  for (const match of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
    text += decodeXmlText(match[1] ?? '');
  }
  return text;
}

export function columnIndexFromRef(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref.toUpperCase())?.[0] ?? '';
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

function readSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const strings: string[] = [];
  for (const match of xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) {
    strings.push(collectTextRuns(match[1] ?? ''));
  }
  return strings;
}

function resolveFirstSheetPath(files: Readonly<Record<string, Uint8Array>>): string {
  const decoder = new TextDecoder();
  const workbook = files['xl/workbook.xml'];
  const rels = files['xl/_rels/workbook.xml.rels'];
  if (workbook && rels) {
    const workbookXml = decoder.decode(workbook);
    const firstSheet = /<sheet\b([^>]*)\/?>/.exec(workbookXml)?.[1] ?? '';
    const relId = readAttribute(firstSheet, 'r:id');
    if (relId) {
      const relsXml = decoder.decode(rels);
      for (const match of relsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
        const attributes = match[1] ?? '';
        if (readAttribute(attributes, 'Id') !== relId) continue;
        const target = readAttribute(attributes, 'Target') ?? '';
        if (target.startsWith('/')) return target.slice(1);
        return `xl/${target.replace(/^\.\//, '')}`;
      }
    }
  }
  return 'xl/worksheets/sheet1.xml';
}

export function parseXlsxSheet(sheetXml: string, sharedStrings: readonly string[]): string[][] {
  const grid: string[][] = [];
  let nextRow = 0;
  for (const rowMatch of sheetXml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowNumber = Number(readAttribute(rowMatch[1] ?? '', 'r'));
    const rowIndex = Number.isInteger(rowNumber) && rowNumber > 0 ? rowNumber - 1 : nextRow;
    nextRow = rowIndex + 1;

    const cells: string[] = [];
    let nextColumn = 0;
    for (const cellMatch of (rowMatch[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cellMatch[1] ?? '';
      const body = cellMatch[2] ?? '';
      const ref = readAttribute(attributes, 'r');
      const column = ref ? columnIndexFromRef(ref) : nextColumn;
      nextColumn = column + 1;

      const type = readAttribute(attributes, 't');
      const rawValue = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = '';
      if (type === 's') {
        value = sharedStrings[Number(rawValue)] ?? '';
      } else if (type === 'inlineStr') {
        value = collectTextRuns(body);
      } else if (type === 'b') {
        value = rawValue === '1' ? 'TRUE' : 'FALSE';
      } else if (rawValue !== undefined) {
        value = decodeXmlText(rawValue);
      }

      while (cells.length < column) cells.push('');
      cells[column] = value;
    }

    while (grid.length < rowIndex) grid.push([]);
    grid[rowIndex] = cells;
  }
  return grid;
}

function readXlsxGrid(buffer: Uint8Array): string[][] {
  if (!isZip(buffer)) {
    throw new UploadFileError(
      'File .xlsx tidak valid. Simpan ulang dari Excel atau Google Sheets sebagai "Excel Workbook (.xlsx)".',
    );
  }

  let totalSize = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(buffer, {
      filter: (file) => {
        const wanted =
          file.name === 'xl/workbook.xml' ||
          file.name === 'xl/_rels/workbook.xml.rels' ||
          file.name === 'xl/sharedStrings.xml' ||
          file.name.startsWith('xl/worksheets/sheet');
        if (!wanted) return false;
        totalSize += file.originalSize;
        if (totalSize > MAX_XLSX_UNCOMPRESSED_BYTES) {
          throw new UploadFileError('Isi file .xlsx terlalu besar setelah diekstrak.');
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof UploadFileError) throw error;
    throw new UploadFileError('File .xlsx rusak atau tidak dapat dibaca.');
  }

  const decoder = new TextDecoder();
  const sheet = files[resolveFirstSheetPath(files)];
  if (!sheet) {
    throw new UploadFileError('Sheet pertama pada file .xlsx tidak ditemukan.');
  }
  const sharedXml = files['xl/sharedStrings.xml'];
  const sharedStrings = readSharedStrings(sharedXml ? decoder.decode(sharedXml) : undefined);
  return parseXlsxSheet(decoder.decode(sheet), sharedStrings);
}
