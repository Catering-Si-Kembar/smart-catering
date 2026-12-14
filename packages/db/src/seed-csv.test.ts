import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PrismaClient } from './generated/prisma/client.js';
import {
  calculateMinDpAmount,
  CSV_SEED_ORDER,
  DEFAULT_MIN_DP_PERCENTAGE,
  DEFAULT_SEED_DATA_DIR,
  loadCsvFile,
  mapCustomerRow,
  mapFeedbackRow,
  mapIngredientRow,
  mapInvoiceRow,
  mapMenuRow,
  mapOrderItemRow,
  mapOrderRow,
  mapPaymentRow,
  mapRecipeItemRow,
  parseCsv,
  seedCsvDataset,
  type SeedDbClient,
} from './seed-csv.js';

type SeenPayloadEntry = { where: unknown; create: unknown; update: unknown };
type SeedTableKey =
  | 'customer'
  | 'ingredient'
  | 'menu'
  | 'recipeItem'
  | 'order'
  | 'orderItem'
  | 'invoice'
  | 'payment'
  | 'feedback';

function createInMemorySeedDb(preexistingIngredients: Array<{ id: string; name: string }> = []) {
  const callOrder: string[] = [];
  const seenPayloads: Record<SeedTableKey, SeenPayloadEntry[]> = {
    customer: [],
    ingredient: [],
    menu: [],
    recipeItem: [],
    order: [],
    orderItem: [],
    invoice: [],
    payment: [],
    feedback: [],
  };

  const customers = new Map<string, { id: string } & Record<string, unknown>>();
  const ingredientsByName = new Map<string, { id: string; name: string } & Record<string, unknown>>(
    preexistingIngredients.map((item) => [item.name, { ...item }]),
  );
  const menus = new Map<string, { id: string } & Record<string, unknown>>();
  const recipeItems = new Map<string, { id: string } & Record<string, unknown>>();
  const ordersByNumber = new Map<string, { id: string } & Record<string, unknown>>();
  const orderItems = new Map<string, { id: string } & Record<string, unknown>>();
  const invoicesByOrderId = new Map<string, { id: string } & Record<string, unknown>>();
  const payments = new Map<string, { id: string } & Record<string, unknown>>();
  const feedbacks = new Map<string, { id: string } & Record<string, unknown>>();

  const recordOrder = (table: string) => {
    if (callOrder[callOrder.length - 1] !== table) {
      callOrder.push(table);
    }
  };

  const db = {
    customer: {
      upsert: async (args: {
        where: { id: string };
        create: { id: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('customer');
        seenPayloads.customer.push(args);
        const existing = customers.get(args.where.id);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        customers.set(args.where.id, saved);
        return saved;
      },
    },
    ingredient: {
      upsert: async (args: {
        where: { name: string };
        create: { id: string; name: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('ingredient');
        seenPayloads.ingredient.push(args);
        const existing = ingredientsByName.get(args.where.name);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        ingredientsByName.set(args.where.name, saved);
        return saved;
      },
    },
    menu: {
      upsert: async (args: {
        where: { id: string };
        create: { id: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('menu');
        seenPayloads.menu.push(args);
        const existing = menus.get(args.where.id);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        menus.set(args.where.id, saved);
        return saved;
      },
    },
    recipeItem: {
      upsert: async (args: {
        where: { menuId_ingredientId: { menuId: string; ingredientId: string } };
        create: { id: string; menuId: string; ingredientId: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('recipeItem');
        seenPayloads.recipeItem.push(args);
        const key = `${args.where.menuId_ingredientId.menuId}:${args.where.menuId_ingredientId.ingredientId}`;
        const existing = recipeItems.get(key);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        recipeItems.set(key, saved);
        return saved;
      },
    },
    order: {
      upsert: async (args: {
        where: { orderNumber: string };
        create: { id: string; orderNumber: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('order');
        seenPayloads.order.push(args);
        const existing = ordersByNumber.get(args.where.orderNumber);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        ordersByNumber.set(args.where.orderNumber, saved);
        return saved;
      },
    },
    orderItem: {
      upsert: async (args: {
        where: { id: string };
        create: { id: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('orderItem');
        seenPayloads.orderItem.push(args);
        const existing = orderItems.get(args.where.id);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        orderItems.set(args.where.id, saved);
        return saved;
      },
    },
    invoice: {
      upsert: async (args: {
        where: { orderId: string };
        create: { id: string; orderId: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('invoice');
        seenPayloads.invoice.push(args);
        const existing = invoicesByOrderId.get(args.where.orderId);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        invoicesByOrderId.set(args.where.orderId, saved);
        return saved;
      },
    },
    payment: {
      upsert: async (args: {
        where: { id: string };
        create: { id: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('payment');
        seenPayloads.payment.push(args);
        const existing = payments.get(args.where.id);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        payments.set(args.where.id, saved);
        return saved;
      },
    },
    feedback: {
      upsert: async (args: {
        where: { id: string };
        create: { id: string } & Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        recordOrder('feedback');
        seenPayloads.feedback.push(args);
        const existing = feedbacks.get(args.where.id);
        const saved = existing ? { ...existing, ...args.update } : { ...args.create };
        feedbacks.set(args.where.id, saved);
        return saved;
      },
    },
  } as unknown as SeedDbClient;

  return {
    db,
    callOrder,
    seenPayloads,
    stores: {
      customers,
      ingredientsByName,
      menus,
      recipeItems,
      ordersByNumber,
      orderItems,
      invoicesByOrderId,
      payments,
      feedbacks,
    },
  };
}

describe('packages/db: CSV parser (parseCsv)', () => {
  it('parses quoted fields with commas, escaped quotes, CRLF, and UTF-8 BOM', () => {
    const csv =
      '\uFEFFid,name,address,note\r\n' +
      'c1,PT Jogja,"Jl. Malioboro No. 42, Yogyakarta","Keterangan ""penting""\nbaris kedua"\r\n' +
      'c2,Siti,"Jl. Gejayan, Sleman",\r\n';

    const rows = parseCsv(csv);
    expect(rows).toEqual([
      {
        id: 'c1',
        name: 'PT Jogja',
        address: 'Jl. Malioboro No. 42, Yogyakarta',
        note: 'Keterangan "penting"\nbaris kedua',
      },
      {
        id: 'c2',
        name: 'Siti',
        address: 'Jl. Gejayan, Sleman',
        note: '',
      },
    ]);
  });

  it('handles trailing comma at EOF and bare CR line endings', () => {
    const rows = parseCsv('a,b,c\r1,2,');
    expect(rows).toEqual([{ a: '1', b: '2', c: '' }]);
  });

  it('returns empty array for empty or header-only CSV', () => {
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('   \n\n')).toEqual([]);
    expect(parseCsv('id,name\n')).toEqual([]);
  });

  it('throws on malformed CSV inputs', () => {
    expect(() => parseCsv('id,name\n1,"unterminated')).toThrowError(/unterminated quoted field/);
    expect(() => parseCsv('id,name\n1,bad"quote')).toThrowError(
      /unexpected quote inside unquoted field/,
    );
    expect(() => parseCsv('id,name\n1,"quoted"extra')).toThrowError(
      /unexpected character "e" after quoted field/,
    );
    expect(() => parseCsv('id,\n1,val')).toThrowError(/empty column name/);
    expect(() => parseCsv('id,name\n1,only_two,extra')).toThrowError(
      /expected 2 columns, received 3/,
    );
  });
});

describe('packages/db: CSV row mappers and schema column preservation', () => {
  it('preserves isSynthetic across all 6 newly flagged tables and parses Invoice dpPaidAt/paidOffAt', () => {
    const ingredient = mapIngredientRow({
      id: 'ing-1',
      name: 'Beras Putih',
      baseUnit: 'gram',
      shoppingUnit: '',
      conversionFactor: '',
      createdAt: '2026-12-09T09:00:00.000Z',
      isSynthetic: 'true',
    });
    expect(ingredient.isSynthetic).toBe(true);
    expect(ingredient.shoppingUnit).toBeNull();
    expect(ingredient.conversionFactor).toBeNull();

    const menu = mapMenuRow({
      id: 'menu-1',
      name: 'Paket Nasi Boks A',
      category: 'Nasi Boks 10K',
      price: '10000',
      isActive: 'false',
      createdAt: '2026-12-09T09:00:00.000Z',
      isSynthetic: 'true',
    });
    expect(menu.isSynthetic).toBe(true);
    expect(menu.isActive).toBe(false);

    const recipeItem = mapRecipeItemRow({
      id: 'ri-1',
      menuId: 'menu-1',
      ingredientId: 'ing-1',
      quantityPerPortion: '12.5',
      createdAt: '2026-12-09T09:00:00.000Z',
      isSynthetic: 'true',
    });
    expect(recipeItem.isSynthetic).toBe(true);
    expect(recipeItem.quantityPerPortion).toBe(12.5);

    const orderItem = mapOrderItemRow({
      id: 'oi-1',
      orderId: 'ord-1',
      menuId: 'menu-1',
      menuName: 'Paket Nasi Boks A',
      unitPrice: '10000',
      portion: '50',
      subtotal: '500000',
      isSynthetic: 'true',
    });
    expect(orderItem.isSynthetic).toBe(true);

    const invoice = mapInvoiceRow({
      id: 'inv-1',
      orderId: 'ord-1',
      invoiceNumber: 'INV-202601-0001',
      totalAmount: '500000',
      minDpPercentage: '0.60',
      minDpAmount: '300000',
      paidAmount: '500000',
      paymentStatus: 'PAID',
      dpPaidAt: '2026-01-10T10:00:00.000Z',
      paidOffAt: '2026-01-20T10:00:00.000Z',
      createdAt: '2026-01-08T09:00:00.000Z',
      isSynthetic: 'true',
    });
    expect(invoice.isSynthetic).toBe(true);
    expect(invoice.minDpPercentage).toBe(0.6);
    expect(invoice.dpPaidAt).toEqual(new Date('2026-01-10T10:00:00.000Z'));
    expect(invoice.paidOffAt).toEqual(new Date('2026-01-20T10:00:00.000Z'));
    expect(invoice.issuedAt).toEqual(invoice.createdAt);

    const unpaidInvoice = mapInvoiceRow({
      id: 'inv-2',
      orderId: 'ord-2',
      invoiceNumber: 'INV-202601-0002',
      totalAmount: '500000',
      minDpAmount: '300000',
      paidAmount: '0',
      paymentStatus: 'UNPAID',
      dpPaidAt: '',
      paidOffAt: '',
      createdAt: '2026-01-08T09:00:00.000Z',
      isSynthetic: 'false',
    });
    expect(unpaidInvoice.isSynthetic).toBe(false);
    expect(unpaidInvoice.minDpPercentage).toBe(DEFAULT_MIN_DP_PERCENTAGE);
    expect(unpaidInvoice.dpPaidAt).toBeNull();
    expect(unpaidInvoice.paidOffAt).toBeNull();

    const payment = mapPaymentRow({
      id: 'pay-1',
      invoiceId: 'inv-1',
      paymentType: 'DOWN_PAYMENT',
      amount: '300000',
      method: 'TRANSFER_BCA',
      paidAt: '2026-01-10T10:00:00.000Z',
      isSynthetic: 'true',
    });
    expect(payment.isSynthetic).toBe(true);
  });

  it('preserves isSynthetic on Customer, Order, and Feedback and handles nullable fields', () => {
    const customer = mapCustomerRow({
      id: 'cust-1',
      name: 'PT Uji',
      phone: '',
      address: '',
      isSynthetic: 'true',
      createdAt: '2026-12-09T09:00:00.000Z',
    });
    expect(customer.isSynthetic).toBe(true);
    expect(customer.phone).toBeNull();
    expect(customer.address).toBeNull();

    const order = mapOrderRow({
      id: 'ord-1',
      orderNumber: 'ORD-202601-0001',
      customerId: '',
      customerName: 'PT Uji',
      eventDate: '2026-01-17T00:00:00.000Z',
      eventTime: '11:30',
      deliveryAddress: 'Yogyakarta',
      status: 'DELIVERED',
      totalAmount: '1300000',
      createdAt: '2026-01-08T09:20:32.000Z',
      isSynthetic: 'true',
    });
    expect(order.isSynthetic).toBe(true);
    expect(order.customerId).toBeNull();

    const feedback = mapFeedbackRow({
      id: 'fb-1',
      orderId: '',
      customerName: 'PT Uji',
      rating: '',
      comment: 'Mantap',
      createdAt: '2026-01-18T07:50:12.000Z',
      isSynthetic: 'true',
    });
    expect(feedback.isSynthetic).toBe(true);
    expect(feedback.orderId).toBeNull();
    expect(feedback.rating).toBeNull();
  });

  it('rejects invalid types, enums, dates, and missing required fields', () => {
    expect(() =>
      mapCustomerRow({
        id: '',
        name: 'A',
        phone: '',
        address: '',
        isSynthetic: 'true',
        createdAt: '2026-12-09T09:00:00.000Z',
      }),
    ).toThrowError(/missing required column "id"/);

    expect(() =>
      mapMenuRow({
        id: 'm1',
        name: 'Menu',
        category: 'Cat',
        price: '12.5',
        isActive: 'true',
        isSynthetic: 'true',
        createdAt: '2026-12-09T09:00:00.000Z',
      }),
    ).toThrowError(/invalid integer in column "price"/);

    expect(() =>
      mapMenuRow({
        id: 'm1',
        name: 'Menu',
        category: 'Cat',
        price: '999999999999999999999',
        isActive: 'true',
        isSynthetic: 'true',
        createdAt: '2026-12-09T09:00:00.000Z',
      }),
    ).toThrowError(/integer out of safe range/);

    expect(() =>
      mapRecipeItemRow({
        id: 'r1',
        menuId: 'm1',
        ingredientId: 'i1',
        quantityPerPortion: 'abc',
        isSynthetic: 'true',
        createdAt: '2026-12-09T09:00:00.000Z',
      }),
    ).toThrowError(/invalid decimal number/);

    expect(() =>
      mapRecipeItemRow({
        id: 'r1',
        menuId: 'm1',
        ingredientId: 'i1',
        quantityPerPortion: '9'.repeat(310),
        isSynthetic: 'true',
        createdAt: '2026-12-09T09:00:00.000Z',
      }),
    ).toThrowError(/non-finite number/);

    expect(() =>
      mapMenuRow({
        id: 'm1',
        name: 'Menu',
        category: 'Cat',
        price: '10000',
        isActive: 'yes',
        isSynthetic: 'true',
        createdAt: '2026-12-09T09:00:00.000Z',
      }),
    ).toThrowError(/invalid boolean/);

    expect(() =>
      mapCustomerRow({
        id: 'c1',
        name: 'A',
        phone: '',
        address: '',
        isSynthetic: 'true',
        createdAt: 'not-a-date',
      }),
    ).toThrowError(/invalid date/);

    expect(() =>
      mapInvoiceRow({
        id: 'inv-bad-dp',
        orderId: 'ord-1',
        invoiceNumber: 'INV-BAD-DP',
        totalAmount: '100000',
        minDpPercentage: 'sixty',
        minDpAmount: '60000',
        paidAmount: '0',
        paymentStatus: 'UNPAID',
        dpPaidAt: '',
        paidOffAt: '',
        createdAt: '2026-01-08T09:00:00.000Z',
        isSynthetic: 'true',
      }),
    ).toThrowError(/invalid decimal number in column "minDpPercentage"/);

    expect(() =>
      mapInvoiceRow({
        id: 'inv-bad',
        orderId: 'ord-1',
        invoiceNumber: 'INV-BAD',
        totalAmount: '100000',
        minDpAmount: '60000',
        paidAmount: '60000',
        paymentStatus: 'PARTIALLY_PAID',
        dpPaidAt: 'invalid-date',
        paidOffAt: '',
        createdAt: '2026-01-08T09:00:00.000Z',
        isSynthetic: 'true',
      }),
    ).toThrowError(/invalid date in column "dpPaidAt"/);

    expect(() =>
      mapOrderRow({
        id: 'o1',
        orderNumber: 'ORD-1',
        customerId: 'c1',
        customerName: 'A',
        eventDate: '2026-01-17T00:00:00.000Z',
        eventTime: '10:00',
        deliveryAddress: 'Jogja',
        status: 'UNKNOWN_STATUS',
        totalAmount: '1000',
        createdAt: '2026-01-08T09:20:32.000Z',
        isSynthetic: 'true',
      }),
    ).toThrowError(/invalid enum value in column "status"/);
  });
});

describe('packages/db: DS CSV seed dataset loader (seedCsvDataset)', () => {
  it('ships all 9 DS CSV files in packages/db/prisma/seed-data/', () => {
    for (const fileName of CSV_SEED_ORDER) {
      const fullPath = resolve(DEFAULT_SEED_DATA_DIR, fileName);
      expect(existsSync(fullPath)).toBe(true);
      expect(loadCsvFile(fullPath).length).toBeGreaterThan(0);
    }
  });

  it('keeps Telur Ayam baseUnit aligned to DS-03 standard (butir, 16 per kg) in ingredients.csv', () => {
    const ingredients = loadCsvFile(resolve(DEFAULT_SEED_DATA_DIR, 'ingredients.csv')).map(
      mapIngredientRow,
    );
    const telurAyam = ingredients.find((item) => item.name === 'Telur Ayam');
    expect(telurAyam).toBeDefined();
    expect(telurAyam?.baseUnit).toBe('butir');
    expect(telurAyam?.shoppingUnit).toBe('kg');
    expect(telurAyam?.conversionFactor).toBe(16);
  });

  it('ensures every row in invoices.csv has explicit 60% minDpPercentage and minDpAmount === calculateMinDpAmount(totalAmount, minDpPercentage)', () => {
    const rawRows = loadCsvFile(resolve(DEFAULT_SEED_DATA_DIR, 'invoices.csv'));
    expect(rawRows.length).toBe(20);

    for (const rawRow of rawRows) {
      expect(rawRow.minDpPercentage?.trim()).toBe('0.60');
      const invoice = mapInvoiceRow(rawRow);
      expect(invoice.minDpPercentage).toBe(DEFAULT_MIN_DP_PERCENTAGE);
      expect(invoice.minDpAmount).toBe(
        calculateMinDpAmount(invoice.totalAmount, invoice.minDpPercentage),
      );
    }
  });

  it('loads all 9 CSVs in master -> transactional order, persists isSynthetic and Invoice timestamps, resolves existing ingredient IDs, and is idempotent', async () => {
    // Simulate existing standard ingredients already seeded by prisma/seed.ts with different IDs
    const mock = createInMemorySeedDb([
      { id: 'existing-beras-id', name: 'Beras Putih' },
      { id: 'existing-telur-id', name: 'Telur Ayam' },
      { id: 'existing-minyak-id', name: 'Minyak Goreng' },
    ]);

    const firstRun = await seedCsvDataset(mock.db);

    expect(firstRun).toEqual({
      customers: 10,
      ingredients: 18,
      menus: 14,
      recipeItems: 102,
      orders: 20,
      orderItems: 30,
      invoices: 20,
      payments: 38,
      feedbacks: 18,
    });

    // Strict master -> transactional dependency order
    expect(mock.callOrder).toEqual([
      'customer',
      'ingredient',
      'menu',
      'recipeItem',
      'order',
      'orderItem',
      'invoice',
      'payment',
      'feedback',
    ]);

    // Existing ingredient IDs are preserved and referenced by recipe_items instead of raw CSV IDs
    const recipeIngredientIds = new Set(
      [...mock.stores.recipeItems.values()].map((item) => item.ingredientId),
    );
    expect(recipeIngredientIds.has('existing-beras-id')).toBe(true);
    expect(recipeIngredientIds.has('existing-telur-id')).toBe(true);
    expect(recipeIngredientIds.has('existing-minyak-id')).toBe(true);
    expect(recipeIngredientIds.has('cmbc887b59fbd547066fda5b9')).toBe(false);
    expect(recipeIngredientIds.has('cm6d8be2798f52f4bb37e86a3')).toBe(false);
    expect(recipeIngredientIds.has('cmb150274188b462b5631b241')).toBe(false);

    // All 9 DS tables persist isSynthetic = true on both create and update
    const allSeedTables: SeedTableKey[] = [
      'customer',
      'ingredient',
      'menu',
      'recipeItem',
      'order',
      'orderItem',
      'invoice',
      'payment',
      'feedback',
    ];
    for (const table of allSeedTables) {
      for (const payload of mock.seenPayloads[table]) {
        expect(payload.create).toHaveProperty('isSynthetic', true);
        expect(payload.update).toHaveProperty('isSynthetic', true);
      }
    }

    // Invoices persist minDpPercentage (0.60), dpPaidAt, and paidOffAt (Date or null matching CSV)
    for (const payload of mock.seenPayloads.invoice) {
      expect(payload.create).toHaveProperty('minDpPercentage', 0.6);
      expect(payload.create).toHaveProperty('dpPaidAt');
      expect(payload.create).toHaveProperty('paidOffAt');
      expect(payload.update).toHaveProperty('minDpPercentage', 0.6);
      expect(payload.update).toHaveProperty('dpPaidAt');
      expect(payload.update).toHaveProperty('paidOffAt');
    }
    const storedInvoices = [...mock.stores.invoicesByOrderId.values()];
    const paidWithDp = storedInvoices.find((inv) => inv.invoiceNumber === 'INV-202601-BFDD');
    expect(paidWithDp?.dpPaidAt).toEqual(new Date('2026-01-10T14:39:32.000Z'));
    expect(paidWithDp?.paidOffAt).toEqual(new Date('2026-01-25T11:29:27.000Z'));

    const unpaid = storedInvoices.find((inv) => inv.invoiceNumber === 'INV-202601-A05E');
    expect(unpaid?.dpPaidAt).toBeNull();
    expect(unpaid?.paidOffAt).toBeNull();

    const paidDirect = storedInvoices.find((inv) => inv.invoiceNumber === 'INV-202602-5867');
    expect(paidDirect?.dpPaidAt).toBeNull();
    expect(paidDirect?.paidOffAt).toEqual(new Date('2026-02-08T14:28:14.000Z'));

    // Running seedCsvDataset a second time is fully idempotent
    const secondRun = await seedCsvDataset(mock.db);
    expect(secondRun).toEqual(firstRun);
    expect(mock.stores.customers.size).toBe(10);
    expect(mock.stores.ingredientsByName.size).toBe(18);
    expect(mock.stores.menus.size).toBe(14);
    expect(mock.stores.recipeItems.size).toBe(102);
    expect(mock.stores.ordersByNumber.size).toBe(20);
    expect(mock.stores.orderItems.size).toBe(30);
    expect(mock.stores.invoicesByOrderId.size).toBe(20);
    expect(mock.stores.payments.size).toBe(38);
    expect(mock.stores.feedbacks.size).toBe(18);
  });

  it('supports nullable foreign keys and unmapped fallback IDs in custom CSV directories', async () => {
    const tempDir = mkdtempSync(resolve(tmpdir(), 'smart-catering-seed-csv-'));
    try {
      writeFileSync(
        resolve(tempDir, 'customers.csv'),
        'id,name,phone,address,isSynthetic,createdAt\n',
      );
      writeFileSync(
        resolve(tempDir, 'ingredients.csv'),
        'id,name,baseUnit,shoppingUnit,conversionFactor,createdAt,isSynthetic\n',
      );
      writeFileSync(
        resolve(tempDir, 'menus.csv'),
        'id,name,category,price,isActive,createdAt,isSynthetic\n',
      );
      writeFileSync(
        resolve(tempDir, 'recipe_items.csv'),
        'id,menuId,ingredientId,quantityPerPortion,createdAt,isSynthetic\n' +
          'ri-x,menu-ext,ing-ext,25,2026-12-09T09:00:00.000Z,true\n',
      );
      writeFileSync(
        resolve(tempDir, 'orders.csv'),
        'id,orderNumber,customerId,customerName,eventDate,eventTime,deliveryAddress,status,totalAmount,createdAt,isSynthetic\n' +
          'ord-x,ORD-EXT-1,,Walk-In,2026-01-17T00:00:00.000Z,10:00,Jogja,DRAFT,100000,2026-01-08T09:00:00.000Z,true\n',
      );
      writeFileSync(
        resolve(tempDir, 'order_items.csv'),
        'id,orderId,menuId,menuName,unitPrice,portion,subtotal,isSynthetic\n' +
          'oi-x,ord-ext,menu-ext,Menu Ext,10000,10,100000,true\n',
      );
      writeFileSync(
        resolve(tempDir, 'invoices.csv'),
        'id,orderId,invoiceNumber,totalAmount,minDpAmount,paidAmount,paymentStatus,dpPaidAt,paidOffAt,createdAt,isSynthetic\n' +
          'inv-x,ord-ext,INV-EXT-1,100000,60000,0,UNPAID,,,2026-01-08T09:00:00.000Z,true\n',
      );
      writeFileSync(
        resolve(tempDir, 'payments.csv'),
        'id,invoiceId,paymentType,amount,method,paidAt,isSynthetic\n' +
          'pay-x,inv-ext,DOWN_PAYMENT,60000,CASH,2026-01-09T09:00:00.000Z,true\n',
      );
      writeFileSync(
        resolve(tempDir, 'feedbacks.csv'),
        'id,orderId,customerName,rating,comment,createdAt,isSynthetic\n' +
          'fb-x,,Walk-In,5,Bagus,2026-01-18T09:00:00.000Z,true\n',
      );

      const mock = createInMemorySeedDb();
      const summary = await seedCsvDataset(mock.db, tempDir);
      expect(summary).toEqual({
        customers: 0,
        ingredients: 0,
        menus: 0,
        recipeItems: 1,
        orders: 1,
        orderItems: 1,
        invoices: 1,
        payments: 1,
        feedbacks: 1,
      });
      expect(mock.stores.ordersByNumber.get('ORD-EXT-1')?.customerId).toBeNull();
      expect(mock.stores.feedbacks.get('fb-x')?.orderId).toBeNull();
      expect(mock.stores.invoicesByOrderId.get('ord-ext')?.dpPaidAt).toBeNull();
      expect(mock.stores.invoicesByOrderId.get('ord-ext')?.paidOffAt).toBeNull();
      expect(mock.stores.invoicesByOrderId.get('ord-ext')?.isSynthetic).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('accepts PrismaClient structurally as SeedDbClient', () => {
    const asSeedClient = (client: PrismaClient): SeedDbClient => client;
    expect(typeof asSeedClient).toBe('function');
  });
});
