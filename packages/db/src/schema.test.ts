import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  resolveDatabaseUrl,
  hashPassword,
  verifyPassword,
  hashPasswordAsync,
  verifyPasswordAsync,
  Prisma,
  Role,
  OrderStatus,
  PaymentStatus,
  PaymentType,
  NotificationType,
  NotificationChannel,
  NotificationStatus,
  ComplaintStatus,
  ComplaintCategory,
  ChatAudience,
} from './index.js';

describe('packages/db: Database URL resolution', () => {
  it('throws when DATABASE_URL is missing or empty', () => {
    expect(() => resolveDatabaseUrl('')).toThrowError(/DATABASE_URL is required/);
    expect(() => resolveDatabaseUrl('   ')).toThrowError(/DATABASE_URL is required/);

    const prevEnv = process.env.DATABASE_URL;
    try {
      delete process.env.DATABASE_URL;
      expect(() => resolveDatabaseUrl()).toThrowError(/DATABASE_URL is required/);
      expect(() => resolveDatabaseUrl(undefined)).toThrowError(/DATABASE_URL is required/);
    } finally {
      if (prevEnv !== undefined) {
        process.env.DATABASE_URL = prevEnv;
      }
    }
  });

  it('throws when placeholder password token is present', () => {
    expect(() =>
      resolveDatabaseUrl('postgresql://user:CHANGE_ME_LOCAL_DB_PASSWORD@localhost:5432/db'),
    ).toThrowError(/still contains placeholder/);
  });

  it('throws on unsupported protocol', () => {
    expect(() => resolveDatabaseUrl('mysql://user:pass@localhost:3306/db')).toThrowError(
      /protocol must be "postgresql:" or "postgres:"/,
    );
  });

  it('throws when host or database name is missing', () => {
    expect(() => resolveDatabaseUrl('postgresql:///')).toThrowError(/target PostgreSQL host/);
  });

  it('accepts a valid PostgreSQL connection string', () => {
    const validUrl =
      'postgresql://smartcatering:secret@127.0.0.1:5432/smart_catering?schema=public';
    expect(resolveDatabaseUrl(validUrl)).toBe(validUrl);
  });
});

