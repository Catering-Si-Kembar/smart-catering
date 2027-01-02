import type { Server } from 'node:http';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@smart-catering/db';
import type { ApiSuccess, ProblemDetails } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import {
  FinanceService,
  PrismaFinanceRepository,
  calculateMinDpAmount,
  formatPaymentMethodLabel,
  formatRupiah,
  renderInvoicePdfBuffer,
  resolveFinanceConfig,
  sanitizeInvoiceFilename,
  type CreateInvoiceRecordInput,
  type FinanceConfig,
  type FinanceRepository,
  type InvoiceDetailDto,
  type InvoiceOrderRecord,
  type InvoiceRecord,
  type InvoiceSummaryDto,
  type ListInvoicesRepoQuery,
  type OrderStatus,
  type PaymentRecord,
  type RecordPaymentResultDto,
  type RecordPaymentTransactionInput,
  type RecordPaymentTransactionOutput,
} from './index.js';

const mockPrismaInvoice = {
  findMany: vi.fn(),
  count: vi.fn(),
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
};
const mockPrismaOrder = {
  findUnique: vi.fn(),
  update: vi.fn(),
};
const mockPrismaPayment = {
  create: vi.fn(),
};
const mockPrismaTransaction = vi.fn();

vi.mock('@smart-catering/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@smart-catering/db')>();
  return {
    ...actual,
    getDb: () => ({
      invoice: mockPrismaInvoice,
      order: mockPrismaOrder,
      payment: mockPrismaPayment,
      $transaction: mockPrismaTransaction,
    }),
  };
});

class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();

  public constructor(initialUsers: readonly UserRecord[] = []) {
    for (const user of initialUsers) {
      this.users.set(user.id, user);
    }
  }

  public async findByUsername(username: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.username === username) {
        return user;
      }
    }
    return null;
  }

  public async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async createUser(): Promise<UserRecord> {
    throw new Error('Not used in finance tests');
  }

  public async listUsers(): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>> {
    return { items: Array.from(this.users.values()), total: this.users.size };
  }
}

class InMemoryFinanceRepository implements FinanceRepository {
  private readonly orders = new Map<string, InvoiceOrderRecord>();
  private readonly invoices = new Map<string, InvoiceRecord>();
  private invoiceSeq = 0;
  private paymentSeq = 0;

  public constructor(
    initialOrders: readonly InvoiceOrderRecord[] = [],
    initialInvoices: readonly InvoiceRecord[] = [],
  ) {
    for (const order of initialOrders) {
      this.orders.set(order.id, order);
    }
    for (const invoice of initialInvoices) {
      this.invoices.set(invoice.id, invoice);
      if (!this.orders.has(invoice.orderId)) {
        this.orders.set(invoice.orderId, invoice.order);
      }
    }
  }

  public async listInvoices(
    query: ListInvoicesRepoQuery,
  ): Promise<Readonly<{ items: readonly InvoiceRecord[]; total: number }>> {
    let items = Array.from(this.invoices.values());
    if (query.paymentStatus !== undefined) {
      items = items.filter((inv) => inv.paymentStatus === query.paymentStatus);
    }
    if (query.dateFrom !== undefined) {
      items = items.filter((inv) => inv.issuedAt.getTime() >= query.dateFrom!.getTime());
    }
    if (query.dateTo !== undefined) {
      items = items.filter((inv) => inv.issuedAt.getTime() <= query.dateTo!.getTime());
    }
    items.sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime());
    return Object.freeze({
      items: items.slice(query.offset, query.offset + query.limit),
      total: items.length,
    });
  }

  public async findInvoiceById(id: string): Promise<InvoiceRecord | null> {
    return this.invoices.get(id) ?? null;
  }

  public async findInvoiceByOrderId(orderId: string): Promise<InvoiceRecord | null> {
    for (const invoice of this.invoices.values()) {
      if (invoice.orderId === orderId) {
        return invoice;
      }
    }
    return null;
  }

  public async findOrderById(orderId: string): Promise<InvoiceOrderRecord | null> {
    return this.orders.get(orderId) ?? null;
  }

  public async createInvoiceForOrder(
    input: CreateInvoiceRecordInput,
  ): Promise<Readonly<{ invoice: InvoiceRecord; created: boolean }>> {
    const existing = await this.findInvoiceByOrderId(input.orderId);
    if (existing) {
      return Object.freeze({ invoice: existing, created: false });
    }
    const order = this.orders.get(input.orderId);
    if (!order) {
      throw new Error('Order missing in test repo');
    }
    this.invoiceSeq += 1;
    const now = new Date('2026-12-03T10:00:00.000Z');
    const invoice: InvoiceRecord = Object.freeze({
      id: `inv_test_${this.invoiceSeq}`,
      invoiceNumber: input.invoiceNumber,
      orderId: input.orderId,
      totalAmount: input.totalAmount,
      minDpPercentage: input.minDpPercentage,
      minDpAmount: input.minDpAmount,
      paidAmount: 0,
      paymentStatus: 'UNPAID',
      issuedAt: now,
      dueDate: input.dueDate,
      dpPaidAt: null,
      paidOffAt: null,
      createdAt: now,
      updatedAt: now,
      order,
      payments: Object.freeze([]),
    });
    this.invoices.set(invoice.id, invoice);
    return Object.freeze({ invoice, created: true });
  }

  public async recordPaymentTransaction(
    input: RecordPaymentTransactionInput,
  ): Promise<RecordPaymentTransactionOutput> {
    const current = this.invoices.get(input.invoiceId);
    if (!current) {
      throw new Error('Invoice missing in test repo');
    }
    this.paymentSeq += 1;
    const now = new Date('2026-12-03T11:00:00.000Z');
    const payment: PaymentRecord = Object.freeze({
      id: `pay_test_${this.paymentSeq}`,
      invoiceId: input.invoiceId,
      paymentType: input.paymentType,
      amount: input.amount,
      method: input.method,
      paidAt: input.paidAt,
      notes: input.notes,
      receiptUrl: input.receiptUrl,
      createdAt: now,
      updatedAt: now,
    });

    const nextOrderStatus: OrderStatus =
      input.shouldConfirmOrder && current.order.status === 'DRAFT'
        ? 'CONFIRMED'
        : current.order.status;

    const updatedOrder: InvoiceOrderRecord = Object.freeze({
      ...current.order,
      status: nextOrderStatus,
    });
    this.orders.set(updatedOrder.id, updatedOrder);

    const updatedInvoice: InvoiceRecord = Object.freeze({
      ...current,
      paidAmount: input.nextPaidAmount,
      paymentStatus: input.nextPaymentStatus,
      dpPaidAt: current.dpPaidAt ?? input.nextDpPaidAt,
      paidOffAt: current.paidOffAt ?? input.nextPaidOffAt,
      updatedAt: now,
      order: updatedOrder,
      payments: Object.freeze([...current.payments, payment]),
    });
    this.invoices.set(updatedInvoice.id, updatedInvoice);

    return Object.freeze({
      payment,
      invoice: updatedInvoice,
      orderStatus: nextOrderStatus,
    });
  }
}

