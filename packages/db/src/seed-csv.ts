import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  OrderStatus,
  PaymentStatus,
  PaymentType,
  type PrismaClient,
} from './generated/prisma/client.js';

export type CsvRow = Record<string, string>;

export const CSV_SEED_ORDER = [
  'customers.csv',
  'ingredients.csv',
  'menus.csv',
  'recipe_items.csv',
  'orders.csv',
  'order_items.csv',
  'invoices.csv',
  'payments.csv',
  'feedbacks.csv',
] as const;

export const DEFAULT_SEED_DATA_DIR = resolve(import.meta.dirname, '../prisma/seed-data');
export const DEFAULT_MIN_DP_PERCENTAGE = 0.6;

/**
 * Exact integer Rupiah minimum DP calculation using basis points to avoid
 * IEEE 754 floating-point drift (aligned with apps/api finance config).
 */
export function calculateMinDpAmount(totalAmount: number, minDpPercentage: number): number {
  const basisPoints = Math.round(minDpPercentage * 10_000);
  return Math.ceil((totalAmount * basisPoints) / 10_000);
}

export interface CustomerSeedRecord {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  isSynthetic: boolean;
  createdAt: Date;
}

export interface IngredientSeedRecord {
  id: string;
  name: string;
  baseUnit: string;
  shoppingUnit: string | null;
  conversionFactor: number | null;
  isSynthetic: boolean;
  createdAt: Date;
}

export interface MenuSeedRecord {
  id: string;
  name: string;
  category: string;
  price: number;
  isActive: boolean;
  isSynthetic: boolean;
  createdAt: Date;
}

export interface RecipeItemSeedRecord {
  id: string;
  menuId: string;
  ingredientId: string;
  quantityPerPortion: number;
  isSynthetic: boolean;
  createdAt: Date;
}

export interface OrderSeedRecord {
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  eventDate: Date;
  eventTime: string;
  deliveryAddress: string;
  status: OrderStatus;
  totalAmount: number;
  isSynthetic: boolean;
  createdAt: Date;
}

export interface OrderItemSeedRecord {
  id: string;
  orderId: string;
  menuId: string;
  menuName: string;
  unitPrice: number;
  portion: number;
  subtotal: number;
  isSynthetic: boolean;
}

export interface InvoiceSeedRecord {
  id: string;
  orderId: string;
  invoiceNumber: string;
  totalAmount: number;
  minDpPercentage: number;
  minDpAmount: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  issuedAt: Date;
  dpPaidAt: Date | null;
  paidOffAt: Date | null;
  isSynthetic: boolean;
  createdAt: Date;
}

export interface PaymentSeedRecord {
  id: string;
  invoiceId: string;
  paymentType: PaymentType;
  amount: number;
  method: string;
  paidAt: Date;
  isSynthetic: boolean;
}

export interface FeedbackSeedRecord {
  id: string;
  orderId: string | null;
  customerName: string;
  rating: number | null;
  comment: string;
  isSynthetic: boolean;
  createdAt: Date;
}

export interface SeedCsvSummary {
  customers: number;
  ingredients: number;
  menus: number;
  recipeItems: number;
  orders: number;
  orderItems: number;
  invoices: number;
  payments: number;
  feedbacks: number;
}

export interface SeedDbClient {
  customer: Pick<PrismaClient['customer'], 'upsert'>;
  ingredient: Pick<PrismaClient['ingredient'], 'upsert'>;
  menu: Pick<PrismaClient['menu'], 'upsert'>;
  recipeItem: Pick<PrismaClient['recipeItem'], 'upsert'>;
  order: Pick<PrismaClient['order'], 'upsert'>;
  orderItem: Pick<PrismaClient['orderItem'], 'upsert'>;
  invoice: Pick<PrismaClient['invoice'], 'upsert'>;
  payment: Pick<PrismaClient['payment'], 'upsert'>;
  feedback: Pick<PrismaClient['feedback'], 'upsert'>;
}

function parseQuotedField(input: string, startIndex: number): { value: string; nextIndex: number } {
  let value = '';
  let index = startIndex + 1;

  while (index < input.length) {
    const ch = input[index];
    if (ch === '"') {
      if (input[index + 1] === '"') {
        value += '"';
        index += 2;
        continue;
      }
      return { value, nextIndex: index + 1 };
    }
    value += ch;
    index += 1;
  }

  throw new Error('Malformed CSV: unterminated quoted field.');
}

