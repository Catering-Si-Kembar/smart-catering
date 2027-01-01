import type {
  AnalyticsOverviewDto,
  AnalyticsSentimentGroupDto,
  AnalyticsTopMenuDto,
  TrendGranularity,
} from './api/analytics';
import { formatRupiah } from './formatters';

export type TrendChartMetric = 'revenue' | 'portions' | 'orders';
export type MenuShareMetric = 'portions' | 'revenue';

export interface DonutSegmentInput {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly color: string;
  readonly formattedValue: string;
  readonly subLabel?: string;
}

export interface ComputedDonutSlice extends DonutSegmentInput {
  readonly percentage: number;
  readonly startAngle: number;
  readonly endAngle: number;
  readonly isFullCircle: boolean;
}

/**
 * Cohesive culinary & operational palette aligned with Catering Si Kembar's
 * warm paper + maroon brand identity. Adjacent slices keep >= 3:1 contrast
 * and are separated by crisp white dividers.
 */
export const MENU_CHART_PALETTE = [
  '#991b1b', // Brand Maroon
  '#c2410c', // Roasted Terracotta
  '#ca8a04', // Turmeric Gold
  '#15803d', // Pandan Emerald
  '#334155', // Deep Slate
  '#78716c', // Warm Stone (Lainnya)
] as const;

export const PAYMENT_CHART_COLORS = {
  paid: '#15803d',
  partial: '#d97706',
  unpaid: '#991b1b',
} as const;

export const SENTIMENT_CHART_COLORS = {
  positive: '#15803d',
  negative: '#b91c1c',
} as const;

const SHORT_MONTH_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
});

const LONG_MONTH_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const SHORT_DAY_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
});

const LONG_DAY_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatShortMonthId(
  period: string,
  granularity: TrendGranularity = 'month',
): string {
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(period);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    return SHORT_MONTH_FORMATTER.format(new Date(Date.UTC(year, month - 1, 1)));
  }
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(period);
  if (!dayMatch) return period;
  const date = new Date(`${period}T00:00:00.000Z`);
  const label = SHORT_DAY_FORMATTER.format(date);
  return granularity === 'week' ? `Mg ${label}` : label;
}

export function formatLongMonthId(period: string, granularity: TrendGranularity = 'month'): string {
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(period);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    return LONG_MONTH_FORMATTER.format(new Date(Date.UTC(year, month - 1, 1)));
  }
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(period);
  if (!dayMatch) return period;
  const date = new Date(`${period}T00:00:00.000Z`);
  const label = LONG_DAY_FORMATTER.format(date);
  return granularity === 'week' ? `Minggu, ${label}` : label;
}

/**
 * Computes clean, human-readable Y-axis ticks from 0 up to a rounded ceiling.
 */
export function computeNiceAxisTicks(maxValue: number, intervals = 4): readonly number[] {
  const safeIntervals = Math.max(2, Math.floor(intervals));
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return Array.from({ length: safeIntervals + 1 }, (_, i) => i);
  }

  const rawStep = maxValue / safeIntervals;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;

  let niceNormalized: number;
  if (normalized <= 1) {
    niceNormalized = 1;
  } else if (normalized <= 2) {
    niceNormalized = 2;
  } else if (normalized <= 2.5) {
    niceNormalized = 2.5;
  } else if (normalized <= 5) {
    niceNormalized = 5;
  } else {
    niceNormalized = 10;
  }

  const step = niceNormalized * magnitude;
  const ticks: number[] = [];
  for (let i = 0; i <= safeIntervals; i += 1) {
    ticks.push(Math.round(step * i * 1000) / 1000);
  }
  return ticks;
}

export function formatCompactAxisValue(value: number, metric: TrendChartMetric): string {
  if (!Number.isFinite(value)) return '0';
  if (metric === 'revenue') {
    const abs = Math.abs(value);
    if (abs >= 1_000_000_000) {
      return `Rp${(value / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })}M`;
    }
    if (abs >= 1_000_000) {
      return `Rp${(value / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })}jt`;
    }
    if (abs >= 1_000) {
      return `Rp${(value / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 })}rb`;
    }
    return `Rp${Math.round(value).toLocaleString('id-ID')}`;
  }

  if (Math.abs(value) >= 1_000) {
    return `${(value / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })}rb`;
  }
  return Math.round(value).toLocaleString('id-ID');
}

export function formatMetricDetailValue(value: number, metric: TrendChartMetric): string {
  if (metric === 'revenue') return formatRupiah(value);
  if (metric === 'portions') return `${value.toLocaleString('id-ID')} box`;
  return `${value.toLocaleString('id-ID')} pesanan`;
}

/**
 * Converts positive data segments into normalized donut slices with start/end
 * angles in degrees (0 deg at 12 o'clock, sweeping clockwise).
 */
