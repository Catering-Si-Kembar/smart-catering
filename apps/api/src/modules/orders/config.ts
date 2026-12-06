import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import { createInternalServerError } from '../../lib/errors.js';

export const DEFAULT_MIN_DP_PERCENTAGE = 0.6;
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

function parseMinDpPercentage(rawValue: string | undefined): number {
  if (rawValue === undefined || rawValue.trim() === '') {
    return DEFAULT_MIN_DP_PERCENTAGE;
  }

  const parsed = Number(rawValue.trim());
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1) {
    throw createInternalServerError();
  }

  return parsed;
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

  let minDpPercentage: number;
  if (overrides?.minDpPercentage !== undefined) {
    if (
      !Number.isFinite(overrides.minDpPercentage) ||
      overrides.minDpPercentage <= 0 ||
      overrides.minDpPercentage > 1
    ) {
      throw createInternalServerError();
    }
    minDpPercentage = overrides.minDpPercentage;
  } else {
    minDpPercentage = parseMinDpPercentage(env['FINANCE_MIN_DP_PERCENTAGE']);
  }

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