function parseUnquotedField(
  input: string,
  startIndex: number,
): { value: string; nextIndex: number } {
  let index = startIndex;
  while (index < input.length) {
    const ch = input[index];
    if (ch === ',' || ch === '\n' || ch === '\r') {
      break;
    }
    if (ch === '"') {
      throw new Error('Malformed CSV: unexpected quote inside unquoted field.');
    }
    index += 1;
  }
  return { value: input.slice(startIndex, index), nextIndex: index };
}

function consumeLineBreak(input: string, index: number): number {
  if (input[index] === '\r' && input[index + 1] === '\n') {
    return index + 2;
  }
  return index + 1;
}

function tokenizeCsv(rawContent: string): string[][] {
  const input = rawContent.startsWith('\uFEFF') ? rawContent.slice(1) : rawContent;
  const rows: string[][] = [];
  let row: string[] = [];
  let index = 0;

  while (index < input.length) {
    const isQuoted = input[index] === '"';
    const parsed = isQuoted ? parseQuotedField(input, index) : parseUnquotedField(input, index);
    row.push(parsed.value);
    index = parsed.nextIndex;

    if (index >= input.length) {
      rows.push(row);
      row = [];
      break;
    }

    const delimiter = input[index];
    if (delimiter === ',') {
      index += 1;
      if (index === input.length) {
        row.push('');
        rows.push(row);
        row = [];
      }
      continue;
    }

    if (delimiter === '\r' || delimiter === '\n') {
      rows.push(row);
      row = [];
      index = consumeLineBreak(input, index);
      continue;
    }

    throw new Error(`Malformed CSV: unexpected character "${delimiter}" after quoted field.`);
  }

  return rows.filter((cells) => !(cells.length === 1 && (cells[0] ?? '').trim() === ''));
}

export function parseCsv(content: string): CsvRow[] {
  const [headerRow, ...dataRows] = tokenizeCsv(content);
  if (!headerRow) {
    return [];
  }

  const headers = headerRow.map((header) => header.trim());
  if (headers.some((header) => header.length === 0)) {
    throw new Error('Malformed CSV: header contains an empty column name.');
  }

  const rows: CsvRow[] = [];
  for (const [offset, cells] of dataRows.entries()) {
    if (cells.length !== headers.length) {
      throw new Error(
        `Malformed CSV at row ${offset + 2}: expected ${headers.length} columns, received ${cells.length}.`,
      );
    }

    const row: CsvRow = {};
    for (const [colIndex, header] of headers.entries()) {
      row[header] = cells[colIndex] ?? '';
    }
    rows.push(row);
  }

  return rows;
}

export function loadCsvFile(filePath: string): CsvRow[] {
  const content = readFileSync(filePath, 'utf8');
  return parseCsv(content);
}

function parseRequiredString(row: CsvRow, column: string, context: string): string {
  const raw = row[column]?.trim();
  if (!raw) {
    throw new Error(`${context}: missing required column "${column}".`);
  }
  return raw;
}

function parseOptionalString(row: CsvRow, column: string): string | null {
  const raw = row[column]?.trim();
  return raw ? raw : null;
}

