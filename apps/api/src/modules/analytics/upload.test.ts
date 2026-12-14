import type { Server } from 'node:http';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@smart-catering/db';
import type { ApiSuccess, ProblemDetails } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import { ApiHttpError } from '../../lib/errors.js';
import { generateOpenApiDocument } from '../../lib/openapi.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import {
  AnalyticsService,
  PrismaAnalyticsRepository,
  type AnalyticsRepository,
  type AnalyticsUploadInsertCounts,
  type AnalyticsUploadMenuRecord,
  type AnalyticsUploadOrderInput,
  type AnalyticsUploadRepository,
  type AnalyticsUploadResultDto,
} from './index.js';
import {
  buildUploadPlan,
  describeUploadIssues,
  invoiceNumberForOrder,
  parseRupiah,
  parseUploadDate,
  parseUploadTime,
  type PlannedOrder,
} from './upload.js';
import {
  UploadFileError,
  columnIndexFromRef,
  detectCsvDelimiter,
  parseCsvText,
  readUploadTable,
} from './upload-file.js';

const MENUS: AnalyticsUploadMenuRecord[] = [
  { id: 'm-ayam', name: 'Nasi Box Ayam Bakar', price: 25_000 },
  { id: 'm-rendang', name: 'Nasi Box Rendang', price: 35_000 },
];

const HEADER =
  'no_pesanan,tanggal_acara,jam_acara,nama_pelanggan,alamat,nama_menu,porsi,harga_satuan,status_pesanan,jumlah_dibayar,tanggal_bayar,metode_bayar';

/**
 * Two orders, hand-checkable:
 *   HIST-001 2026-11-05  Ayam 100 x 25.000 + Rendang 20 x 34.000 = 3.180.000, paid in full
 *   HIST-002 2026-11-20  Rendang 50 x 35.000 (menu price)        = 1.750.000, DP 1.000.000
 */
const VALID_CSV = [
  HEADER,
  'HIST-001,2026-11-05,11:30,Bu Sari,"Jl. Kaliurang KM 5, Sleman",Nasi Box Ayam Bakar,100,25000,SELESAI,3180000,2026-11-06,TRANSFER_BCA',
  'HIST-001,2026-11-05,11:30,Bu Sari,"Jl. Kaliurang KM 5, Sleman",nasi box rendang,20,Rp34.000,SELESAI,3180000,2026-11-06,TRANSFER_BCA',
  'HIST-002,20/11/2026,,PT Maju,,Nasi Box Rendang,50,,DIKONFIRMASI,1.000.000,,',
].join('\n');