describe('packages/db: Schema Model & Enum Validation (FS-02)', () => {
  it('exports strict enums matching FS-02 specifications', () => {
    expect(Role).toEqual({
      ADMIN: 'ADMIN',
      STAFF: 'STAFF',
    });

    expect(OrderStatus).toEqual({
      DRAFT: 'DRAFT',
      CONFIRMED: 'CONFIRMED',
      IN_PREPARATION: 'IN_PREPARATION',
      READY: 'READY',
      DELIVERED: 'DELIVERED',
      CANCELLED: 'CANCELLED',
    });

    expect(PaymentStatus).toEqual({
      UNPAID: 'UNPAID',
      PARTIALLY_PAID: 'PARTIALLY_PAID',
      PAID: 'PAID',
    });

    expect(PaymentType).toEqual({
      DOWN_PAYMENT: 'DOWN_PAYMENT',
      FINAL_PAYMENT: 'FINAL_PAYMENT',
    });

    expect(NotificationType).toEqual({
      H_MINUS_1: 'H_MINUS_1',
      DP_REMINDER: 'DP_REMINDER',
      SHOPPING_LIST: 'SHOPPING_LIST',
      WEEKLY_FINANCE_SUMMARY: 'WEEKLY_FINANCE_SUMMARY',
      COMPLAINT_ESCALATION: 'COMPLAINT_ESCALATION',
      GENERAL: 'GENERAL',
    });

    expect(ComplaintStatus).toEqual({
      OPEN: 'OPEN',
      IN_REVIEW: 'IN_REVIEW',
      RESOLVED: 'RESOLVED',
      CLOSED: 'CLOSED',
    });

    expect(ComplaintCategory).toEqual({
      DELIVERY: 'DELIVERY',
      FOOD_QUALITY: 'FOOD_QUALITY',
      PAYMENT: 'PAYMENT',
      GENERAL: 'GENERAL',
    });

    expect(NotificationChannel).toEqual({
      WHATSAPP: 'WHATSAPP',
      IN_APP: 'IN_APP',
      EMAIL: 'EMAIL',
    });

    expect(NotificationStatus).toEqual({
      PENDING: 'PENDING',
      SENT: 'SENT',
      FAILED: 'FAILED',
    });

    expect(ChatAudience).toEqual({
      INTERNAL: 'INTERNAL',
      EXTERNAL: 'EXTERNAL',
    });
  });

  it('contains all 13 required domain models in Prisma ModelName', () => {
    const requiredModels = [
      'User',
      'Customer',
      'Menu',
      'Ingredient',
      'RecipeItem',
      'Order',
      'OrderItem',
      'Invoice',
      'Payment',
      'ChatSession',
      'ChatLog',
      'NotificationLog',
      'Feedback',
      'ComplaintTicket',
    ] as const;

    for (const model of requiredModels) {
      expect(Prisma.ModelName[model]).toBe(model);
    }
  });

  it('verifies Ingredient and RecipeItem conversion structure matching DS-03', () => {
    expect(Prisma.IngredientScalarFieldEnum).toMatchObject({
      baseUnit: 'baseUnit',
      shoppingUnit: 'shoppingUnit',
      conversionFactor: 'conversionFactor',
    });

    expect(Prisma.RecipeItemScalarFieldEnum).toMatchObject({
      menuId: 'menuId',
      ingredientId: 'ingredientId',
      quantityPerPortion: 'quantityPerPortion',
    });
  });

  it('verifies all 9 DS-seeded models contain isSynthetic guardrail flags and Order has customerPhone', () => {
    expect(Prisma.OrderScalarFieldEnum.customerPhone).toBe('customerPhone');
    expect(Prisma.OrderScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.CustomerScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.FeedbackScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.MenuScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.IngredientScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.RecipeItemScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.OrderItemScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.InvoiceScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.PaymentScalarFieldEnum.isSynthetic).toBe('isSynthetic');
  });

  it('verifies NotificationLog has unique idempotencyKey and optional readAt timestamp', () => {
    expect(Prisma.NotificationLogScalarFieldEnum.idempotencyKey).toBe('idempotencyKey');
    expect(Prisma.NotificationLogScalarFieldEnum.readAt).toBe('readAt');
    expect(Prisma.ComplaintTicketScalarFieldEnum).toMatchObject({
      ticketNumber: 'ticketNumber',
      idempotencyKey: 'idempotencyKey',
      needsAttention: 'needsAttention',
      status: 'status',
      notificationLogId: 'notificationLogId',
      isSynthetic: 'isSynthetic',
    });

    const schemaPath = resolve(import.meta.dirname, '../prisma/schema.prisma');
    const schemaContent = readFileSync(schemaPath, 'utf8');
    expect(schemaContent).toContain('idempotencyKey String              @unique');
    expect(schemaContent).toContain('readAt         DateTime?');
  });

  it('verifies Invoice has minDpPercentage, default 60% ratio, and optional dpPaidAt/paidOffAt timestamps', () => {
    expect(Prisma.InvoiceScalarFieldEnum.minDpPercentage).toBe('minDpPercentage');
    expect(Prisma.InvoiceScalarFieldEnum.dpPaidAt).toBe('dpPaidAt');
    expect(Prisma.InvoiceScalarFieldEnum.paidOffAt).toBe('paidOffAt');

    const schemaPath = resolve(import.meta.dirname, '../prisma/schema.prisma');
    const schemaContent = readFileSync(schemaPath, 'utf8');
    expect(schemaContent).toContain('minDpPercentage Decimal       @default(0.60)');
    expect(schemaContent).toContain('dpPaidAt        DateTime?');
    expect(schemaContent).toContain('paidOffAt       DateTime?');
  });

  it('verifies ChatSession and ChatLog dual-audience and WAHA persistence fields (AI-14)', () => {
    expect(Prisma.ChatSessionScalarFieldEnum).toMatchObject({
      audience: 'audience',
      customerId: 'customerId',
      customerPhone: 'customerPhone',
      workflowStateJson: 'workflowStateJson',
    });
    expect(Prisma.ChatLogScalarFieldEnum).toMatchObject({
      intent: 'intent',
      confidence: 'confidence',
      agentId: 'agentId',
      skillsUsed: 'skillsUsed',
      deliveryStatus: 'deliveryStatus',
      inboundMessageId: 'inboundMessageId',
    });

    const schemaPath = resolve(import.meta.dirname, '../prisma/schema.prisma');
    const schemaContent = readFileSync(schemaPath, 'utf8');
    expect(schemaContent).toContain('audience          ChatAudience @default(INTERNAL)');
    expect(schemaContent).toContain('inboundMessageId String?  @unique');
    expect(schemaContent).toContain('@@index([audience, channel, userId])');
    expect(schemaContent).toContain('@@index([audience, channel, whatsappNumber])');
  });
});

describe('packages/db: Password Hashing & Verification Utility', () => {
  it('hashes and verifies passwords synchronously with scrypt and salt', () => {
    const password = 'SuperSecret#2026!';
    const hash = hashPassword(password);

    expect(hash).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(verifyPassword(password, hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('hashes and verifies passwords asynchronously for Express non-blocking auth (FS-03)', async () => {
    const password = 'AsyncSecret#2026!';
    const hash = await hashPasswordAsync(password);

    expect(hash).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(await verifyPasswordAsync(password, hash)).toBe(true);
    expect(await verifyPasswordAsync('WrongPassword', hash)).toBe(false);
  });

  it('enforces maximum password length limit (1024 bytes)', async () => {
    const oversizedPassword = 'a'.repeat(1025);
    expect(() => hashPassword(oversizedPassword)).toThrowError(/exceeds maximum allowed limit/);
    await expect(hashPasswordAsync(oversizedPassword)).rejects.toThrowError(
      /exceeds maximum allowed limit/,
    );
    expect(verifyPassword(oversizedPassword, 'scrypt:abcdef:1234')).toBe(false);
    expect(await verifyPasswordAsync(oversizedPassword, 'scrypt:abcdef:1234')).toBe(false);
  });

  it('handles invalid, malformed, or non-hex hashes safely without throwing', async () => {
    expect(verifyPassword('password', '')).toBe(false);
    expect(verifyPassword('password', 'md5:123:456')).toBe(false);
    expect(verifyPassword('password', 'scrypt:short')).toBe(false);
    expect(verifyPassword('password', 'scrypt::abcdef')).toBe(false);
    expect(verifyPassword('password', 'scrypt:abcdef:')).toBe(false);
    expect(verifyPassword('password', 'scrypt:nonhexsalt:1234')).toBe(false);
    expect(verifyPassword('password', 'scrypt:abcdef:nonhexhash')).toBe(false);

    expect(await verifyPasswordAsync('password', '')).toBe(false);
    expect(await verifyPasswordAsync('password', 'scrypt:nonhexsalt:1234')).toBe(false);
  });
});