function parseInteger(row: CsvRow, column: string, context: string): number {
  const raw = parseRequiredString(row, column, context);
  if (!/^-?\d+$/.test(raw)) {
    throw new Error(`${context}: invalid integer in column "${column}": "${raw}".`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${context}: integer out of safe range in column "${column}": "${raw}".`);
  }
  return value;
}

function parseOptionalInteger(row: CsvRow, column: string, context: string): number | null {
  const raw = row[column]?.trim();
  if (!raw) {
    return null;
  }
  return parseInteger(row, column, context);
}

function parseDecimalNumber(row: CsvRow, column: string, context: string): number {
  const raw = parseRequiredString(row, column, context);
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
    throw new Error(`${context}: invalid decimal number in column "${column}": "${raw}".`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`${context}: non-finite number in column "${column}": "${raw}".`);
  }
  return value;
}

function parseOptionalDecimalNumber(
  row: CsvRow,
  column: string,
  context: string,
  defaultValue: number,
): number {
  const raw = row[column]?.trim();
  if (!raw) {
    return defaultValue;
  }
  return parseDecimalNumber(row, column, context);
}

function parseBoolean(row: CsvRow, column: string, context: string): boolean {
  const raw = parseRequiredString(row, column, context).toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`${context}: invalid boolean in column "${column}": "${raw}".`);
}

function parseDate(row: CsvRow, column: string, context: string): Date {
  const raw = parseRequiredString(row, column, context);
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`${context}: invalid date in column "${column}": "${raw}".`);
  }
  return parsed;
}

function parseOptionalDate(row: CsvRow, column: string, context: string): Date | null {
  const raw = row[column]?.trim();
  if (!raw) {
    return null;
  }
  return parseDate(row, column, context);
}

function parseEnum<T extends Record<string, string>>(
  row: CsvRow,
  column: string,
  enumObject: T,
  context: string,
): T[keyof T] {
  const raw = parseRequiredString(row, column, context);
  const allowed = Object.values(enumObject);
  if (!allowed.includes(raw)) {
    throw new Error(`${context}: invalid enum value in column "${column}": "${raw}".`);
  }
  return raw as T[keyof T];
}

export function mapCustomerRow(row: CsvRow): CustomerSeedRecord {
  const context = `customers.csv (${row.id || 'unknown'})`;
  return {
    id: parseRequiredString(row, 'id', context),
    name: parseRequiredString(row, 'name', context),
    phone: parseOptionalString(row, 'phone'),
    address: parseOptionalString(row, 'address'),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
    createdAt: parseDate(row, 'createdAt', context),
  };
}

export function mapIngredientRow(row: CsvRow): IngredientSeedRecord {
  const context = `ingredients.csv (${row.id || 'unknown'})`;
  return {
    id: parseRequiredString(row, 'id', context),
    name: parseRequiredString(row, 'name', context),
    baseUnit: parseRequiredString(row, 'baseUnit', context),
    shoppingUnit: parseOptionalString(row, 'shoppingUnit'),
    conversionFactor: parseOptionalInteger(row, 'conversionFactor', context),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
    createdAt: parseDate(row, 'createdAt', context),
  };
}

export function mapMenuRow(row: CsvRow): MenuSeedRecord {
  const context = `menus.csv (${row.id || 'unknown'})`;
  return {
    id: parseRequiredString(row, 'id', context),
    name: parseRequiredString(row, 'name', context),
    category: parseRequiredString(row, 'category', context),
    price: parseInteger(row, 'price', context),
    isActive: parseBoolean(row, 'isActive', context),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
    createdAt: parseDate(row, 'createdAt', context),
  };
}

export function mapRecipeItemRow(row: CsvRow): RecipeItemSeedRecord {
  const context = `recipe_items.csv (${row.id || 'unknown'})`;
  return {
    id: parseRequiredString(row, 'id', context),
    menuId: parseRequiredString(row, 'menuId', context),
    ingredientId: parseRequiredString(row, 'ingredientId', context),
    quantityPerPortion: parseDecimalNumber(row, 'quantityPerPortion', context),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
    createdAt: parseDate(row, 'createdAt', context),
  };
}

export function mapOrderRow(row: CsvRow): OrderSeedRecord {
  const context = `orders.csv (${row.id || 'unknown'})`;
  return {
    id: parseRequiredString(row, 'id', context),
    orderNumber: parseRequiredString(row, 'orderNumber', context),
    customerId: parseOptionalString(row, 'customerId'),
    customerName: parseRequiredString(row, 'customerName', context),
    eventDate: parseDate(row, 'eventDate', context),
    eventTime: parseRequiredString(row, 'eventTime', context),
    deliveryAddress: parseRequiredString(row, 'deliveryAddress', context),
    status: parseEnum(row, 'status', OrderStatus, context),
    totalAmount: parseInteger(row, 'totalAmount', context),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
    createdAt: parseDate(row, 'createdAt', context),
  };
}

export function mapOrderItemRow(row: CsvRow): OrderItemSeedRecord {
  const context = `order_items.csv (${row.id || 'unknown'})`;
  return {
    id: parseRequiredString(row, 'id', context),
    orderId: parseRequiredString(row, 'orderId', context),
    menuId: parseRequiredString(row, 'menuId', context),
    menuName: parseRequiredString(row, 'menuName', context),
    unitPrice: parseInteger(row, 'unitPrice', context),
    portion: parseInteger(row, 'portion', context),
    subtotal: parseInteger(row, 'subtotal', context),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
  };
}

export function mapInvoiceRow(row: CsvRow): InvoiceSeedRecord {
  const context = `invoices.csv (${row.id || 'unknown'})`;
  const createdAt = parseDate(row, 'createdAt', context);
  return {
    id: parseRequiredString(row, 'id', context),
    orderId: parseRequiredString(row, 'orderId', context),
    invoiceNumber: parseRequiredString(row, 'invoiceNumber', context),
    totalAmount: parseInteger(row, 'totalAmount', context),
    minDpPercentage: parseOptionalDecimalNumber(
      row,
      'minDpPercentage',
      context,
      DEFAULT_MIN_DP_PERCENTAGE,
    ),
    minDpAmount: parseInteger(row, 'minDpAmount', context),
    paidAmount: parseInteger(row, 'paidAmount', context),
    paymentStatus: parseEnum(row, 'paymentStatus', PaymentStatus, context),
    issuedAt: createdAt,
    dpPaidAt: parseOptionalDate(row, 'dpPaidAt', context),
    paidOffAt: parseOptionalDate(row, 'paidOffAt', context),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
    createdAt,
  };
}

export function mapPaymentRow(row: CsvRow): PaymentSeedRecord {
  const context = `payments.csv (${row.id || 'unknown'})`;
  return {
    id: parseRequiredString(row, 'id', context),
    invoiceId: parseRequiredString(row, 'invoiceId', context),
    paymentType: parseEnum(row, 'paymentType', PaymentType, context),
    amount: parseInteger(row, 'amount', context),
    method: parseRequiredString(row, 'method', context),
    paidAt: parseDate(row, 'paidAt', context),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
  };
}

export function mapFeedbackRow(row: CsvRow): FeedbackSeedRecord {
  const context = `feedbacks.csv (${row.id || 'unknown'})`;
  return {
    id: parseRequiredString(row, 'id', context),
    orderId: parseOptionalString(row, 'orderId'),
    customerName: parseRequiredString(row, 'customerName', context),
    rating: parseOptionalInteger(row, 'rating', context),
    comment: parseRequiredString(row, 'comment', context),
    isSynthetic: parseBoolean(row, 'isSynthetic', context),
    createdAt: parseDate(row, 'createdAt', context),
  };
}

async function seedCustomers(
  db: SeedDbClient,
  seedDataDir: string,
  customerIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'customers.csv')).map(mapCustomerRow);
  for (const record of rows) {
    const saved = await db.customer.upsert({
      where: { id: record.id },
      update: {
        name: record.name,
        phone: record.phone,
        address: record.address,
        isSynthetic: record.isSynthetic,
      },
      create: record,
    });
    customerIdMap.set(record.id, saved.id);
  }
  return rows.length;
}

async function seedIngredients(
  db: SeedDbClient,
  seedDataDir: string,
  ingredientIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'ingredients.csv')).map(mapIngredientRow);
  for (const record of rows) {
    const saved = await db.ingredient.upsert({
      where: { name: record.name },
      update: {
        baseUnit: record.baseUnit,
        shoppingUnit: record.shoppingUnit,
        conversionFactor: record.conversionFactor,
        isSynthetic: record.isSynthetic,
      },
      create: record,
    });
    ingredientIdMap.set(record.id, saved.id);
  }
  return rows.length;
}

async function seedMenus(
  db: SeedDbClient,
  seedDataDir: string,
  menuIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'menus.csv')).map(mapMenuRow);
  for (const record of rows) {
    const saved = await db.menu.upsert({
      where: { id: record.id },
      update: {
        name: record.name,
        category: record.category,
        price: record.price,
        isActive: record.isActive,
        isSynthetic: record.isSynthetic,
      },
      create: record,
    });
    menuIdMap.set(record.id, saved.id);
  }
  return rows.length;
}

async function seedRecipeItems(
  db: SeedDbClient,
  seedDataDir: string,
  menuIdMap: Map<string, string>,
  ingredientIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'recipe_items.csv')).map(mapRecipeItemRow);
  for (const record of rows) {
    const menuId = menuIdMap.get(record.menuId) ?? record.menuId;
    const ingredientId = ingredientIdMap.get(record.ingredientId) ?? record.ingredientId;
    await db.recipeItem.upsert({
      where: {
        menuId_ingredientId: {
          menuId,
          ingredientId,
        },
      },
      update: {
        quantityPerPortion: record.quantityPerPortion,
        isSynthetic: record.isSynthetic,
      },
      create: {
        id: record.id,
        menuId,
        ingredientId,
        quantityPerPortion: record.quantityPerPortion,
        isSynthetic: record.isSynthetic,
        createdAt: record.createdAt,
      },
    });
  }
  return rows.length;
}

async function seedOrders(
  db: SeedDbClient,
  seedDataDir: string,
  customerIdMap: Map<string, string>,
  orderIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'orders.csv')).map(mapOrderRow);
  for (const record of rows) {
    const customerId = record.customerId
      ? (customerIdMap.get(record.customerId) ?? record.customerId)
      : null;
    const saved = await db.order.upsert({
      where: { orderNumber: record.orderNumber },
      update: {
        customerId,
        customerName: record.customerName,
        eventDate: record.eventDate,
        eventTime: record.eventTime,
        deliveryAddress: record.deliveryAddress,
        status: record.status,
        totalAmount: record.totalAmount,
        isSynthetic: record.isSynthetic,
      },
      create: {
        ...record,
        customerId,
      },
    });
    orderIdMap.set(record.id, saved.id);
  }
  return rows.length;
}

async function seedOrderItems(
  db: SeedDbClient,
  seedDataDir: string,
  orderIdMap: Map<string, string>,
  menuIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'order_items.csv')).map(mapOrderItemRow);
  for (const record of rows) {
    const orderId = orderIdMap.get(record.orderId) ?? record.orderId;
    const menuId = menuIdMap.get(record.menuId) ?? record.menuId;
    await db.orderItem.upsert({
      where: { id: record.id },
      update: {
        orderId,
        menuId,
        menuName: record.menuName,
        unitPrice: record.unitPrice,
        portion: record.portion,
        subtotal: record.subtotal,
        isSynthetic: record.isSynthetic,
      },
      create: {
        ...record,
        orderId,
        menuId,
      },
    });
  }
  return rows.length;
}

async function seedInvoices(
  db: SeedDbClient,
  seedDataDir: string,
  orderIdMap: Map<string, string>,
  invoiceIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'invoices.csv')).map(mapInvoiceRow);
  for (const record of rows) {
    const orderId = orderIdMap.get(record.orderId) ?? record.orderId;
    const saved = await db.invoice.upsert({
      where: { orderId },
      update: {
        invoiceNumber: record.invoiceNumber,
        totalAmount: record.totalAmount,
        minDpPercentage: record.minDpPercentage,
        minDpAmount: record.minDpAmount,
        paidAmount: record.paidAmount,
        paymentStatus: record.paymentStatus,
        issuedAt: record.issuedAt,
        dpPaidAt: record.dpPaidAt,
        paidOffAt: record.paidOffAt,
        isSynthetic: record.isSynthetic,
      },
      create: {
        ...record,
        orderId,
      },
    });
    invoiceIdMap.set(record.id, saved.id);
  }
  return rows.length;
}

async function seedPayments(
  db: SeedDbClient,
  seedDataDir: string,
  invoiceIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'payments.csv')).map(mapPaymentRow);
  for (const record of rows) {
    const invoiceId = invoiceIdMap.get(record.invoiceId) ?? record.invoiceId;
    await db.payment.upsert({
      where: { id: record.id },
      update: {
        invoiceId,
        paymentType: record.paymentType,
        amount: record.amount,
        method: record.method,
        paidAt: record.paidAt,
        isSynthetic: record.isSynthetic,
      },
      create: {
        ...record,
        invoiceId,
      },
    });
  }
  return rows.length;
}

async function seedFeedbacks(
  db: SeedDbClient,
  seedDataDir: string,
  orderIdMap: Map<string, string>,
): Promise<number> {
  const rows = loadCsvFile(resolve(seedDataDir, 'feedbacks.csv')).map(mapFeedbackRow);
  for (const record of rows) {
    const orderId = record.orderId ? (orderIdMap.get(record.orderId) ?? record.orderId) : null;
    await db.feedback.upsert({
      where: { id: record.id },
      update: {
        orderId,
        customerName: record.customerName,
        rating: record.rating,
        comment: record.comment,
        isSynthetic: record.isSynthetic,
      },
      create: {
        ...record,
        orderId,
      },
    });
  }
  return rows.length;
}

export async function seedCsvDataset(
  db: SeedDbClient,
  seedDataDir: string = DEFAULT_SEED_DATA_DIR,
): Promise<SeedCsvSummary> {
  const customerIdMap = new Map<string, string>();
  const ingredientIdMap = new Map<string, string>();
  const menuIdMap = new Map<string, string>();
  const orderIdMap = new Map<string, string>();
  const invoiceIdMap = new Map<string, string>();

  // Master tables first
  const customers = await seedCustomers(db, seedDataDir, customerIdMap);
  const ingredients = await seedIngredients(db, seedDataDir, ingredientIdMap);
  const menus = await seedMenus(db, seedDataDir, menuIdMap);
  const recipeItems = await seedRecipeItems(db, seedDataDir, menuIdMap, ingredientIdMap);

  // Transactional tables next
  const orders = await seedOrders(db, seedDataDir, customerIdMap, orderIdMap);
  const orderItems = await seedOrderItems(db, seedDataDir, orderIdMap, menuIdMap);
  const invoices = await seedInvoices(db, seedDataDir, orderIdMap, invoiceIdMap);
  const payments = await seedPayments(db, seedDataDir, invoiceIdMap);
  const feedbacks = await seedFeedbacks(db, seedDataDir, orderIdMap);

  return {
    customers,
    ingredients,
    menus,
    recipeItems,
    orders,
    orderItems,
    invoices,
    payments,
    feedbacks,
  };
}