/** Decodes the text drawn by PDFKit standard fonts (deflated streams, hex strings in TJ arrays). */
function extractPdfText(pdf: Buffer): string {
  const lines: string[] = [];
  let cursor = 0;
  while ((cursor = pdf.indexOf('stream\n', cursor)) !== -1) {
    const start = cursor + 'stream\n'.length;
    const end = pdf.indexOf('endstream', start);
    if (end === -1) break;
    cursor = end + 'endstream'.length;
    let content: string;
    try {
      content = inflateSync(pdf.subarray(start, end)).toString('latin1');
    } catch {
      continue;
    }
    for (const [, array] of content.matchAll(/\[([^\]]*)\] TJ/g)) {
      const hex = Array.from(array!.matchAll(/<([0-9a-f]*)>/gi), (match) => match[1]).join('');
      lines.push(Buffer.from(hex, 'hex').toString('latin1'));
    }
  }
  return lines.join('\n');
}

function makeOrder(overrides: Partial<InvoiceOrderRecord> = {}): InvoiceOrderRecord {
  return Object.freeze({
    id: 'ord_01',
    orderNumber: 'ORD-202612-0001',
    customerId: 'cust_01',
    customerName: 'Ibu Sari Yogyakarta',
    customerPhone: '+6281234567890',
    eventDate: new Date('2026-12-15T00:00:00.000Z'),
    eventTime: '11:00 WIB',
    deliveryAddress: 'Jl. Kaliurang KM 6, Sleman, Yogyakarta',
    notes: 'Mohon tiba 30 menit sebelum acara.',
    status: 'DRAFT',
    totalAmount: 2_500_000,
    items: Object.freeze([
      Object.freeze({
        id: 'item_01',
        menuId: 'menu_01',
        menuName: 'Nasi Box Ayam Bakar Komplit',
        unitPrice: 25_000,
        portion: 100,
        subtotal: 2_500_000,
        notes: 'Sambal dipisah',
      }),
    ]),
    ...overrides,
  });
}

function makeInvoice(overrides: Partial<InvoiceRecord> = {}): InvoiceRecord {
  const order = overrides.order ?? makeOrder();
  const issuedAt = new Date('2026-12-01T08:00:00.000Z');
  return Object.freeze({
    id: 'inv_01',
    invoiceNumber: 'INV-202612-0001',
    orderId: order.id,
    totalAmount: order.totalAmount,
    minDpPercentage: 0.6,
    minDpAmount: calculateMinDpAmount(order.totalAmount, 0.6),
    paidAmount: 0,
    paymentStatus: 'UNPAID',
    issuedAt,
    dueDate: new Date('2026-12-10T00:00:00.000Z'),
    dpPaidAt: null,
    paidOffAt: null,
    createdAt: issuedAt,
    updatedAt: issuedAt,
    order,
    payments: Object.freeze([]),
    ...overrides,
  });
}

let activeServer: Server | undefined;

afterEach(async () => {
  vi.clearAllMocks();
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
});

async function startFinanceTestApp(options: {
  orders?: readonly InvoiceOrderRecord[];
  invoices?: readonly InvoiceRecord[];
  financeConfig?: Partial<FinanceConfig>;
}) {
  const adminUser: UserRecord = Object.freeze({
    id: 'usr_admin',
    username: 'admin',
    passwordHash: hashPassword('AdminPass123!'),
    name: 'Admin Catering',
    role: 'ADMIN',
    whatsappNumber: '+6281111111111',
    isActive: true,
    createdAt: new Date('2026-11-01T00:00:00.000Z'),
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
  });
  const staffUser: UserRecord = Object.freeze({
    id: 'usr_staff',
    username: 'staff',
    passwordHash: hashPassword('StaffPass123!'),
    name: 'Staf Dapur',
    role: 'STAFF',
    whatsappNumber: '+6282222222222',
    isActive: true,
    createdAt: new Date('2026-11-01T00:00:00.000Z'),
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
  });

  const envOverride = {
    NODE_ENV: 'test',
    DOCS_ENABLED: 'true',
    AUTH_TOKEN_SECRET: 'test-finance-token-secret-at-least-32-chars!!',
  };

  const authRepo = new InMemoryAuthRepository([adminUser, staffUser]);
  const tokenManager = new AuthTokenManager({ envOverride });
  const authService = new AuthService({ repository: authRepo, tokenManager });
  const financeRepo = new InMemoryFinanceRepository(options.orders ?? [], options.invoices ?? []);
  const financeService = new FinanceService({
    repository: financeRepo,
    envOverride,
    config: options.financeConfig,
    now: () => new Date('2026-12-03T10:00:00.000Z'),
  });

  const app = createApiApp(envOverride, { authService, financeService });

  const origin = await new Promise<string>((resolveListening) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const address = activeServer!.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolveListening(`http://127.0.0.1:${port}`);
    });
  });

  const adminToken = tokenManager.sign({
    sub: adminUser.id,
    username: adminUser.username,
    role: 'ADMIN',
  }).token;
  const staffToken = tokenManager.sign({
    sub: staffUser.id,
    username: staffUser.username,
    role: 'STAFF',
  }).token;

  return { origin, adminToken, staffToken, financeRepo, financeService };
}

