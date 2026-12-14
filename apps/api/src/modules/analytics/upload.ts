import type { OrderStatusValue, PaymentStatusValue, PaymentTypeValue } from './types.js';
import type { UploadTable } from './upload-file.js';

/**
 * "Rekap pesanan" upload template: one row per menu line of an order.
 * Order-level columns repeat on every row of the same `no_pesanan` and must match.
 */
export const UPLOAD_REQUIRED_COLUMNS = [
  'no_pesanan',
  'tanggal_acara',
  'nama_pelanggan',
  'nama_menu',
  'porsi',
  'status_pesanan',
] as const;

export const UPLOAD_OPTIONAL_COLUMNS = [
  'jam_acara',
  'alamat',
  'harga_satuan',
  'jumlah_dibayar',
  'tanggal_bayar',
  'metode_bayar',
] as const;

export type UploadColumn =
  (typeof UPLOAD_REQUIRED_COLUMNS)[number] | (typeof UPLOAD_OPTIONAL_COLUMNS)[number];

const ALL_COLUMNS: readonly UploadColumn[] = [
  ...UPLOAD_REQUIRED_COLUMNS,
  ...UPLOAD_OPTIONAL_COLUMNS,
];

/** Order-level columns that must be identical on every row of one order. */
const ORDER_LEVEL_COLUMNS = [
  'tanggal_acara',
  'jam_acara',
  'nama_pelanggan',
  'alamat',
  'status_pesanan',
  'jumlah_dibayar',
  'tanggal_bayar',
  'metode_bayar',
] as const satisfies readonly UploadColumn[];

export const MAX_UPLOAD_ROWS = 5000;
export const MAX_PORTION_PER_ROW = 100_000;
export const MAX_RUPIAH_VALUE = 1_000_000_000;
export const DEFAULT_EVENT_TIME = '12:00';
export const DEFAULT_DELIVERY_ADDRESS = '-';
export const DEFAULT_PAYMENT_METHOD = 'IMPOR_DATA';

const ORDER_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\-_/.]{0,39}$/;

const STATUS_ALIASES: Readonly<Record<string, OrderStatusValue>> = {
  DRAFT: 'DRAFT',
  CONFIRMED: 'CONFIRMED',
  DIKONFIRMASI: 'CONFIRMED',
  IN_PREPARATION: 'IN_PREPARATION',
  DIPROSES: 'IN_PREPARATION',
  DISIAPKAN: 'IN_PREPARATION',
  READY: 'READY',
  SIAP: 'READY',
  SIAP_ANTAR: 'READY',
  DELIVERED: 'DELIVERED',
  SELESAI: 'DELIVERED',
  TERKIRIM: 'DELIVERED',
  DIANTAR: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  CANCELED: 'CANCELLED',
  BATAL: 'CANCELLED',
  DIBATALKAN: 'CANCELLED',
};

export interface UploadMenuRecord {
  readonly id: string;
  readonly name: string;
  readonly price: number;
}

export interface UploadRowIssue {
  /** 1-based spreadsheet row, or null for file-level problems. */
  readonly line: number | null;
  readonly column: UploadColumn | null;
  readonly message: string;
}

export interface PlannedOrderItem {
  readonly line: number;
  readonly menuId: string;
  readonly menuName: string;
  readonly unitPrice: number;
  readonly portion: number;
  readonly subtotal: number;
}

export interface PlannedPayment {
  readonly paymentType: PaymentTypeValue;
  readonly amount: number;
  readonly method: string;
  readonly paidAt: Date;
}

export interface PlannedOrder {
  readonly firstLine: number;
  readonly orderNumber: string;
  readonly invoiceNumber: string;
  readonly customerName: string;
  readonly eventDate: Date;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly status: OrderStatusValue;
  readonly totalAmount: number;
  readonly paidAmount: number;
  readonly paymentStatus: PaymentStatusValue;
  readonly dpPaidAt: Date | null;
  readonly paidOffAt: Date | null;
  readonly items: readonly PlannedOrderItem[];
  readonly payment: PlannedPayment | null;
}

export type UploadPlanResult =
  | { readonly ok: true; readonly orders: readonly PlannedOrder[]; readonly rowCount: number }
  | { readonly ok: false; readonly issues: readonly UploadRowIssue[] };

export function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[\s\-.]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('id-ID');
}