function csv(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function plan(text: string, menus = MENUS) {
  return buildUploadPlan(readUploadTable(csv(text), 'rekap.csv'), menus);
}

function expectIssues(text: string): string {
  const result = plan(text);
  expect(result.ok).toBe(false);
  return result.ok ? '' : describeUploadIssues(result.issues, 50);
}

function buildXlsx(rows: readonly (readonly (string | number)[])[]): Uint8Array {
  const shared: string[] = [];
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sheetRows = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((value, columnIndex) => {
          const ref = `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}`;
          if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`;
          if (value === '') return '';
          shared.push(value);
          return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
        })
        .join('');
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join('');
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Rekap" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8(
      `<sst>${shared.map((value) => `<si><t xml:space="preserve">${escape(value)}</t></si>`).join('')}</sst>`,
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      `<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`,
    ),
  });
}

class InMemoryUploadRepository implements AnalyticsUploadRepository {
  public readonly inserted: { orders: AnalyticsUploadOrderInput[]; isSynthetic: boolean }[] = [];

  public constructor(
    private readonly existingOrders: string[] = [],
    private readonly existingInvoices: string[] = [],
  ) {}

  public async findMenusForUpload(): Promise<readonly AnalyticsUploadMenuRecord[]> {
    return MENUS;
  }

  public async findExistingDocumentNumbers(
    orderNumbers: readonly string[],
    invoiceNumbers: readonly string[],
  ) {
    const lower = (values: readonly string[]) => new Set(values.map((v) => v.toLowerCase()));
    const wantedOrders = lower(orderNumbers);
    const wantedInvoices = lower(invoiceNumbers);
    return {
      orderNumbers: this.existingOrders.filter((value) => wantedOrders.has(value.toLowerCase())),
      invoiceNumbers: this.existingInvoices.filter((value) =>
        wantedInvoices.has(value.toLowerCase()),
      ),
    };
  }

  public async insertUploadedOrders(
    orders: readonly AnalyticsUploadOrderInput[],
    isSynthetic: boolean,
  ): Promise<AnalyticsUploadInsertCounts> {
    this.inserted.push({ orders: [...orders], isSynthetic });
    return {
      orders: orders.length,
      orderItems: orders.reduce((sum, order) => sum + order.items.length, 0),
      invoices: orders.length,
      payments: orders.filter((order) => order.payment).length,
    };
  }
}

const unusedKpiRepository: AnalyticsRepository = {
  findOrdersForPeriod: async () => [],
  findFeedbacks: async () => [],
};

function makeService(uploadRepository = new InMemoryUploadRepository()) {
  return new AnalyticsService({
    repository: unusedKpiRepository,
    uploadRepository,
    minDpPercentage: 0.6,
  });
}

describe('upload file reader', () => {
  it('detects the delimiter used by Indonesian Excel exports', () => {
    expect(detectCsvDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectCsvDelimiter('"a,b";c;d\n')).toBe(';');
    expect(detectCsvDelimiter('a\tb\n')).toBe('\t');
    expect(detectCsvDelimiter('a,b\n')).toBe(',');
  });

  it('parses quotes, escaped quotes, CRLF and a BOM', () => {
    expect(parseCsvText('﻿a,b\r\n"x, ""y""",2\r\n')).toEqual([
      ['a', 'b'],
      ['x, "y"', '2'],
    ]);
    expect(() => parseCsvText('a,b\n"open,1')).toThrow(UploadFileError);
  });

  it('decodes Windows-1252 CSV saved by Excel on Windows', () => {
    const bytes = new Uint8Array([...csv('nama\nCaf'), 0xe9, 0x0a]);
    expect(readUploadTable(bytes, 'x.csv').rows[0]?.cells).toEqual(['Café']);
  });

  it('skips blank rows and keeps 1-based spreadsheet line numbers', () => {
    const table = readUploadTable(csv('a,b\n\n1,2\n,\n3,4\n'), 'x.CSV');
    expect(table.format).toBe('csv');
    expect(table.rows.map((row) => row.line)).toEqual([3, 5]);
  });

  it('rejects values outside titled columns, wrong extensions and mismatched content', () => {
    expect(() => readUploadTable(csv('a,b\n1,2,3\n'), 'x.csv')).toThrow(/Baris 2/);
    expect(() => readUploadTable(csv('a'), 'x.xls')).toThrow(/\.csv atau \.xlsx/);
    expect(() => readUploadTable(csv('a,b'), 'x.xlsx')).toThrow(/\.xlsx tidak valid/);
    expect(() => readUploadTable(buildXlsx([['a']]), 'x.csv')).toThrow(/bukan CSV/);
    expect(() => readUploadTable(new Uint8Array(), 'x.csv')).toThrow(/kosong/);
  });

  it('reads the first sheet of an xlsx with shared strings and numbers', () => {
    const table = readUploadTable(
      buildXlsx([
        ['no_pesanan', 'porsi', 'catatan'],
        ['A & B', 100, ''],
        ['C', 5, 'x'],
      ]),
      'rekap.xlsx',
    );
    expect(table.format).toBe('xlsx');
    expect(table.headers).toEqual(['no_pesanan', 'porsi', 'catatan']);
    expect(table.rows).toEqual([
      { line: 2, cells: ['A & B', '100', ''] },
      { line: 3, cells: ['C', '5', 'x'] },
    ]);
    expect(columnIndexFromRef('AA10')).toBe(26);
  });

  it('rejects a corrupt xlsx', () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    expect(() => readUploadTable(bytes, 'x.xlsx')).toThrow(UploadFileError);
  });
});

describe('upload cell parsers', () => {
  it('parses dates as UTC midnight, including Excel serials', () => {
    expect(parseUploadDate('2026-12-20')).toEqual({ value: new Date('2026-12-20T00:00:00.000Z') });
    expect(parseUploadDate('20/12/2026')).toEqual({ value: new Date('2026-12-20T00:00:00.000Z') });
    expect(parseUploadDate('5-1-2027')).toEqual({ value: new Date('2027-01-05T00:00:00.000Z') });
    expect(parseUploadDate('46376')).toEqual({ value: new Date('2026-12-20T00:00:00.000Z') });
    expect(parseUploadDate('2026-02-30')).toHaveProperty('error');
    expect(parseUploadDate('12/20/2026')).toHaveProperty('error');
    expect(parseUploadDate('kemarin')).toHaveProperty('error');
  });

  it('parses times and defaults blank to 12:00', () => {
    expect(parseUploadTime('')).toEqual({ value: '12:00' });
    expect(parseUploadTime('9.30')).toEqual({ value: '09:30' });
    expect(parseUploadTime('11:30:00')).toEqual({ value: '11:30' });
    expect(parseUploadTime('0.5')).toEqual({ value: '12:00' });
    expect(parseUploadTime('25:00')).toHaveProperty('error');
  });

  it('parses whole Rupiah and refuses decimals', () => {
    expect(parseRupiah('10000', 'x')).toEqual({ value: 10_000 });
    expect(parseRupiah('Rp 1.250.000', 'x')).toEqual({ value: 1_250_000 });
    expect(parseRupiah('1,250,000', 'x')).toEqual({ value: 1_250_000 });
    expect(parseRupiah('10.5', 'x')).toHaveProperty('error');
    expect(parseRupiah('1.250,000', 'x')).toHaveProperty('error');
    expect(parseRupiah('-5000', 'x')).toHaveProperty('error');
  });

  it('derives the invoice number from the order number', () => {
    expect(invoiceNumberForOrder('ORD-202611-AB12')).toBe('INV-202611-AB12');
    expect(invoiceNumberForOrder('HIST-001')).toBe('INV-HIST-001');
  });
});

describe('buildUploadPlan', () => {
  it('groups rows into orders with totals, payments and defaults', () => {
    const result = plan(VALID_CSV);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rowCount).toBe(3);

    const [first, second] = result.orders as [PlannedOrder, PlannedOrder];
    expect(first).toMatchObject({
      orderNumber: 'HIST-001',
      invoiceNumber: 'INV-HIST-001',
      eventDate: new Date('2026-11-05T00:00:00.000Z'),
      eventTime: '11:30',
      deliveryAddress: 'Jl. Kaliurang KM 5, Sleman',
      status: 'DELIVERED',
      totalAmount: 3_180_000,
      paidAmount: 3_180_000,
      paymentStatus: 'PAID',
      paidOffAt: new Date('2026-11-06T00:00:00.000Z'),
      payment: { paymentType: 'FINAL_PAYMENT', amount: 3_180_000, method: 'TRANSFER_BCA' },
    });
    expect(
      first.items.map((item) => [item.menuId, item.portion, item.unitPrice, item.subtotal]),
    ).toEqual([
      ['m-ayam', 100, 25_000, 2_500_000],
      ['m-rendang', 20, 34_000, 680_000],
    ]);

    expect(second).toMatchObject({
      eventDate: new Date('2026-11-20T00:00:00.000Z'),
      eventTime: '12:00',
      deliveryAddress: '-',
      status: 'CONFIRMED',
      totalAmount: 1_750_000,
      paymentStatus: 'PARTIALLY_PAID',
      dpPaidAt: new Date('2026-11-20T00:00:00.000Z'),
      paidOffAt: null,
      payment: { paymentType: 'DOWN_PAYMENT', amount: 1_000_000, method: 'IMPOR_DATA' },
    });
  });

  it('accepts header variants and leaves unpaid orders without a payment', () => {
    const result = plan(
      'No Pesanan;Tanggal Acara;Nama Pelanggan;Nama Menu;Porsi;Status Pesanan\nX-1;2026-12-01;Andi;Nasi Box Ayam Bakar;10;batal\n',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.orders[0]).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'UNPAID',
      payment: null,
      totalAmount: 250_000,
    });
  });

  it('reports missing, unknown and duplicated columns', () => {
    expect(expectIssues('no_pesanan,tanggal_acara\nA,2026-01-01')).toContain(
      'Kolom wajib belum ada: nama_pelanggan, nama_menu, porsi, status_pesanan.',
    );
    expect(expectIssues(`${HEADER},diskon\n`)).toContain('Kolom "diskon" tidak dikenal');
    expect(expectIssues(`${HEADER},porsi\n`)).toContain('muncul lebih dari sekali');
    expect(expectIssues(`${HEADER}\n`)).toContain('tidak berisi baris data');
  });

  it('names the row and column of every invalid cell', () => {
    const message = expectIssues(
      [
        HEADER,
        'A-1,2026-12-01,,Andi,,Menu Hilang,10,,SELESAI,,,',
        'A-2,2026-12-01,,Andi,,Nasi Box Ayam Bakar,0,,SELESAI,,,',
        'A-3,2026-12-01,,Andi,,Nasi Box Ayam Bakar,1.5,,SELESAI,,,',
        'A-4,31/02/2026,,Andi,,Nasi Box Ayam Bakar,10,,SELESAI,,,',
        'A-5,2026-12-01,,Andi,,Nasi Box Ayam Bakar,10,,DIKIRIM,,,',
        'A 6,2026-12-01,,Andi,,Nasi Box Ayam Bakar,10,,SELESAI,,,',
        'A-7,2026-12-01,,,,Nasi Box Ayam Bakar,10,,SELESAI,,,',
        'A-8,2026-12-01,,Andi,,Nasi Box Ayam Bakar,10,,SELESAI,9999999,,',
        'A-9,2026-12-01,,Andi,,Nasi Box Ayam Bakar,10,,DRAFT,1000,,',
        'A-10,2026-12-01,,Andi,,Nasi Box Ayam Bakar,10,,SELESAI,,2026-12-01,',
        'A-11,2026-12-01,,Andi,,Nasi Box Ayam Bakar,10,abc,KIRIM,,,',
        'A-12,2026-12-01,99:00,Andi,,Nasi Box Ayam Bakar,10,,SELESAI,,,',
      ].join('\n'),
    );
    expect(message).toMatch(/^File tidak diimpor, tidak ada data yang berubah\./);
    expect(message).toContain('Baris 2: menu "Menu Hilang" tidak ditemukan');
    expect(message).toContain('Baris 3: porsi harus lebih dari 0.');
    expect(message).toContain('Baris 4: porsi "1.5" harus bilangan bulat');
    expect(message).toContain('Baris 5: tanggal_acara: tanggal "31/02/2026" tidak valid');
    expect(message).toContain('Baris 6: status_pesanan "DIKIRIM" tidak dikenal');
    expect(message).toContain('Baris 7: no_pesanan "A 6" hanya boleh');
    expect(message).toContain('Baris 8: kolom nama_pelanggan wajib diisi.');
    expect(message).toContain('Baris 9: jumlah_dibayar (9999999) lebih besar dari total');
    expect(message).toContain('Baris 10: pesanan berstatus DRAFT belum boleh memiliki pembayaran.');
    expect(message).toContain('Baris 11: tanggal_bayar diisi tetapi jumlah_dibayar kosong');
    expect(message).toContain('Baris 12: harga_satuan "abc" harus angka Rupiah bulat');
    expect(message).toContain('Baris 12: status_pesanan "KIRIM" tidak dikenal');
    expect(message).toContain('Baris 13: jam "99:00" tidak valid');
  });

  it('requires order-level columns to match across rows of one order', () => {
    const message = expectIssues(
      [
        HEADER,
        'B-1,2026-12-01,,Andi,,Nasi Box Ayam Bakar,10,,SELESAI,,,',
        'B-1,2026-12-02,,Andi,,Nasi Box Rendang,10,,SELESAI,,,',
        'B-1,2026-12-01,,Andi,,Nasi Box Ayam Bakar,5,,SELESAI,,,',
        'b-1,2026-12-01,,Andi,,Nasi Box Ayam Bakar,5,,SELESAI,,,',
      ].join('\n'),
    );
    expect(message).toContain(
      'Baris 3: kolom tanggal_acara berbeda dengan baris 2 untuk pesanan B-1.',
    );
    expect(message).toContain(
      'Baris 4: menu "Nasi Box Ayam Bakar" muncul dua kali di pesanan B-1.',
    );
    expect(message).toContain('Baris 5: no_pesanan "b-1" sama dengan "B-1"');
  });

  it('rejects ambiguous menu names', () => {
    const result = plan(`${HEADER}\nC-1,2026-12-01,,Andi,,Nasi Box Ayam Bakar,10,,SELESAI,,,`, [
      ...MENUS,
      { id: 'm-dup', name: 'NASI BOX AYAM BAKAR', price: 1 },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.message).toContain('lebih dari satu menu');
  });

  it('caps the number of rows per upload', () => {
    const rows = Array.from(
      { length: 5001 },
      (_, index) => `D-${index},2026-12-01,,Andi,,Nasi Box Ayam Bakar,1,,SELESAI,,,`,
    );
    expect(expectIssues([HEADER, ...rows].join('\n'))).toContain('Batas maksimal 5000 baris');
  });

  it('summarises long issue lists', () => {
    const issues = Array.from({ length: 12 }, (_, index) => ({
      line: index + 2,
      column: null,
      message: 'x.',
    }));
    expect(describeUploadIssues(issues)).toContain('(dan 4 masalah lain)');
  });
});

describe('AnalyticsService.importUpload', () => {
  it('writes every order with minimum DP and the synthetic flag, then summarises', async () => {
    const repository = new InMemoryUploadRepository();
    const result = await makeService(repository).importUpload({
      buffer: csv(VALID_CSV),
      fileName: 'rekap-november.csv',
      isSynthetic: true,
    });

    expect(result).toEqual({
      fileName: 'rekap-november.csv',
      format: 'csv',
      isSynthetic: true,
      rowsRead: 3,
      ordersCreated: 2,
      orderItemsCreated: 3,
      paymentsCreated: 2,
      totalPortions: 170,
      totalAmount: 4_930_000,
      eventDateRange: { from: '2026-11-05', to: '2026-11-20' },
      orderNumbers: ['HIST-001', 'HIST-002'],
    });
    expect(repository.inserted).toHaveLength(1);
    expect(repository.inserted[0]?.isSynthetic).toBe(true);
    expect(repository.inserted[0]?.orders[0]).toMatchObject({
      minDpPercentage: 0.6,
      minDpAmount: 1_908_000,
    });
  });

  it('imports an xlsx with Excel date serials the same way', async () => {
    const repository = new InMemoryUploadRepository();
    const result = await makeService(repository).importUpload({
      buffer: buildXlsx([
        ['no_pesanan', 'tanggal_acara', 'nama_pelanggan', 'nama_menu', 'porsi', 'status_pesanan'],
        ['X-1', 46376, 'Andi', 'Nasi Box Ayam Bakar', 40, 'SELESAI'],
      ]),
      fileName: 'rekap.xlsx',
      isSynthetic: false,
    });
    expect(result).toMatchObject({ format: 'xlsx', ordersCreated: 1, totalAmount: 1_000_000 });
    expect(repository.inserted[0]?.orders[0]?.eventDate).toEqual(
      new Date('2026-12-20T00:00:00.000Z'),
    );
    expect(repository.inserted[0]?.isSynthetic).toBe(false);
  });

  it('rejects the whole file when an order or invoice number already exists', async () => {
    const repository = new InMemoryUploadRepository(['hist-001'], ['INV-HIST-002']);
    const error = await makeService(repository)
      .importUpload({ buffer: csv(VALID_CSV), fileName: 'r.csv', isSynthetic: false })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiHttpError);
    const problem = error as ApiHttpError;
    expect(problem.status).toBe(422);
    expect(problem.detail).toContain('Baris 2: no_pesanan "HIST-001" sudah ada di sistem.');
    expect(problem.detail).toContain('Baris 4: nomor invoice "INV-HIST-002"');
    expect(problem.errors?.map((item) => item.path)).toEqual([
      'rows[2].no_pesanan',
      'rows[4].no_pesanan',
    ]);
    expect(repository.inserted).toHaveLength(0);
  });

  it('turns unreadable files into 422 with a file-level path', async () => {
    const error = (await makeService()
      .importUpload({ buffer: csv('x'), fileName: 'data.pdf', isSynthetic: false })
      .catch((caught: unknown) => caught)) as ApiHttpError;
    expect(error.status).toBe(422);
    expect(error.errors?.[0]?.path).toBe('file');
  });
});

class InMemoryAuthRepository implements AuthRepository {
  private readonly users: Map<string, UserRecord>;

  public constructor(users: readonly UserRecord[]) {
    this.users = new Map(users.map((user) => [user.id, user]));
  }

  public async findByUsername(username: string): Promise<UserRecord | null> {
    return Array.from(this.users.values()).find((user) => user.username === username) ?? null;
  }

  public async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async createUser(): Promise<UserRecord> {
    throw new Error('Not used in upload tests');
  }

  public async listUsers(): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>> {
    return { items: Array.from(this.users.values()), total: this.users.size };
  }
}

let activeServer: Server | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
});

async function startUploadApp(uploadRepository = new InMemoryUploadRepository()) {
  const makeUser = (id: string, username: string, role: 'ADMIN' | 'STAFF'): UserRecord =>
    Object.freeze({
      id,
      username,
      passwordHash: hashPassword('Password123!'),
      name: username,
      role,
      whatsappNumber: null,
      isActive: true,
      createdAt: new Date('2026-11-01T00:00:00.000Z'),
      updatedAt: new Date('2026-11-01T00:00:00.000Z'),
    });
  const admin = makeUser('usr_admin', 'admin', 'ADMIN');
  const staff = makeUser('usr_staff', 'staff', 'STAFF');
  const envOverride = {
    NODE_ENV: 'test',
    DOCS_ENABLED: 'true',
    AUTH_TOKEN_SECRET: 'test-analytics-upload-secret-at-least-32-chars!',
  };
  const tokenManager = new AuthTokenManager({ envOverride });
  const authService = new AuthService({
    repository: new InMemoryAuthRepository([admin, staff]),
    tokenManager,
  });
  const app = createApiApp(envOverride, {
    authService,
    analyticsService: makeService(uploadRepository),
  });
  const origin = await new Promise<string>((resolveListening) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const address = activeServer!.address();
      resolveListening(
        `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`,
      );
    });
  });
  const sign = (user: UserRecord) =>
    tokenManager.sign({ sub: user.id, username: user.username, role: user.role }).token;
  return { origin, adminToken: sign(admin), staffToken: sign(staff), uploadRepository };
}

function form(content: Uint8Array | string, fileName: string, fields: Record<string, string> = {}) {
  const body = new FormData();
  const bytes = typeof content === 'string' ? csv(content) : content;
  body.append('file', new Blob([bytes]), fileName);
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return body;
}

describe('POST /api/v1/analytics/upload', () => {
  const url = (origin: string) => `${origin}/api/v1/analytics/upload`;

  it('requires authentication and the ADMIN role', async () => {
    const { origin, staffToken, uploadRepository } = await startUploadApp();
    const anonymous = await fetch(url(origin), { method: 'POST', body: form(VALID_CSV, 'r.csv') });
    expect(anonymous.status).toBe(401);
    const staff = await fetch(url(origin), {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}` },
      body: form(VALID_CSV, 'r.csv'),
    });
    expect(staff.status).toBe(403);
    expect(uploadRepository.inserted).toHaveLength(0);
  });

  it('imports a valid file as ADMIN and returns 201 with the summary', async () => {
    const { origin, adminToken, uploadRepository } = await startUploadApp();
    const res = await fetch(url(origin), {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form(VALID_CSV, 'rekap pesanan.csv', { isSynthetic: 'true' }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as ApiSuccess<AnalyticsUploadResultDto>;
    expect(body.data).toMatchObject({
      fileName: 'rekap pesanan.csv',
      ordersCreated: 2,
      isSynthetic: true,
    });
    expect(uploadRepository.inserted[0]?.isSynthetic).toBe(true);
  });

  it('answers invalid uploads with RFC 9457 problem+json 422', async () => {
    const { origin, adminToken, uploadRepository } = await startUploadApp();
    const post = (body: FormData | string, contentType?: string) =>
      fetch(url(origin), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          ...(contentType ? { 'Content-Type': contentType } : {}),
        },
        body,
      });

    const cases: Array<[Response, string]> = [
      [await post('{}', 'application/json'), 'multipart/form-data'],
      [await post(new FormData()), 'Pilih file'],
      [await post(form('a', 'data.txt')), '.csv atau .xlsx'],
      [await post(form(VALID_CSV, 'r.csv', { isSynthetic: 'ya' })), 'isSynthetic'],
      [await post(form(VALID_CSV, 'r.csv', { other: '1' })), 'field lain'],
      [await post(form(new Uint8Array(4 * 1024 * 1024 + 1), 'big.csv')), 'batas 4 MB'],
      [
        await post(form(`${HEADER}\nE-1,2026-12-01,,Andi,,Menu Hilang,10,,SELESAI,,,`, 'r.csv')),
        'Baris 2: menu "Menu Hilang" tidak ditemukan',
      ],
    ];
    for (const [res, expected] of cases) {
      expect(res.status, expected).toBe(422);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(((await res.json()) as ProblemDetails).detail, expected).toContain(expected);
    }

    const twoFiles = form(VALID_CSV, 'a.csv');
    twoFiles.append('file', new Blob([csv(VALID_CSV)]), 'b.csv');
    const res = await post(twoFiles);
    expect(res.status).toBe(422);
    expect(((await res.json()) as ProblemDetails).detail).toContain('tepat satu file');

    expect(uploadRepository.inserted).toHaveLength(0);
  });

  it('only allows POST', async () => {
    const { origin, adminToken } = await startUploadApp();
    const res = await fetch(url(origin), { headers: { Authorization: `Bearer ${adminToken}` } });
    expect(res.status).toBe(405);
  });

  it('is documented in OpenAPI', () => {
    const doc = generateOpenApiDocument();
    const operation = doc.paths?.['/api/v1/analytics/upload']?.post;
    expect(operation?.requestBody).toBeDefined();
    expect(operation?.responses?.['201']).toBeDefined();
    expect(operation?.responses?.['422']).toBeDefined();
    expect(doc.components?.schemas?.['AnalyticsUploadResultDto']).toBeDefined();
  });
});

