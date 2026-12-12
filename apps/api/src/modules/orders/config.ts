import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import { createInternalServerError } from '../../lib/errors.js';

export const DEFAULT_MIN_DP_PERCENTAGE = 0.5;
export const DEFAULT_ALLOW_ADMIN_CONFIRM_WITHOUT_DP = false;

const BASIS_POINTS_SCALE = 10_000;

export type OrdersConfig = Readonly<{
  minDpPercentage: number;
  allowAdminConfirmWithoutDp: boolean;
}>;

export type OrdersConfigOverrides = Readonly<{
  minDpPercentage?: number | undefined;
  allowAdminConfirmWithoutDp?: boolean | undefined;
}>;

function normalizeMinDpPercentage(value: number): number {
  if (!Number.isFinite(value) || value <= 0 || value > 1) {
    throw createInternalServerError();
  }
  const rounded = Math.round(value * 100) / 100;
  if (rounded <= 0 || rounded > 1) {
    throw createInternalServerError();
  }
  return rounded;
}

function parseMinDpPercentage(rawValue: string | undefined): number {
  if (rawValue === undefined || rawValue.trim() === '') {
    return DEFAULT_MIN_DP_PERCENTAGE;
  }

  return normalizeMinDpPercentage(Number(rawValue.trim()));
}

function parseAllowAdminConfirmWithoutDp(rawValue: string | undefined): boolean {
  if (rawValue === undefined || rawValue.trim() === '') {
    return DEFAULT_ALLOW_ADMIN_CONFIRM_WITHOUT_DP;
  }

  const normalized = rawValue.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }

  throw createInternalServerError();
}

export function resolveOrdersConfig(
  envOverride?: RuntimeEnvironment,
  overrides?: OrdersConfigOverrides,
): OrdersConfig {
  const env = envOverride ?? process.env;

  const minDpPercentage =
    overrides?.minDpPercentage !== undefined
      ? normalizeMinDpPercentage(overrides.minDpPercentage)
      : parseMinDpPercentage(env['FINANCE_MIN_DP_PERCENTAGE']);

  const allowAdminConfirmWithoutDp =
    overrides?.allowAdminConfirmWithoutDp !== undefined
      ? overrides.allowAdminConfirmWithoutDp
      : parseAllowAdminConfirmWithoutDp(env['ORDERS_ALLOW_ADMIN_CONFIRM_WITHOUT_DP']);

  return Object.freeze({
    minDpPercentage,
    allowAdminConfirmWithoutDp,
  });
}

export function calculateMinDpAmount(
  totalAmount: number,
  minDpPercentage: number = DEFAULT_MIN_DP_PERCENTAGE,
): number {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    return 0;
  }
  const basisPoints = Math.round(minDpPercentage * BASIS_POINTS_SCALE);
  return Math.ceil((totalAmount * basisPoints) / BASIS_POINTS_SCALE);
}