export function invoiceNumberForOrder(orderNumber: string): string {
  return orderNumber.toUpperCase().startsWith('ORD-')
    ? `INV-${orderNumber.slice(4)}`
    : `INV-${orderNumber}`;
}

// ---------------------------------------------------------------------------
// Cell parsers: return the parsed value or an Indonesian error message.
// ---------------------------------------------------------------------------

type Parsed<T> = { readonly value: T } | { readonly error: string };

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

function utcDate(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    year < MIN_YEAR ||
    year > MAX_YEAR
  ) {
    return null;
  }
  return date;
}

/** Accepts YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or an Excel date serial. Stored as UTC midnight. */
export function parseUploadDate(raw: string): Parsed<Date> {
  const value = raw.trim();
  const invalid = {
    error: `tanggal "${value}" tidak valid. Gunakan format YYYY-MM-DD (contoh 2026-12-20) atau DD/MM/YYYY.`,
  };

  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]00:00(?::00(?:\.0+)?)?Z?)?$/.exec(value);
  if (match) {
    const date = utcDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return date ? { value: date } : invalid;
  }

  match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  if (match) {
    const date = utcDate(Number(match[3]), Number(match[2]), Number(match[1]));
    return date ? { value: date } : invalid;
  }

  if (/^\d{5}(\.\d+)?$/.test(value)) {
    const serialDays = Math.floor(Number(value));
    const date = new Date(EXCEL_EPOCH_MS + serialDays * 86_400_000);
    const checked = utcDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    return checked ? { value: checked } : invalid;
  }

  return invalid;
}

/** Accepts HH:MM, H.MM, HH:MM:SS, or an Excel time fraction (0 to <1). */
export function parseUploadTime(raw: string): Parsed<string> {
  const value = raw.trim();
  if (value.length === 0) return { value: DEFAULT_EVENT_TIME };

  const match = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(value);
  if (match) {
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours <= 23 && minutes <= 59) {
      return { value: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}` };
    }
  }

  if (/^0?\.\d+$/.test(value)) {
    const totalMinutes = Math.round(Number(value) * 24 * 60);
    if (totalMinutes < 24 * 60) {
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      return { value: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}` };
    }
  }

  return { error: `jam "${value}" tidak valid. Gunakan format JJ:MM (contoh 11:30).` };
}

/**
 * Accepts whole Rupiah: `10000`, `10.000`, `10,000`, `Rp 10.000`, `Rp10.000`.
 * Decimals are rejected so `10.5` is never silently read as 105.
 */
export function parseRupiah(raw: string, label: string): Parsed<number> {
  const value = raw.trim();
  const stripped = value.replace(/^rp\.?\s*/i, '');
  const isPlain = /^\d+$/.test(stripped);
  const isGrouped = /^\d{1,3}(\.\d{3})+$/.test(stripped) || /^\d{1,3}(,\d{3})+$/.test(stripped);
  if (!isPlain && !isGrouped) {
    return { error: `${label} "${value}" harus angka Rupiah bulat (contoh 10000 atau 10.000).` };
  }
  const amount = Number(stripped.replace(/[.,]/g, ''));
  if (!Number.isSafeInteger(amount) || amount > MAX_RUPIAH_VALUE) {
    return { error: `${label} "${value}" terlalu besar.` };
  }
  return { value: amount };
}

export function parsePortion(raw: string): Parsed<number> {
  const value = raw.trim();
  if (!/^\d+$/.test(value)) {
    return { error: `porsi "${value}" harus bilangan bulat lebih dari 0.` };
  }
  const portion = Number(value);
  if (portion < 1) return { error: 'porsi harus lebih dari 0.' };
  if (portion > MAX_PORTION_PER_ROW) {
    return { error: `porsi "${value}" melebihi batas ${MAX_PORTION_PER_ROW}.` };
  }
  return { value: portion };
}

export function parseOrderStatus(raw: string): Parsed<OrderStatusValue> {
  const key = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  const status = STATUS_ALIASES[key];
  return status
    ? { value: status }
    : {
        error: `status_pesanan "${raw.trim()}" tidak dikenal. Pilih salah satu: DRAFT, DIKONFIRMASI, DIPROSES, SIAP, SELESAI, BATAL.`,
      };
}

// ---------------------------------------------------------------------------
// Plan builder
// ---------------------------------------------------------------------------