describe('PrismaAnalyticsRepository upload methods', () => {
  it('inserts orders, items, invoices and payments in one transaction', async () => {
    const tx = {
      order: {
        createManyAndReturn: vi.fn().mockResolvedValue([
          { id: 'o1', orderNumber: 'HIST-001' },
          { id: 'o2', orderNumber: 'HIST-002' },
        ]),
      },
      orderItem: { createMany: vi.fn().mockResolvedValue({ count: 3 }) },
      invoice: {
        createManyAndReturn: vi.fn().mockResolvedValue([
          { id: 'i1', invoiceNumber: 'INV-HIST-001' },
          { id: 'i2', invoiceNumber: 'INV-HIST-002' },
        ]),
      },
      payment: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const mockDb = {
      $transaction: vi.fn(async (run: (client: typeof tx) => unknown, options: unknown) => {
        expect(options).toEqual({ timeout: 60_000 });
        return run(tx);
      }),
      menu: { findMany: vi.fn().mockResolvedValue(MENUS) },
      order: { findMany: vi.fn().mockResolvedValue([{ orderNumber: 'HIST-001' }]) },
      invoice: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const dbModule = await import('@smart-catering/db');
    vi.spyOn(dbModule, 'getDb').mockReturnValue(mockDb as never);
    const repo = new PrismaAnalyticsRepository();

    expect(await repo.findMenusForUpload()).toBe(MENUS);
    expect(await repo.findExistingDocumentNumbers(['hist-001'], ['INV-HIST-001'])).toEqual({
      orderNumbers: ['HIST-001'],
      invoiceNumbers: [],
    });
    expect(mockDb.order.findMany.mock.calls[0]?.[0]?.where).toEqual({
      orderNumber: { in: ['hist-001'], mode: 'insensitive' },
    });

    const result = plan(VALID_CSV);
    if (!result.ok) throw new Error('fixture must be valid');
    const orders: AnalyticsUploadOrderInput[] = result.orders.map((order) => ({
      ...order,
      minDpPercentage: 0.6,
      minDpAmount: 0,
    }));
    const counts = await repo.insertUploadedOrders(orders, true);

    expect(counts).toEqual({ orders: 2, orderItems: 3, invoices: 2, payments: 1 });
    const orderRows = tx.order.createManyAndReturn.mock.calls[0]?.[0]?.data;
    expect(orderRows).toHaveLength(2);
    expect(orderRows?.[0]).toMatchObject({ orderNumber: 'HIST-001', isSynthetic: true });
    const itemRows = tx.orderItem.createMany.mock.calls[0]?.[0]?.data;
    expect(itemRows?.map((row: { orderId: string }) => row.orderId)).toEqual(['o1', 'o1', 'o2']);
    const invoiceRows = tx.invoice.createManyAndReturn.mock.calls[0]?.[0]?.data;
    expect(invoiceRows?.[1]).toMatchObject({
      orderId: 'o2',
      invoiceNumber: 'INV-HIST-002',
      paidAmount: 1_000_000,
      paymentStatus: 'PARTIALLY_PAID',
      isSynthetic: true,
    });
    const paymentRows = tx.payment.createMany.mock.calls[0]?.[0]?.data;
    expect(paymentRows?.map((row: { invoiceId: string }) => row.invoiceId)).toEqual(['i1', 'i2']);
  });
});