describe('finance config & helpers', () => {
  it('resolves defaults and env overrides safely', () => {
    const defaults = resolveFinanceConfig({});
    expect(defaults.defaultMinDpPercentage).toBe(0.6);
    expect(defaults.paymentTerms).not.toContain('minimum');
    expect(defaults.businessName).toBe('Catering Si Kembar');

    const custom = resolveFinanceConfig({
      FINANCE_MIN_DP_PERCENTAGE: '0.5',
      FINANCE_BUSINESS_NAME: 'Catering Si Kembar Jogja',
    });
    expect(custom.defaultMinDpPercentage).toBe(0.5);
    expect(custom.businessName).toBe('Catering Si Kembar Jogja');

    const invalid = resolveFinanceConfig({
      FINANCE_MIN_DP_PERCENTAGE: '1.5',
    });
    expect(invalid.defaultMinDpPercentage).toBe(0.6);
  });

  it('computes exact integer minDpAmount without floating-point drift', () => {
    expect(calculateMinDpAmount(2_500_000, 0.6)).toBe(1_500_000);
    expect(calculateMinDpAmount(333_333, 0.6)).toBe(200_000);
    expect(calculateMinDpAmount(100_000, 0.6)).toBe(60_000);
  });

  it('formats Rupiah, payment method labels, and sanitizes PDF filenames', () => {
    expect(formatRupiah(1_500_000)).toBe('Rp 1.500.000');
    expect(formatRupiah(0)).toBe('Rp 0');
    expect(formatRupiah(-50_000)).toBe('-Rp 50.000');
    expect(sanitizeInvoiceFilename('INV-202612-0001')).toBe('invoice-INV-202612-0001.pdf');
    expect(sanitizeInvoiceFilename('INV/2026 12#01')).toBe('invoice-INV-2026-12-01.pdf');

    expect(formatPaymentMethodLabel('CASH')).toBe('Tunai (Cash)');
    expect(formatPaymentMethodLabel('tunai')).toBe('Tunai (Cash)');
    expect(formatPaymentMethodLabel('TRANSFER_BCA')).toBe('Transfer Bank BCA');
    expect(formatPaymentMethodLabel('TRANSFER_MANDIRI')).toBe('Transfer Bank Mandiri');
    expect(formatPaymentMethodLabel('TRANSFER_BRI')).toBe('Transfer Bank BRI');
    expect(formatPaymentMethodLabel('TRANSFER_BANK')).toBe('Transfer Bank');
    expect(formatPaymentMethodLabel('qris')).toBe('QRIS');
    expect(formatPaymentMethodLabel(' ewallet ')).toBe('E-Wallet');
    expect(formatPaymentMethodLabel('CUSTOM_METHOD')).toBe('CUSTOM_METHOD');
  });

  it('renders invoice PDF buffer with business logo and readable payment method labels (FS-16)', async () => {
    const config = resolveFinanceConfig({});
    const detail: InvoiceDetailDto = {
      id: 'inv_pdf_logo',
      invoiceNumber: 'INV-202612-0099',
      orderId: 'ord_pdf_logo',
      orderNumber: 'ORD-202612-0099',
      customerName: 'PT Maju Bersama',
      customerPhone: '6281234567890',
      eventDate: '2026-12-20T09:00:00.000Z',
      eventTime: '09:00',
      eventAddress: 'Jl. Kaliurang Km 7, Yogyakarta',
      orderStatus: 'CONFIRMED',
      paymentStatus: 'PAID',
      totalAmount: 2_500_000,
      minDpAmount: 1_500_000,
      paidAmount: 2_500_000,
      remainingAmount: 0,
      issuedAt: '2026-12-10T08:00:00.000Z',
      dueDate: '2026-12-19T17:00:00.000Z',
      dpPaidAt: '2026-12-11T08:00:00.000Z',
      paidOffAt: '2026-12-15T08:00:00.000Z',
      notes: 'Antar tepat waktu',
      items: [
        {
          id: 'item_1',
          menuId: 'menu_1',
          menuName: 'Nasi Box Ayam Lengkuas',
          portion: 80,
          unitPrice: 25_000,
          subtotal: 2_000_000,
          notes: null,
        },
        {
          id: 'item_manual_1',
          menuId: null,
          menuName: 'Gubukan Sambal & Kerupuk',
          portion: 10,
          unitPrice: 50_000,
          subtotal: 500_000,
          notes: 'Menu manual',
        },
      ],
      payments: [
        {
          id: 'pay_1',
          paymentType: 'DOWN_PAYMENT',
          amount: 1_500_000,
          method: 'TRANSFER_BCA',
          paidAt: '2026-12-11T08:00:00.000Z',
          notes: 'DP 60%',
          receiptUrl: null,
        },
        {
          id: 'pay_2',
          paymentType: 'FINAL_PAYMENT',
          amount: 1_000_000,
          method: 'QRIS',
          paidAt: '2026-12-15T08:00:00.000Z',
          notes: null,
          receiptUrl: null,
        },
      ],
    };

    const pdfBuffer = await renderInvoicePdfBuffer(detail, config);
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuffer.length).toBeGreaterThan(20_000);

    const pdfText = extractPdfText(pdfBuffer);
    expect(pdfText).toContain('Total Tagihan');
    expect(pdfText).toContain('Total Terbayar');
    expect(pdfText).toContain('SISA TAGIHAN');
    expect(pdfText).not.toContain('Minimum DP');
    expect(pdfText).not.toContain('ketentuan minimum');

    // Also verify PAID (lunas) and UNPAID (no payment history) variants render cleanly
    const paidPdf = await renderInvoicePdfBuffer(
      { ...detail, paidAmount: detail.totalAmount, remainingBalance: 0, paymentStatus: 'PAID' },
      config,
    );
    expect(paidPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const unpaidPdf = await renderInvoicePdfBuffer(
      {
        ...detail,
        paidAmount: 0,
        totalDpPaid: 0,
        remainingBalance: detail.totalAmount,
        paymentStatus: 'UNPAID',
        payments: [],
      },
      config,
    );
    expect(unpaidPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});

describe('Finance RBAC & HTTP methods', () => {
  it('rejects unauthenticated requests with 401 and STAFF requests with 403 RFC 9457', async () => {
    const invoice = makeInvoice();
    const { origin, staffToken } = await startFinanceTestApp({ invoices: [invoice] });

    const endpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/v1/finance/invoices' },
      { method: 'POST', path: '/api/v1/finance/invoices', body: { orderId: 'ord_01' } },
      { method: 'GET', path: `/api/v1/finance/invoices/${invoice.id}` },
      { method: 'GET', path: `/api/v1/finance/invoices/${invoice.id}/pdf` },
      {
        method: 'POST',
        path: '/api/v1/finance/payments',
        body: {
          invoiceId: invoice.id,
          paymentType: 'DOWN_PAYMENT',
          amount: 1_500_000,
          method: 'TRANSFER_BCA',
        },
      },
    ];

    for (const ep of endpoints) {
      const noAuthRes = await fetch(`${origin}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      expect(noAuthRes.status).toBe(401);
      expect(noAuthRes.headers.get('content-type')).toContain('application/problem+json');

      const staffRes = await fetch(`${origin}${ep.path}`, {
        method: ep.method,
        headers: {
          Authorization: `Bearer ${staffToken}`,
          ...(ep.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      expect(staffRes.status).toBe(403);
      expect(staffRes.headers.get('content-type')).toContain('application/problem+json');
      const problem = (await staffRes.json()) as ProblemDetails;
      expect(problem.status).toBe(403);
      expect(problem.title).toBe('Forbidden');
    }
  });

  it('returns 405 Method Not Allowed on unsupported HTTP methods', async () => {
    const { origin } = await startFinanceTestApp({});
    const delInvoices = await fetch(`${origin}/api/v1/finance/invoices`, { method: 'DELETE' });
    expect(delInvoices.status).toBe(405);
    expect(delInvoices.headers.get('allow')).toBe('GET, HEAD, POST');

    const postDetail = await fetch(`${origin}/api/v1/finance/invoices/inv_01`, { method: 'POST' });
    expect(postDetail.status).toBe(405);
    expect(postDetail.headers.get('allow')).toBe('GET, HEAD');

    const postPdf = await fetch(`${origin}/api/v1/finance/invoices/inv_01/pdf`, { method: 'POST' });
    expect(postPdf.status).toBe(405);
    expect(postPdf.headers.get('allow')).toBe('GET, HEAD');

    const getPayments = await fetch(`${origin}/api/v1/finance/payments`, { method: 'GET' });
    expect(getPayments.status).toBe(405);
    expect(getPayments.headers.get('allow')).toBe('POST');
  });
});

describe('End-to-end Finance flow: Invoice -> DP 60% -> Pelunasan -> PDF', () => {
  it('completes DRAFT -> UNPAID -> DP 60% (PARTIALLY_PAID & CONFIRMED) -> Final Payment (PAID) -> PDF', async () => {
    const draftOrder = makeOrder();
    const { origin, adminToken } = await startFinanceTestApp({ orders: [draftOrder] });
    const authHeaders = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    // 1. Issue invoice (201 Created)
    const createRes = await fetch(`${origin}/api/v1/finance/invoices`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        orderId: draftOrder.id,
        dueDate: '2026-12-10T00:00:00.000Z',
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as ApiSuccess<InvoiceDetailDto>;
    expect(createRes.headers.get('location')).toBe(
      `/api/v1/finance/invoices/${createdBody.data.id}`,
    );
    expect(createdBody.data.paymentStatus).toBe('UNPAID');
    expect(createdBody.data.orderStatus).toBe('DRAFT');
    expect(createdBody.data.totalAmount).toBe(2_500_000);
    expect(createdBody.data.minDpAmount).toBe(1_500_000);
    expect(createdBody.data.remainingBalance).toBe(2_500_000);
    expect(createdBody.data.dpPaidAt).toBeNull();
    expect(createdBody.data.paidOffAt).toBeNull();

    // 2. Idempotent re-issue returns 200 OK with the same invoice
    const idempotentRes = await fetch(`${origin}/api/v1/finance/invoices`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ orderId: draftOrder.id }),
    });
    expect(idempotentRes.status).toBe(200);
    const idempotentBody = (await idempotentRes.json()) as ApiSuccess<InvoiceDetailDto>;
    expect(idempotentBody.data.id).toBe(createdBody.data.id);

    // 3. Record 60% DP (1,500,000) -> Invoice PARTIALLY_PAID & Order CONFIRMED
    const dpRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        invoiceId: createdBody.data.id,
        paymentType: 'DOWN_PAYMENT',
        amount: 1_500_000,
        method: 'TRANSFER_BCA',
        notes: 'Transfer DP 60% via m-BCA',
      }),
    });
    expect(dpRes.status).toBe(201);
    const dpBody = (await dpRes.json()) as ApiSuccess<RecordPaymentResultDto>;
    expect(dpBody.data).toMatchObject({
      invoiceId: createdBody.data.id,
      orderId: draftOrder.id,
      orderStatus: 'CONFIRMED',
      paymentType: 'DOWN_PAYMENT',
      amountPaid: 1_500_000,
      totalPaid: 1_500_000,
      remainingBalance: 1_000_000,
      invoiceStatus: 'PARTIALLY_PAID',
      dpPaidAt: '2026-12-03T10:00:00.000Z',
      paidOffAt: null,
    });

    // 4. Record final payment (1,000,000) -> Invoice PAID
    const finalPaidAt = '2026-12-14T08:30:00.000Z';
    const finalRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        invoiceId: createdBody.data.id,
        paymentType: 'FINAL_PAYMENT',
        amount: 1_000_000,
        method: 'CASH',
        paidAt: finalPaidAt,
        notes: 'Pelunasan saat pengantaran',
      }),
    });
    expect(finalRes.status).toBe(201);
    const finalBody = (await finalRes.json()) as ApiSuccess<RecordPaymentResultDto>;
    expect(finalBody.data).toMatchObject({
      invoiceId: createdBody.data.id,
      orderId: draftOrder.id,
      orderStatus: 'CONFIRMED',
      paymentType: 'FINAL_PAYMENT',
      amountPaid: 1_000_000,
      totalPaid: 2_500_000,
      remainingBalance: 0,
      invoiceStatus: 'PAID',
      dpPaidAt: '2026-12-03T10:00:00.000Z',
      paidOffAt: finalPaidAt,
    });

    // 5. Inspect invoice detail
    const detailRes = await fetch(`${origin}/api/v1/finance/invoices/${createdBody.data.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as ApiSuccess<InvoiceDetailDto>;
    expect(detailBody.data.paymentStatus).toBe('PAID');
    expect(detailBody.data.totalDpPaid).toBe(1_500_000);
    expect(detailBody.data.remainingBalance).toBe(0);
    expect(detailBody.data.dpPaidAt).toBe('2026-12-03T10:00:00.000Z');
    expect(detailBody.data.paidOffAt).toBe(finalPaidAt);
    expect(detailBody.data.payments).toHaveLength(2);
    expect(detailBody.data.items).toHaveLength(1);

    // 6. Download PDF Invoice
    const pdfRes = await fetch(`${origin}/api/v1/finance/invoices/${createdBody.data.id}/pdf`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    expect(pdfRes.headers.get('content-disposition')).toBe(
      `inline; filename="invoice-${createdBody.data.invoiceNumber}.pdf"`,
    );
    expect(pdfRes.headers.get('cache-control')).toBe('no-store');
    const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuffer.length).toBeGreaterThan(1000);

    // HEAD PDF returns 200 with empty body
    const headPdfRes = await fetch(`${origin}/api/v1/finance/invoices/${createdBody.data.id}/pdf`, {
      method: 'HEAD',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(headPdfRes.status).toBe(200);
    expect(headPdfRes.headers.get('content-type')).toBe('application/pdf');
    expect(await headPdfRes.text()).toBe('');
  });

  it('preserves the first DOWN_PAYMENT timestamp across subsequent DPs and sets paidOffAt on direct or 100% payments', async () => {
    const multiDpInvoice = makeInvoice({ id: 'inv_multi_dp', orderId: 'ord_multi_dp' });
    const directFullInvoice = makeInvoice({
      id: 'inv_direct_full',
      invoiceNumber: 'INV-202612-0009',
      orderId: 'ord_direct_full',
      order: makeOrder({ id: 'ord_direct_full', orderNumber: 'ORD-202612-0009' }),
    });
    const fullDpInvoice = makeInvoice({
      id: 'inv_full_dp',
      invoiceNumber: 'INV-202612-0010',
      orderId: 'ord_full_dp',
      order: makeOrder({ id: 'ord_full_dp', orderNumber: 'ORD-202612-0010' }),
    });

    const { origin, adminToken } = await startFinanceTestApp({
      invoices: [multiDpInvoice, directFullInvoice, fullDpInvoice],
    });
    const headers = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    // 1. Multiple DOWN_PAYMENTs: dpPaidAt captures FIRST DP and is not overwritten by second DP
    const firstDpAt = '2026-12-02T09:00:00.000Z';
    const secondDpAt = '2026-12-04T15:30:00.000Z';
    const dp1Res = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: multiDpInvoice.id,
        paymentType: 'DOWN_PAYMENT',
        amount: 1_000_000,
        method: 'TRANSFER_BCA',
        paidAt: firstDpAt,
      }),
    });
    expect(dp1Res.status).toBe(201);
    const dp1Body = (await dp1Res.json()) as ApiSuccess<RecordPaymentResultDto>;
    expect(dp1Body.data.dpPaidAt).toBe(firstDpAt);
    expect(dp1Body.data.paidOffAt).toBeNull();

    const dp2Res = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: multiDpInvoice.id,
        paymentType: 'DOWN_PAYMENT',
        amount: 500_000,
        method: 'TRANSFER_BCA',
        paidAt: secondDpAt,
      }),
    });
    expect(dp2Res.status).toBe(201);
    const dp2Body = (await dp2Res.json()) as ApiSuccess<RecordPaymentResultDto>;
    expect(dp2Body.data.invoiceStatus).toBe('PARTIALLY_PAID');
    expect(dp2Body.data.dpPaidAt).toBe(firstDpAt);
    expect(dp2Body.data.paidOffAt).toBeNull();

    // 2. Direct 100% FINAL_PAYMENT (no prior DP): dpPaidAt remains null, paidOffAt is populated
    const directPaidAt = '2026-12-05T12:00:00.000Z';
    const directRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: directFullInvoice.id,
        paymentType: 'FINAL_PAYMENT',
        amount: 2_500_000,
        method: 'TRANSFER_BRI',
        paidAt: directPaidAt,
      }),
    });
    expect(directRes.status).toBe(201);
    const directBody = (await directRes.json()) as ApiSuccess<RecordPaymentResultDto>;
    expect(directBody.data.invoiceStatus).toBe('PAID');
    expect(directBody.data.dpPaidAt).toBeNull();
    expect(directBody.data.paidOffAt).toBe(directPaidAt);

    // 3. Single 100% DOWN_PAYMENT: sets both dpPaidAt and paidOffAt to paidAt
    const fullDpAt = '2026-12-06T14:00:00.000Z';
    const fullDpRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: fullDpInvoice.id,
        paymentType: 'DOWN_PAYMENT',
        amount: 2_500_000,
        method: 'QRIS',
        paidAt: fullDpAt,
      }),
    });
    expect(fullDpRes.status).toBe(201);
    const fullDpBody = (await fullDpRes.json()) as ApiSuccess<RecordPaymentResultDto>;
    expect(fullDpBody.data.invoiceStatus).toBe('PAID');
    expect(fullDpBody.data.dpPaidAt).toBe(fullDpAt);
    expect(fullDpBody.data.paidOffAt).toBe(fullDpAt);
  });
});

