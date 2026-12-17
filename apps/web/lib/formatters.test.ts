import { describe, expect, it } from 'vitest';
import {
  ORDER_STATUS_META,
  ORDER_TRANSITION_ACTIONS,
  PAYMENT_STATUS_META,
  addDaysToDateOnly,
  buildWibIsoDateTime,
  calculateMinimumDp,
  extractWibDateOnly,
  formatDateOnlyWib,
  formatEventTimeWib,
  formatQuantity,
  formatRupiah,
  formatTanggalIndonesia,
  formatTanggalWaktuIndonesia,
  getPaymentMethodLabel,
} from './formatters';

describe('formatters utilities', () => {
  it('formats rupiah values and handles negative or non-finite inputs', () => {
    expect(formatRupiah(2_500_000)).toBe('Rp 2.500.000');
    expect(formatRupiah(0)).toBe('Rp 0');
    expect(formatRupiah(-100)).toBe('Rp 0');
    expect(formatRupiah(Number.NaN)).toBe('Rp 0');
  });

  it('formats integer and decimal quantities cleanly in Indonesian locale', () => {
    expect(formatQuantity(15)).toBe('15');
    expect(formatQuantity(15_000)).toBe('15.000');
    expect(formatQuantity(12.5)).toBe('12,5');
    expect(formatQuantity(Number.POSITIVE_INFINITY)).toBe('0');
  });

  it('calculates minimum DP accurately and guards non-positive values', () => {
    expect(calculateMinimumDp(2_500_000)).toBe(1_500_000);
    expect(calculateMinimumDp(1_000_000, 0.5)).toBe(500_000);
    expect(calculateMinimumDp(0)).toBe(0);
    expect(calculateMinimumDp(100_000, 0)).toBe(0);
    expect(calculateMinimumDp(Number.NaN)).toBe(0);
  });

  it('handles WIB date formatting, day arithmetic, and ISO datetime building', () => {
    const utcDate = new Date('2026-12-15T17:30:00.000Z'); // 2026-12-16 00:30 WIB
    expect(formatDateOnlyWib(utcDate)).toBe('2026-12-16');
    expect(addDaysToDateOnly('2026-12-15', 6)).toBe('2026-12-21');
    expect(addDaysToDateOnly('invalid', 3)).toBe('invalid');

    expect(extractWibDateOnly('2026-12-15')).toBe('2026-12-15');
    expect(extractWibDateOnly('2026-12-15T17:30:00.000Z')).toBe('2026-12-16');
    expect(extractWibDateOnly('not-a-date')).toBe('');

    expect(buildWibIsoDateTime('2026-12-15', '10:30')).toBe('2026-12-15T10:30:00+07:00');
    expect(buildWibIsoDateTime('invalid', '10:30')).toBe('');
    expect(buildWibIsoDateTime('2026-12-15', '99:99')).toBe('');
  });

  it('formats Indonesian dates, timestamps, and WIB event times', () => {
    expect(formatTanggalIndonesia('2026-12-15')).toBe('Selasa, 15 Des 2026');
    expect(formatTanggalIndonesia('2026-12-15T03:00:00.000Z')).toBe('Selasa, 15 Des 2026');
    expect(formatTanggalIndonesia('')).toBe('-');
    expect(formatTanggalIndonesia('not-a-date')).toBe('not-a-date');

    expect(formatTanggalWaktuIndonesia('2026-12-15T03:30:00.000Z')).toContain('WIB');
    expect(formatTanggalWaktuIndonesia('invalid')).toBe('-');

    expect(formatEventTimeWib('10:00')).toBe('10:00 WIB');
    expect(formatEventTimeWib('10:00 WIB')).toBe('10:00 WIB');
    expect(formatEventTimeWib('   ')).toBe('-');
  });

  it('maps payment methods, order statuses, and valid state transitions', () => {
    expect(getPaymentMethodLabel('TRANSFER_BCA')).toBe('Transfer Bank BCA');
    expect(getPaymentMethodLabel('CASH')).toBe('Tunai (Cash)');
    expect(getPaymentMethodLabel('CUSTOM_BANK')).toBe('CUSTOM BANK');

    expect(ORDER_STATUS_META.DRAFT.label).toBe('Menunggu DP');
    expect(PAYMENT_STATUS_META.PAID.label).toBe('Lunas 100%');

    expect(ORDER_TRANSITION_ACTIONS.DRAFT.map((a) => a.nextStatus)).toEqual([
      'CONFIRMED',
      'CANCELLED',
    ]);
    expect(ORDER_TRANSITION_ACTIONS.DELIVERED).toEqual([]);
    expect(ORDER_TRANSITION_ACTIONS.CANCELLED).toEqual([]);
  });
});
