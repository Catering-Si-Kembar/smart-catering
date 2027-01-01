import { describe, expect, it } from 'vitest';
import {
  buildDonutSlices,
  buildMenuShareSegments,
  buildPaymentStatusSegments,
  buildSentimentSegments,
  computeNiceAxisTicks,
  describeDonutArcPath,
  formatCompactAxisValue,
  formatLongMonthId,
  formatShortMonthId,
} from './analytics-charts';

describe('analytics-charts utilities', () => {
  it('computes clean human-readable axis ticks for revenue and portions', () => {
    const revTicks = computeNiceAxisTicks(8_400_000, 4);
    expect(revTicks[0]).toBe(0);
    expect(revTicks[revTicks.length - 1]).toBeGreaterThanOrEqual(8_400_000);
    expect(revTicks).toEqual([0, 2_500_000, 5_000_000, 7_500_000, 10_000_000]);

    const emptyTicks = computeNiceAxisTicks(0, 4);
    expect(emptyTicks).toEqual([0, 1, 2, 3, 4]);
  });

  it('formats compact axis values for Indonesian currency and counts', () => {
    expect(formatCompactAxisValue(5_000_000, 'revenue')).toBe('Rp5jt');
    expect(formatCompactAxisValue(250_000, 'revenue')).toBe('Rp250rb');
    expect(formatCompactAxisValue(1_200, 'portions')).toBe('1,2rb');
    expect(formatCompactAxisValue(42, 'orders')).toBe('42');
  });

  it('formats monthly, daily, and weekly trend period labels', () => {
    expect(formatShortMonthId('2026-12')).toBe('Des 26');
    expect(formatShortMonthId('2026-12-14', 'day')).toBe('14 Des');
    expect(formatShortMonthId('2026-12-14', 'week')).toBe('Mg 14 Des');
    expect(formatLongMonthId('2026-12')).toBe('Desember 2026');
    expect(formatLongMonthId('2026-12-14', 'day')).toBe('14 Desember 2026');
    expect(formatLongMonthId('2026-12-14', 'week')).toBe('Minggu, 14 Desember 2026');
  });

  it('builds normalized donut slices covering full 360 degrees', () => {
    const slices = buildDonutSlices([
      { id: 'a', label: 'Lunas', value: 12, color: '#15803d', formattedValue: '12' },
      { id: 'b', label: 'DP', value: 5, color: '#d97706', formattedValue: '5' },
      { id: 'c', label: 'Belum', value: 3, color: '#991b1b', formattedValue: '3' },
    ]);

    expect(slices).toHaveLength(3);
    expect(slices[0]?.startAngle).toBe(0);
    expect(slices[slices.length - 1]?.endAngle).toBe(360);
    expect(slices[0]?.percentage).toBeCloseTo(60, 5);
    expect(slices[0]?.isFullCircle).toBe(false);

    const path = describeDonutArcPath(100, 100, 80, 50, slices[0]!.startAngle, slices[0]!.endAngle);
    expect(path.startsWith('M ')).toBe(true);
    expect(path.endsWith('Z')).toBe(true);
  });

  it('handles empty and single-slice donut inputs cleanly', () => {
    expect(
      buildDonutSlices([
        { id: 'zero', label: 'Zero', value: 0, color: '#000', formattedValue: '0' },
      ]),
    ).toEqual([]);

    const single = buildDonutSlices([
      { id: 'only', label: 'Lunas', value: 7, color: '#15803d', formattedValue: '7' },
      { id: 'empty', label: 'Belum', value: 0, color: '#991b1b', formattedValue: '0' },
    ]);
    expect(single).toHaveLength(1);
    expect(single[0]?.isFullCircle).toBe(true);
    expect(single[0]?.percentage).toBe(100);
  });

  it('appends Menu Lainnya when top menus sum is less than total', () => {
    const segments = buildMenuShareSegments(
      [
        { menuId: 'm1', menuName: 'Ayam Lengkuas', orderCount: 5, portions: 300, revenue: 7500000 },
        { menuId: 'm2', menuName: 'Rendang Sapi', orderCount: 3, portions: 200, revenue: 7000000 },
      ],
      { totalPortions: 650, totalRevenue: 17000000 },
      'portions',
    );

    expect(segments).toHaveLength(3);
    expect(segments[2]?.label).toBe('Menu Lainnya');
    expect(segments[2]?.value).toBe(150);
  });

  it('maps payment status and sentiment groups into real chart segments', () => {
    const paymentSegs = buildPaymentStatusSegments({
      paidOrders: 10,
      partiallyPaidOrders: 4,
      unpaidOrders: 2,
      paidOrderRate: 62.5,
      receivableOrderRate: 37.5,
      outstandingReceivables: 2_500_000,
      collectionRate: 80,
      onTimeFinalPayment: { onTime: 8, withDueDate: 10, rate: 80 },
    });
    expect(paymentSegs.map((s) => s.value)).toEqual([10, 4, 2]);

    const sentimentSegs = buildSentimentSegments({
      total: 18,
      positive: 15,
      negative: 3,
      positiveRate: 83.3,
      negativeRate: 16.7,
    });
    expect(sentimentSegs.map((s) => s.value)).toEqual([15, 3]);
  });
});
