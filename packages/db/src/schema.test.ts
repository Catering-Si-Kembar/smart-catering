import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  resolveDatabaseUrl,
  hashPassword,
  verifyPassword,
  Prisma,
  Role,
  OrderStatus,
  PaymentStatus,
  PaymentType,
} from './index.js';

describe('packages/db: Database URL resolution', () => {
  it('throws when DATABASE_URL is missing or empty', () => {
    expect(() => resolveDatabaseUrl(undefined)).toThrowError(/DATABASE_URL is required/);
    expect(() => resolveDatabaseUrl('')).toThrowError(/DATABASE_URL is required/);
    expect(() => resolveDatabaseUrl('   ')).toThrowError(/DATABASE_URL is required/);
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

  it('verifies Order and Feedback contain isSynthetic guardrail flag', () => {
    expect(Prisma.OrderScalarFieldEnum.isSynthetic).toBe('isSynthetic');
    expect(Prisma.FeedbackScalarFieldEnum.isSynthetic).toBe('isSynthetic');
  });

  it('verifies NotificationLog has unique idempotencyKey for worker deduplication', () => {
    expect(Prisma.NotificationLogScalarFieldEnum.idempotencyKey).toBe('idempotencyKey');

    const schemaPath = resolve(import.meta.dirname, '../prisma/schema.prisma');
    const schemaContent = readFileSync(schemaPath, 'utf8');
    expect(schemaContent).toContain('idempotencyKey String    @unique');
  });

  it('verifies Invoice has minDpPercentage and default 60% ratio', () => {
    expect(Prisma.InvoiceScalarFieldEnum.minDpPercentage).toBe('minDpPercentage');

    const schemaPath = resolve(import.meta.dirname, '../prisma/schema.prisma');
    const schemaContent = readFileSync(schemaPath, 'utf8');
    expect(schemaContent).toContain('minDpPercentage Decimal       @default(0.60)');
  });
});

describe('packages/db: Password Hashing & Verification Utility', () => {
  it('hashes passwords securely with scrypt and salt', () => {
    const password = 'SuperSecret#2026!';
    const hash = hashPassword(password);

    expect(hash).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(verifyPassword(password, hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('handles invalid or malformed hashes safely without throwing', () => {
    expect(verifyPassword('password', '')).toBe(false);
    expect(verifyPassword('password', 'md5:123:456')).toBe(false);
    expect(verifyPassword('password', 'scrypt:short')).toBe(false);
    expect(verifyPassword('password', 'scrypt::abcdef')).toBe(false);
    expect(verifyPassword('password', 'scrypt:abcdef:')).toBe(false);
    expect(verifyPassword('password', 'scrypt:abcdef:1234')).toBe(false);
  });
});