export function buildDonutSlices(
  segments: readonly DonutSegmentInput[],
): readonly ComputedDonutSlice[] {
  const positiveSegments = segments.filter((seg) => Number.isFinite(seg.value) && seg.value > 0);
  const total = positiveSegments.reduce((sum, seg) => sum + seg.value, 0);
  if (total <= 0) {
    return [];
  }

  let currentAngle = 0;
  return positiveSegments.map((seg, idx) => {
    const ratio = seg.value / total;
    const sweep = idx === positiveSegments.length - 1 ? 360 - currentAngle : ratio * 360;
    const startAngle = currentAngle;
    const endAngle = currentAngle + sweep;
    currentAngle = endAngle;
    return {
      ...seg,
      percentage: ratio * 100,
      startAngle,
      endAngle,
      isFullCircle: positiveSegments.length === 1 || sweep >= 359.99,
    };
  });
}

function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleInDegrees: number,
): { readonly x: number; readonly y: number } {
  const radians = ((angleInDegrees - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians),
  };
}

/**
 * Builds an SVG donut ring arc path between startAngle and endAngle (degrees).
 */
export function describeDonutArcPath(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number,
): string {
  const outerStart = polarToCartesian(cx, cy, outerRadius, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerRadius, endAngle);
  const innerEnd = polarToCartesian(cx, cy, innerRadius, endAngle);
  const innerStart = polarToCartesian(cx, cy, innerRadius, startAngle);
  const largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArcFlag} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function buildPaymentStatusSegments(
  payment: AnalyticsOverviewDto['kpis']['payment'],
): readonly DonutSegmentInput[] {
  return [
    {
      id: 'paid',
      label: 'Lunas 100%',
      value: payment.paidOrders,
      color: PAYMENT_CHART_COLORS.paid,
      formattedValue: `${payment.paidOrders.toLocaleString('id-ID')} pesanan`,
    },
    {
      id: 'partial',
      label: 'DP Masuk',
      value: payment.partiallyPaidOrders,
      color: PAYMENT_CHART_COLORS.partial,
      formattedValue: `${payment.partiallyPaidOrders.toLocaleString('id-ID')} pesanan`,
    },
    {
      id: 'unpaid',
      label: 'Belum Bayar',
      value: payment.unpaidOrders,
      color: PAYMENT_CHART_COLORS.unpaid,
      formattedValue: `${payment.unpaidOrders.toLocaleString('id-ID')} pesanan`,
    },
  ];
}

export function buildMenuShareSegments(
  topMenus: readonly AnalyticsTopMenuDto[],
  totals: { readonly totalPortions: number; readonly totalRevenue: number },
  metric: MenuShareMetric,
): readonly DonutSegmentInput[] {
  const sorted = [...topMenus].sort((a, b) =>
    metric === 'revenue' ? b.revenue - a.revenue : b.portions - a.portions,
  );
  const topFive = sorted.slice(0, 5);
  const segments: DonutSegmentInput[] = topFive.map((menu, index) => {
    const val = metric === 'revenue' ? menu.revenue : menu.portions;
    return {
      id: menu.menuId,
      label: menu.menuName,
      value: val,
      color: MENU_CHART_PALETTE[index % (MENU_CHART_PALETTE.length - 1)] ?? MENU_CHART_PALETTE[0],
      formattedValue:
        metric === 'revenue'
          ? formatRupiah(menu.revenue)
          : `${menu.portions.toLocaleString('id-ID')} box`,
      subLabel:
        metric === 'revenue'
          ? `${menu.portions.toLocaleString('id-ID')} box`
          : formatRupiah(menu.revenue),
    };
  });

  const topSum = segments.reduce((sum, item) => sum + item.value, 0);
  const overallTotal = metric === 'revenue' ? totals.totalRevenue : totals.totalPortions;
  const remainder = Math.max(0, overallTotal - topSum);

  if (remainder > 0 && segments.length > 0) {
    segments.push({
      id: 'other-menus',
      label: 'Menu Lainnya',
      value: remainder,
      color: MENU_CHART_PALETTE[5],
      formattedValue:
        metric === 'revenue' ? formatRupiah(remainder) : `${remainder.toLocaleString('id-ID')} box`,
    });
  }

  return segments;
}

export function buildSentimentSegments(
  group: AnalyticsSentimentGroupDto,
): readonly DonutSegmentInput[] {
  return [
    {
      id: 'positive',
      label: 'Ulasan Positif',
      value: group.positive,
      color: SENTIMENT_CHART_COLORS.positive,
      formattedValue: `${group.positive.toLocaleString('id-ID')} ulasan`,
    },
    {
      id: 'negative',
      label: 'Ulasan Negatif',
      value: group.negative,
      color: SENTIMENT_CHART_COLORS.negative,
      formattedValue: `${group.negative.toLocaleString('id-ID')} ulasan`,
    },
  ];
}
