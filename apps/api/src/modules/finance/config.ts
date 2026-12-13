import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import type { FinanceConfig } from './types.js';

export const DEFAULT_MIN_DP_PERCENTAGE = 0.6;
export const DEFAULT_BUSINESS_NAME = 'Catering Si Kembar';
export const DEFAULT_BUSINESS_ADDRESS = 'Yogyakarta, Indonesia';
export const DEFAULT_BUSINESS_PHONE = '[Menunggu Konfirmasi PIC]';
export const DEFAULT_BANK_ACCOUNT_INFO =
  'Transfer Bank: [Menunggu Konfirmasi PIC - Nomor & Nama Rekening Resmi]';
export const DEFAULT_PAYMENT_TERMS =
  'Pesanan dikonfirmasi setelah Uang Muka (DP) memenuhi ketentuan minimum. Pelunasan dilakukan sesuai kesepakatan sebelum pengantaran.';

function parseMinDpPercentage(raw: string | undefined): number {
  if (raw === undefined || raw.trim().length === 0) {
    return DEFAULT_MIN_DP_PERCENTAGE;
  }
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1) {
    return DEFAULT_MIN_DP_PERCENTAGE;
  }
  return Math.round(parsed * 100) / 100;
}

function parseBooleanFlag(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw.trim().length === 0) {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') {
    return true;
  }
  if (normalized === 'false' || normalized === '0') {
    return false;
  }
  return defaultValue;
}

function readNonBlankString(raw: string | undefined, fallback: string): string {
  if (raw === undefined || raw.trim().length === 0) {
    return fallback;
  }
  return raw.trim();
}

export function resolveFinanceConfig(
  envOverride?: RuntimeEnvironment,
  overrides?: Partial<FinanceConfig>,
): FinanceConfig {
  const env = envOverride ?? process.env;

  return Object.freeze({
    defaultMinDpPercentage:
      overrides?.defaultMinDpPercentage ?? parseMinDpPercentage(env['FINANCE_MIN_DP_PERCENTAGE']),
    allowAdminDpOverride:
      overrides?.allowAdminDpOverride ??
      parseBooleanFlag(env['FINANCE_ALLOW_ADMIN_DP_OVERRIDE'], false),
    businessName:
      overrides?.businessName ??
      readNonBlankString(env['FINANCE_BUSINESS_NAME'], DEFAULT_BUSINESS_NAME),
    businessAddress:
      overrides?.businessAddress ??
      readNonBlankString(env['FINANCE_BUSINESS_ADDRESS'], DEFAULT_BUSINESS_ADDRESS),
    businessPhone:
      overrides?.businessPhone ??
      readNonBlankString(env['FINANCE_BUSINESS_PHONE'], DEFAULT_BUSINESS_PHONE),
    bankAccountInfo:
      overrides?.bankAccountInfo ??
      readNonBlankString(env['FINANCE_BANK_ACCOUNT_INFO'], DEFAULT_BANK_ACCOUNT_INFO),
    paymentTerms:
      overrides?.paymentTerms ??
      readNonBlankString(env['FINANCE_PAYMENT_TERMS'], DEFAULT_PAYMENT_TERMS),
  });
}

/**
 * Exact integer Rupiah minimum DP calculation using basis points to eliminate
 * IEEE 754 floating-point rounding drift (e.g. 0.60 * totalAmount).
 */
export function calculateMinDpAmount(totalAmount: number, minDpPercentage: number): number {
  const basisPoints = Math.round(minDpPercentage * 10_000);
  return Math.ceil((totalAmount * basisPoints) / 10_000);
}