interface OrderGroup {
  readonly firstLine: number;
  readonly orderNumber: string;
  readonly orderValues: Readonly<Record<(typeof ORDER_LEVEL_COLUMNS)[number], string>>;
  readonly items: PlannedOrderItem[];
  readonly menuIds: Set<string>;
}

function issue(line: number | null, column: UploadColumn | null, message: string): UploadRowIssue {
  return { line, column, message };
}

/** Header-level validation: missing required columns, unknown or duplicate columns. */
export function validateUploadHeaders(
  headers: readonly string[],
): { readonly columns: readonly (UploadColumn | null)[] } | { readonly issues: UploadRowIssue[] } {
  const issues: UploadRowIssue[] = [];
  const seen = new Set<string>();
  const columns: (UploadColumn | null)[] = [];

  headers.forEach((header) => {
    const normalized = normalizeHeader(header);
    if (normalized.length === 0) {
      issues.push(issue(1, null, 'Ada kolom tanpa judul di baris pertama.'));
      columns.push(null);
      return;
    }
    if (!(ALL_COLUMNS as readonly string[]).includes(normalized)) {
      issues.push(
        issue(
          1,
          null,
          `Kolom "${header}" tidak dikenal. Kolom yang diterima: ${ALL_COLUMNS.join(', ')}.`,
        ),
      );
      columns.push(null);
      return;
    }
    if (seen.has(normalized)) {
      issues.push(
        issue(1, normalized as UploadColumn, `Kolom "${header}" muncul lebih dari sekali.`),
      );
    }
    seen.add(normalized);
    columns.push(normalized as UploadColumn);
  });

  const missing = UPLOAD_REQUIRED_COLUMNS.filter((column) => !seen.has(column));
  if (missing.length > 0) {
    issues.push(issue(1, null, `Kolom wajib belum ada: ${missing.join(', ')}.`));
  }

  return issues.length > 0 ? { issues } : { columns };
}

/** Format checks on the order-level cells of one row, used when the row is rejected early. */
function checkOrderLevelCells(
  record: Record<UploadColumn, string>,
  line: number,
): UploadRowIssue[] {
  const found: UploadRowIssue[] = [];
  const eventDate = parseUploadDate(record.tanggal_acara);
  if ('error' in eventDate)
    found.push(issue(line, 'tanggal_acara', `tanggal_acara: ${eventDate.error}`));
  const eventTime = parseUploadTime(record.jam_acara);
  if ('error' in eventTime) found.push(issue(line, 'jam_acara', eventTime.error));
  const status = parseOrderStatus(record.status_pesanan);
  if ('error' in status) found.push(issue(line, 'status_pesanan', status.error));
  return found;
}