describe('Finance validation & business rule edge cases', () => {
  it('rejects zero/negative amount, empty amount, overpayment (422), and double-pay on PAID (409)', async () => {
    const invoice = makeInvoice();
    const paidInvoice = makeInvoice({
      id: 'inv_paid',
      invoiceNumber: 'INV-202612-0002',
      orderId: 'ord_paid',
      paidAmount: 2_500_000,
      paymentStatus: 'PAID',
      order: makeOrder({ id: 'ord_paid', orderNumber: 'ORD-202612-0002', status: 'CONFIRMED' }),
    });
    const { origin, adminToken } = await startFinanceTestApp({
      invoices: [invoice, paidInvoice],
    });
    const headers = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    // Amount <= 0 -> 422
    const zeroRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: invoice.id,
        paymentType: 'DOWN_PAYMENT',
        amount: 0,
        method: 'CASH',
      }),
    });
    expect(zeroRes.status).toBe(422);

    // Negative amount -> 422
    const negRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: invoice.id,
        paymentType: 'DOWN_PAYMENT',
        amount: -500_000,
        method: 'CASH',
      }),
    });
    expect(negRes.status).toBe(422);

    // Missing amount -> 422
    const missingRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: invoice.id,
        paymentType: 'DOWN_PAYMENT',
        method: 'CASH',
      }),
    });
    expect(missingRes.status).toBe(422);

    // Overpayment (> remainingBalance) -> 422
    const overRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: invoice.id,
        paymentType: 'FINAL_PAYMENT',
        amount: 3_000_000,
        method: 'TRANSFER_BCA',
      }),
    });
    expect(overRes.status).toBe(422);
    const overProblem = (await overRes.json()) as ProblemDetails;
    expect(overProblem.detail).toContain('exceeds remaining balance');

    // Double-pay on PAID invoice -> 409 Conflict
    const doublePayRes = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        invoiceId: paidInvoice.id,
        paymentType: 'FINAL_PAYMENT',
        amount: 100_000,
        method: 'CASH',
      }),
    });
    expect(doublePayRes.status).toBe(409);
    const doublePayProblem = (await doublePayRes.json()) as ProblemDetails;
    expect(doublePayProblem.title).toBe('Conflict');
  });

  it.each([
    ['Rp200.000', 200_000, 'PARTIALLY_PAID'],
    ['20%', 500_000, 'PARTIALLY_PAID'],
    ['100%', 2_500_000, 'PAID'],
  ] as const)(
    'accepts a custom DP of %s and confirms the DRAFT order',
    async (_label, amount, invoiceStatus) => {
      const invoice = makeInvoice();
      const { origin, adminToken } = await startFinanceTestApp({ invoices: [invoice] });

      const res = await fetch(`${origin}/api/v1/finance/payments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: invoice.id,
          paymentType: 'DOWN_PAYMENT',
          amount,
          method: 'CASH',
        }),
      });

      expect(res.status).toBe(201);
      const body = (await res.json()) as ApiSuccess<RecordPaymentResultDto>;
      expect(body.data.invoiceStatus).toBe(invoiceStatus);
      expect(body.data.orderStatus).toBe('CONFIRMED');
      expect(body.data.remainingBalance).toBe(2_500_000 - amount);
    },
  );

  it('ignores the legacy DP override fields', async () => {
    const invoice = makeInvoice();
    const { origin, adminToken, financeRepo } = await startFinanceTestApp({ invoices: [invoice] });

    const res = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invoiceId: invoice.id,
        paymentType: 'DOWN_PAYMENT',
        amount: 200_000,
        method: 'CASH',
        notes: 'DP tunai',
        allowBelowMinDp: true,
      }),
    });

    expect(res.status).toBe(201);
    const stored = await financeRepo.findInvoiceById(invoice.id);
    expect(stored?.payments[0]?.notes).toBe('DP tunai');
  });

  it('rejects payments on a cancelled order with 409', async () => {
    const invoice = makeInvoice({ order: makeOrder({ status: 'CANCELLED' }) });
    const { origin, adminToken } = await startFinanceTestApp({ invoices: [invoice] });

    const res = await fetch(`${origin}/api/v1/finance/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invoiceId: invoice.id,
        paymentType: 'DOWN_PAYMENT',
        amount: 200_000,
        method: 'CASH',
      }),
    });

    expect(res.status).toBe(409);
  });

  it('filters invoices by paymentStatus and date range, and rejects reversed date ranges', async () => {
    const inv1 = makeInvoice({
      id: 'inv_1',
      invoiceNumber: 'INV-202612-0001',
      paymentStatus: 'UNPAID',
      issuedAt: new Date('2026-12-01T10:00:00.000Z'),
    });
    const inv2 = makeInvoice({
      id: 'inv_2',
      invoiceNumber: 'INV-202612-0002',
      orderId: 'ord_2',
      paymentStatus: 'PAID',
      paidAmount: 2_500_000,
      issuedAt: new Date('2026-12-05T10:00:00.000Z'),
      order: makeOrder({ id: 'ord_2', orderNumber: 'ORD-202612-0002', status: 'CONFIRMED' }),
      payments: [
        {
          id: 'pay_m1',
          invoiceId: 'inv_2',
          paymentType: 'DOWN_PAYMENT',
          amount: 1_500_000,
          method: 'TRANSFER_BCA',
          paidAt: new Date('2026-12-05T11:00:00.000Z'),
          notes: null,
          receiptUrl: null,
        },
        {
          id: 'pay_m2',
          invoiceId: 'inv_2',
          paymentType: 'FINAL_PAYMENT',
          amount: 1_000_000,
          method: 'QRIS',
          paidAt: new Date('2026-12-06T11:00:00.000Z'),
          notes: null,
          receiptUrl: null,
        },
      ],
    });

    const { origin, adminToken } = await startFinanceTestApp({ invoices: [inv1, inv2] });
    const headers = { Authorization: `Bearer ${adminToken}` };

    const filteredRes = await fetch(
      `${origin}/api/v1/finance/invoices?paymentStatus=PAID&dateFrom=2026-12-02&dateTo=2026-12-06&page=1&limit=10`,
      { headers },
    );
    expect(filteredRes.status).toBe(200);
    const filteredBody = (await filteredRes.json()) as ApiSuccess<InvoiceSummaryDto[]>;
    expect(filteredBody.data).toHaveLength(1);
    expect(filteredBody.data[0]?.id).toBe('inv_2');
    expect(filteredBody.data[0]?.paymentMethods).toEqual(['TRANSFER_BCA', 'QRIS']);
    expect(filteredBody.meta.pagination?.total).toBe(1);

    const reversedRes = await fetch(
      `${origin}/api/v1/finance/invoices?dateFrom=2026-12-10&dateTo=2026-12-01`,
      { headers },
    );
    expect(reversedRes.status).toBe(422);
  });

  it('handles 404 and 409 for missing orders, cancelled orders, and non-DRAFT orders', async () => {
    const cancelledOrder = makeOrder({ id: 'ord_cancel', status: 'CANCELLED' });
    const confirmedOrder = makeOrder({ id: 'ord_conf', status: 'CONFIRMED' });
    const zeroOrder = makeOrder({ id: 'ord_zero', totalAmount: 0 });
    const { origin, adminToken } = await startFinanceTestApp({
      orders: [cancelledOrder, confirmedOrder, zeroOrder],
    });
    const headers = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    const notFoundOrder = await fetch(`${origin}/api/v1/finance/invoices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ orderId: 'ord_missing' }),
    });
    expect(notFoundOrder.status).toBe(404);

    const cancelledRes = await fetch(`${origin}/api/v1/finance/invoices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ orderId: 'ord_cancel' }),
    });
    expect(cancelledRes.status).toBe(409);

    const confirmedRes = await fetch(`${origin}/api/v1/finance/invoices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ orderId: 'ord_conf' }),
    });
    expect(confirmedRes.status).toBe(409);

    const zeroRes = await fetch(`${origin}/api/v1/finance/invoices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ orderId: 'ord_zero' }),
    });
    expect(zeroRes.status).toBe(422);

    const missingInvoice = await fetch(`${origin}/api/v1/finance/invoices/inv_missing`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(missingInvoice.status).toBe(404);

    const missingPdf = await fetch(`${origin}/api/v1/finance/invoices/inv_missing/pdf`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(missingPdf.status).toBe(404);
  });

  it('exposes all 5 finance endpoints in OpenAPI 3.1.0 specification', async () => {
    const { origin } = await startFinanceTestApp({});
    const res = await fetch(`${origin}/api/openapi`);
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { paths: Record<string, unknown> };
    expect(spec.paths['/api/v1/finance/invoices']).toBeDefined();
    expect(spec.paths['/api/v1/finance/invoices/{id}']).toBeDefined();
    expect(spec.paths['/api/v1/finance/invoices/{id}/pdf']).toBeDefined();
    expect(spec.paths['/api/v1/finance/payments']).toBeDefined();
  });
});