export function buildUploadPlan(
  table: UploadTable,
  menus: readonly UploadMenuRecord[],
): UploadPlanResult {
  const header = validateUploadHeaders(table.headers);
  if ('issues' in header) return { ok: false, issues: header.issues };

  if (table.rows.length === 0) {
    return {
      ok: false,
      issues: [issue(null, null, 'File tidak berisi baris data di bawah judul kolom.')],
    };
  }
  if (table.rows.length > MAX_UPLOAD_ROWS) {
    return {
      ok: false,
      issues: [
        issue(
          null,
          null,
          `File berisi ${table.rows.length} baris. Batas maksimal ${MAX_UPLOAD_ROWS} baris per unggahan.`,
        ),
      ],
    };
  }

  const menusByName = new Map<string, UploadMenuRecord[]>();
  for (const menu of menus) {
    const key = normalizeName(menu.name);
    menusByName.set(key, [...(menusByName.get(key) ?? []), menu]);
  }

  const issues: UploadRowIssue[] = [];
  const groups = new Map<string, OrderGroup>();
  const groupOrder: OrderGroup[] = [];

  for (const row of table.rows) {
    const record = {} as Record<UploadColumn, string>;
    for (const column of ALL_COLUMNS) record[column] = '';
    header.columns.forEach((column, index) => {
      if (column) record[column] = row.cells[index] ?? '';
    });
    const line = row.line;
    const rowIssues: UploadRowIssue[] = [];

    for (const column of UPLOAD_REQUIRED_COLUMNS) {
      if (record[column].length === 0)
        rowIssues.push(issue(line, column, `kolom ${column} wajib diisi.`));
    }
    if (rowIssues.length > 0) {
      issues.push(...rowIssues);
      continue;
    }

    const orderNumber = record.no_pesanan;
    if (!ORDER_NUMBER_PATTERN.test(orderNumber)) {
      rowIssues.push(
        issue(
          line,
          'no_pesanan',
          `no_pesanan "${orderNumber}" hanya boleh huruf, angka, dan tanda - _ / . (maksimal 40 karakter).`,
        ),
      );
    }

    const menuMatches = menusByName.get(normalizeName(record.nama_menu)) ?? [];
    if (menuMatches.length === 0) {
      rowIssues.push(
        issue(
          line,
          'nama_menu',
          `menu "${record.nama_menu}" tidak ditemukan. Tulis nama persis seperti di halaman Menu.`,
        ),
      );
    } else if (menuMatches.length > 1) {
      rowIssues.push(
        issue(
          line,
          'nama_menu',
          `nama menu "${record.nama_menu}" dipakai oleh lebih dari satu menu.`,
        ),
      );
    }

    const portion = parsePortion(record.porsi);
    if ('error' in portion) rowIssues.push(issue(line, 'porsi', portion.error));

    const menu = menuMatches.length === 1 ? menuMatches[0] : undefined;
    let unitPrice: number | undefined = menu?.price;
    if (record.harga_satuan.length > 0) {
      const parsed = parseRupiah(record.harga_satuan, 'harga_satuan');
      if ('error' in parsed) rowIssues.push(issue(line, 'harga_satuan', parsed.error));
      else unitPrice = parsed.value;
    }

    const existing = groups.get(orderNumber);
    if (existing) {
      for (const column of ORDER_LEVEL_COLUMNS) {
        if (existing.orderValues[column] !== record[column]) {
          rowIssues.push(
            issue(
              line,
              column,
              `kolom ${column} berbeda dengan baris ${existing.firstLine} untuk pesanan ${orderNumber}. Isi yang sama di setiap baris pesanan.`,
            ),
          );
        }
      }
      if (menu && existing.menuIds.has(menu.id)) {
        rowIssues.push(
          issue(
            line,
            'nama_menu',
            `menu "${menu.name}" muncul dua kali di pesanan ${orderNumber}. Gabungkan porsinya dalam satu baris.`,
          ),
        );
      }
    }

    if (rowIssues.length > 0) {
      // This row never reaches the order pass, so check its order-level cells
      // here to report every problem in one go.
      if (!existing) rowIssues.push(...checkOrderLevelCells(record, line));
      issues.push(...rowIssues);
      continue;
    }

    const group =
      existing ??
      (() => {
        const created: OrderGroup = {
          firstLine: line,
          orderNumber,
          orderValues: Object.fromEntries(
            ORDER_LEVEL_COLUMNS.map((column) => [column, record[column]]),
          ) as OrderGroup['orderValues'],
          items: [],
          menuIds: new Set(),
        };
        groups.set(orderNumber, created);
        groupOrder.push(created);
        return created;
      })();

    if (menu && 'value' in portion && unitPrice !== undefined) {
      group.menuIds.add(menu.id);
      group.items.push({
        line,
        menuId: menu.id,
        menuName: menu.name,
        unitPrice,
        portion: portion.value,
        subtotal: unitPrice * portion.value,
      });
    }
  }

  const orderNumbersLower = new Map<string, string>();
  const orders: PlannedOrder[] = [];

  for (const group of groupOrder) {
    const values = group.orderValues;
    const line = group.firstLine;
    const groupIssues: UploadRowIssue[] = [];

    const lowered = group.orderNumber.toLowerCase();
    const clash = orderNumbersLower.get(lowered);
    if (clash) {
      groupIssues.push(
        issue(
          line,
          'no_pesanan',
          `no_pesanan "${group.orderNumber}" sama dengan "${clash}" (beda huruf besar/kecil saja).`,
        ),
      );
    }
    orderNumbersLower.set(lowered, group.orderNumber);

    const eventDate = parseUploadDate(values.tanggal_acara);
    if ('error' in eventDate)
      groupIssues.push(issue(line, 'tanggal_acara', `tanggal_acara: ${eventDate.error}`));

    const eventTime = parseUploadTime(values.jam_acara);
    if ('error' in eventTime) groupIssues.push(issue(line, 'jam_acara', eventTime.error));

    const status = parseOrderStatus(values.status_pesanan);
    if ('error' in status) groupIssues.push(issue(line, 'status_pesanan', status.error));

    const totalAmount = group.items.reduce((sum, item) => sum + item.subtotal, 0);
    if (totalAmount > MAX_RUPIAH_VALUE) {
      groupIssues.push(issue(line, null, `total pesanan ${group.orderNumber} terlalu besar.`));
    }

    let paidAmount = 0;
    if (values.jumlah_dibayar.length > 0) {
      const parsed = parseRupiah(values.jumlah_dibayar, 'jumlah_dibayar');
      if ('error' in parsed) groupIssues.push(issue(line, 'jumlah_dibayar', parsed.error));
      else paidAmount = parsed.value;
    }
    if (paidAmount > totalAmount) {
      groupIssues.push(
        issue(
          line,
          'jumlah_dibayar',
          `jumlah_dibayar (${paidAmount}) lebih besar dari total pesanan ${group.orderNumber} (${totalAmount}).`,
        ),
      );
    }
    if (paidAmount > 0 && 'value' in status && status.value === 'DRAFT') {
      groupIssues.push(
        issue(line, 'jumlah_dibayar', 'pesanan berstatus DRAFT belum boleh memiliki pembayaran.'),
      );
    }

    let paidAt: Date | null = null;
    if (values.tanggal_bayar.length > 0) {
      if (paidAmount === 0) {
        groupIssues.push(
          issue(line, 'tanggal_bayar', 'tanggal_bayar diisi tetapi jumlah_dibayar kosong atau 0.'),
        );
      } else {
        const parsed = parseUploadDate(values.tanggal_bayar);
        if ('error' in parsed)
          groupIssues.push(issue(line, 'tanggal_bayar', `tanggal_bayar: ${parsed.error}`));
        else paidAt = parsed.value;
      }
    }

    if (
      groupIssues.length > 0 ||
      'error' in eventDate ||
      'error' in eventTime ||
      'error' in status
    ) {
      issues.push(...groupIssues);
      continue;
    }

    let payment: PlannedPayment | null = null;
    let paymentStatus: PaymentStatusValue = 'UNPAID';
    let dpPaidAt: Date | null = null;
    let paidOffAt: Date | null = null;
    if (paidAmount > 0) {
      const effectivePaidAt = paidAt ?? eventDate.value;
      const isPaidOff = paidAmount === totalAmount;
      paymentStatus = isPaidOff ? 'PAID' : 'PARTIALLY_PAID';
      dpPaidAt = effectivePaidAt;
      paidOffAt = isPaidOff ? effectivePaidAt : null;
      payment = {
        paymentType: isPaidOff ? 'FINAL_PAYMENT' : 'DOWN_PAYMENT',
        amount: paidAmount,
        method:
          values.metode_bayar.length > 0
            ? values.metode_bayar.slice(0, 40)
            : DEFAULT_PAYMENT_METHOD,
        paidAt: effectivePaidAt,
      };
    }

    orders.push({
      firstLine: line,
      orderNumber: group.orderNumber,
      invoiceNumber: invoiceNumberForOrder(group.orderNumber),
      customerName: values.nama_pelanggan.slice(0, 120),
      eventDate: eventDate.value,
      eventTime: eventTime.value,
      deliveryAddress:
        values.alamat.length > 0 ? values.alamat.slice(0, 300) : DEFAULT_DELIVERY_ADDRESS,
      status: status.value,
      totalAmount,
      paidAmount,
      paymentStatus,
      dpPaidAt,
      paidOffAt,
      items: group.items,
      payment,
    });
  }

  if (issues.length > 0) {
    issues.sort((left, right) => (left.line ?? 0) - (right.line ?? 0));
    return { ok: false, issues };
  }
  return { ok: true, orders, rowCount: table.rows.length };
}

/** Builds the RFC 9457 `detail` text: first few issues, then a count of the rest. */
export function describeUploadIssues(issues: readonly UploadRowIssue[], limit = 8): string {
  const shown = issues
    .slice(0, limit)
    .map((item) => (item.line === null ? item.message : `Baris ${item.line}: ${item.message}`));
  const rest = issues.length - shown.length;
  const suffix = rest > 0 ? ` (dan ${rest} masalah lain)` : '';
  return `File tidak diimpor, tidak ada data yang berubah. ${shown.join(' ')}${suffix}`;
}