describe('PrismaFinanceRepository', () => {
  it('delegates CRUD and transactions to Prisma client cleanly', async () => {
    const repo = new PrismaFinanceRepository();
    const order = makeOrder();
    const invoice = makeInvoice({ order });

    const prismaInvoiceRow = {
      ...invoice,
      minDpPercentage: { toString: () => '0.60', valueOf: () => 0.6 },
    };

    mockPrismaInvoice.findMany.mockResolvedValueOnce([prismaInvoiceRow]);
    mockPrismaInvoice.count.mockResolvedValueOnce(1);
    const listed = await repo.listInvoices({
      offset: 0,
      limit: 20,
      paymentStatus: 'UNPAID',
      dateFrom: new Date('2026-12-01T00:00:00.000Z'),
      dateTo: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(listed.total).toBe(1);
    expect(listed.items[0]?.invoiceNumber).toBe('INV-202612-0001');

    mockPrismaInvoice.findUnique.mockResolvedValueOnce(prismaInvoiceRow);
    const found = await repo.findInvoiceById('inv_01');
    expect(found?.id).toBe('inv_01');

    mockPrismaInvoice.findUnique.mockResolvedValueOnce(null);
    expect(await repo.findInvoiceByOrderId('ord_none')).toBeNull();

    mockPrismaOrder.findUnique.mockResolvedValueOnce(order);
    const foundOrder = await repo.findOrderById('ord_01');
    expect(foundOrder?.orderNumber).toBe('ORD-202612-0001');

    // Idempotent P2002 fallback on createInvoiceForOrder
    mockPrismaInvoice.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint'), { code: 'P2002' }),
    );
    mockPrismaInvoice.findUnique.mockResolvedValueOnce(prismaInvoiceRow);
    const idempotent = await repo.createInvoiceForOrder({
      orderId: 'ord_01',
      invoiceNumber: 'INV-202612-0001',
      totalAmount: 2_500_000,
      minDpPercentage: 0.6,
      minDpAmount: 1_500_000,
      dueDate: null,
    });
    expect(idempotent.created).toBe(false);
    expect(idempotent.invoice.id).toBe('inv_01');

    // recordPaymentTransaction: first DOWN_PAYMENT sets dpPaidAt and keeps paidOffAt null
    const dpTimestamp = new Date('2026-12-03T10:00:00.000Z');
    const txPayment = {
      id: 'pay_tx_1',
      invoiceId: 'inv_01',
      paymentType: 'DOWN_PAYMENT',
      amount: 1_500_000,
      method: 'TRANSFER_BCA',
      paidAt: dpTimestamp,
      notes: null,
      receiptUrl: null,
      createdAt: dpTimestamp,
      updatedAt: dpTimestamp,
    };
    const txClient = {
      invoice: {
        findUnique: vi.fn().mockResolvedValueOnce({ ...prismaInvoiceRow, order }),
        update: vi.fn().mockResolvedValueOnce({
          ...prismaInvoiceRow,
          paidAmount: 1_500_000,
          paymentStatus: 'PARTIALLY_PAID',
          dpPaidAt: dpTimestamp,
          paidOffAt: null,
          order: { ...order, status: 'CONFIRMED' },
          payments: [txPayment],
        }),
      },
      payment: {
        create: vi.fn().mockResolvedValueOnce(txPayment),
      },
      order: {
        update: vi.fn().mockResolvedValueOnce({ ...order, status: 'CONFIRMED' }),
      },
    };
    mockPrismaTransaction.mockImplementationOnce(
      async (callback: (tx: typeof txClient) => Promise<unknown>) => callback(txClient),
    );

    const txOut = await repo.recordPaymentTransaction({
      invoiceId: 'inv_01',
      paymentType: 'DOWN_PAYMENT',
      amount: 1_500_000,
      method: 'TRANSFER_BCA',
      paidAt: dpTimestamp,
      notes: null,
      receiptUrl: null,
      nextPaidAmount: 1_500_000,
      nextPaymentStatus: 'PARTIALLY_PAID',
      nextDpPaidAt: dpTimestamp,
      nextPaidOffAt: null,
      shouldConfirmOrder: true,
    });
    expect(txClient.invoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          paidAmount: 1_500_000,
          paymentStatus: 'PARTIALLY_PAID',
          dpPaidAt: dpTimestamp,
          paidOffAt: null,
        },
      }),
    );
    expect(txOut.orderStatus).toBe('CONFIRMED');
    expect(txOut.invoice.paymentStatus).toBe('PARTIALLY_PAID');
    expect(txOut.invoice.dpPaidAt).toEqual(dpTimestamp);
    expect(txOut.invoice.paidOffAt).toBeNull();
    expect(txOut.payment.id).toBe('pay_tx_1');

    // recordPaymentTransaction: FINAL_PAYMENT preserves existing dpPaidAt and sets paidOffAt
    const finalTimestamp = new Date('2026-12-10T12:00:00.000Z');
    const finalPayment = {
      ...txPayment,
      id: 'pay_tx_2',
      paymentType: 'FINAL_PAYMENT',
      amount: 1_000_000,
      paidAt: finalTimestamp,
    };
    const txFinalClient = {
      invoice: {
        findUnique: vi.fn().mockResolvedValueOnce({
          ...prismaInvoiceRow,
          paidAmount: 1_500_000,
          paymentStatus: 'PARTIALLY_PAID',
          dpPaidAt: dpTimestamp,
          paidOffAt: null,
          order: { ...order, status: 'CONFIRMED' },
        }),
        update: vi.fn().mockResolvedValueOnce({
          ...prismaInvoiceRow,
          paidAmount: 2_500_000,
          paymentStatus: 'PAID',
          dpPaidAt: dpTimestamp,
          paidOffAt: finalTimestamp,
          order: { ...order, status: 'CONFIRMED' },
          payments: [txPayment, finalPayment],
        }),
      },
      payment: {
        create: vi.fn().mockResolvedValueOnce(finalPayment),
      },
      order: {
        update: vi.fn(),
      },
    };
    mockPrismaTransaction.mockImplementationOnce(
      async (callback: (tx: typeof txFinalClient) => Promise<unknown>) => callback(txFinalClient),
    );

    const txFinalOut = await repo.recordPaymentTransaction({
      invoiceId: 'inv_01',
      paymentType: 'FINAL_PAYMENT',
      amount: 1_000_000,
      method: 'CASH',
      paidAt: finalTimestamp,
      notes: null,
      receiptUrl: null,
      nextPaidAmount: 2_500_000,
      nextPaymentStatus: 'PAID',
      nextDpPaidAt: dpTimestamp,
      nextPaidOffAt: finalTimestamp,
      shouldConfirmOrder: false,
    });
    expect(txFinalClient.invoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          paidAmount: 2_500_000,
          paymentStatus: 'PAID',
          dpPaidAt: dpTimestamp,
          paidOffAt: finalTimestamp,
        },
      }),
    );
    expect(txFinalOut.invoice.dpPaidAt).toEqual(dpTimestamp);
    expect(txFinalOut.invoice.paidOffAt).toEqual(finalTimestamp);
  });
});
