'use client';

import * as React from 'react';
import type { AnalyticsOverviewDto, TrendGranularity } from '@/lib/api/analytics';
import {
  buildDonutSlices,
  computeNiceAxisTicks,
  describeDonutArcPath,
  formatCompactAxisValue,
  formatLongMonthId,
  formatMetricDetailValue,
  formatShortMonthId,
  type DonutSegmentInput,
  type TrendChartMetric,
} from '@/lib/analytics-charts';
import { formatRupiah } from '@/lib/formatters';
import { cn } from '@/lib/utils';

type TrendPoint = AnalyticsOverviewDto['trend'][number];

const TREND_METRIC_OPTIONS: readonly { readonly id: TrendChartMetric; readonly label: string }[] = [
  { id: 'revenue', label: 'Omzet' },
  { id: 'portions', label: 'Porsi' },
  { id: 'orders', label: 'Pesanan' },
];

export function MonthlyTrendChart(props: {
  readonly trend: readonly TrendPoint[];
  readonly periodLabel: string;
  readonly granularity?: TrendGranularity;
  readonly onEnableSyntheticFallback?: () => void;
}) {
  const [metric, setMetric] = React.useState<TrendChartMetric>('revenue');
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);

  const granularity = props.granularity ?? 'month';
  const granularityLabel =
    granularity === 'day' ? 'harian' : granularity === 'week' ? 'mingguan' : 'bulanan';
  const points = props.trend;
  const activeIndex =
    hoveredIndex !== null && hoveredIndex < points.length
      ? hoveredIndex
      : points.length > 0
        ? points.length - 1
        : null;
  const activePoint = activeIndex !== null ? (points[activeIndex] ?? null) : null;

  const getMetricValue = (point: TrendPoint): number => {
    if (metric === 'revenue') return point.revenue;
    if (metric === 'portions') return point.portions;
    return point.orders;
  };

  if (points.length === 0) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-[#dfd8cc] bg-[#faf9f7] px-5 py-8 text-center">
        <p className="text-sm font-semibold text-[#1c1917]">
          Belum ada data tren {granularityLabel} pada {props.periodLabel}
        </p>
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#635a4f]">
          Grafik batang dan garis tren akan muncul otomatis setelah ada pesanan dalam rentang
          tanggal terpilih.
        </p>
        {props.onEnableSyntheticFallback ? (
          <button
            type="button"
            onClick={props.onEnableSyntheticFallback}
            className="mt-4 inline-flex min-h-[40px] cursor-pointer items-center rounded-xl border border-[#991b1b]/30 bg-white px-4 text-xs font-semibold text-[#991b1b] transition-colors hover:bg-[#fef2f2]"
          >
            Tampilkan Semua Periode + Data Simulasi
          </button>
        ) : null}
      </div>
    );
  }

  const values = points.map(getMetricValue);
  const maxVal = Math.max(1, ...values);
  const ticks = computeNiceAxisTicks(maxVal, 4);
  const yMax = Math.max(1, ticks[ticks.length - 1] ?? maxVal);

  // Responsive SVG coordinate space
  const chartHeight = 236;
  const padTop = 18;
  const padRight = 18;
  const padBottom = 34;
  const padLeft = 58;
  const minSlotWidth = points.length > 7 ? 68 : 76;
  const chartWidth = Math.max(460, padLeft + padRight + points.length * minSlotWidth);
  const plotWidth = chartWidth - padLeft - padRight;
  const plotHeight = chartHeight - padTop - padBottom;
  const slotWidth = plotWidth / points.length;
  const barWidth = Math.min(40, Math.max(18, slotWidth * 0.48));

  const coords = points.map((point, index) => {
    const val = getMetricValue(point);
    const ratio = Math.max(0, Math.min(1, val / yMax));
    const cx = padLeft + slotWidth * index + slotWidth / 2;
    const barHeight = Math.max(val > 0 ? 4 : 0, ratio * plotHeight);
    const y = padTop + plotHeight - barHeight;
    return { point, val, cx, y, barHeight };
  });

  const linePath =
    coords.length >= 2
      ? coords
          .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.cx.toFixed(1)} ${c.y.toFixed(1)}`)
          .join(' ')
      : null;

  const areaPath =
    coords.length >= 2
      ? [
          `M ${coords[0]!.cx.toFixed(1)} ${(padTop + plotHeight).toFixed(1)}`,
          ...coords.map((c) => `L ${c.cx.toFixed(1)} ${c.y.toFixed(1)}`),
          `L ${coords[coords.length - 1]!.cx.toFixed(1)} ${(padTop + plotHeight).toFixed(1)}`,
          'Z',
        ].join(' ')
      : null;

  return (
    <div className="space-y-4">
      {/* Top Controls + Active Point Detail Strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Pilih metrik grafik tren"
          className="inline-flex w-fit items-center gap-1 rounded-xl border border-[#e5e0d8] bg-[#faf9f7] p-1"
        >
          {TREND_METRIC_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={metric === option.id}
              onClick={() => setMetric(option.id)}
              className={cn(
                'min-h-[34px] cursor-pointer rounded-lg px-3 text-xs font-semibold transition-colors',
                metric === option.id
                  ? 'bg-[#991b1b] text-white shadow-xs'
                  : 'text-[#57534e] hover:bg-white hover:text-[#1c1917]',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        {activePoint ? (
          <div
            aria-live="polite"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[#ece7df] bg-[#faf9f7] px-3 py-1.5 text-xs"
          >
            <span className="font-bold text-[#1c1917]">
              {formatLongMonthId(activePoint.period, granularity)}
            </span>
            <span className="font-bold tabular-nums text-[#991b1b]">
              {formatRupiah(activePoint.revenue)}
            </span>
            <span className="tabular-nums text-[#57534e]">
              {activePoint.orders.toLocaleString('id-ID')} pesanan ·{' '}
              {activePoint.portions.toLocaleString('id-ID')} box
            </span>
          </div>
        ) : null}
      </div>

      {/* Responsive SVG Combo Chart (Bars + Trend Line) */}
      <div className="overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          role="img"
          aria-label={`Grafik tren ${metric === 'revenue' ? 'omzet' : metric === 'portions' ? 'porsi' : 'jumlah pesanan'} ${granularityLabel}`}
          className="h-[236px] w-full min-w-[420px] select-none"
        >
          <defs>
            <linearGradient id="scTrendBarGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#991b1b" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#b91c1c" stopOpacity="0.62" />
            </linearGradient>
            <linearGradient id="scTrendBarActiveGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#751215" stopOpacity="1" />
              <stop offset="100%" stopColor="#991b1b" stopOpacity="0.82" />
            </linearGradient>
            <linearGradient id="scTrendAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ca8a04" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#ca8a04" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Horizontal Y-Axis Gridlines & Labels */}
          {ticks.map((tick) => {
            const y = padTop + plotHeight - (tick / yMax) * plotHeight;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  stroke={tick === 0 ? '#d6d3cd' : '#ece7df'}
                  strokeWidth={tick === 0 ? 1.25 : 1}
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#78716c] text-[10.5px] font-medium tabular-nums"
                >
                  {formatCompactAxisValue(tick, metric)}
                </text>
              </g>
            );
          })}

          {/* Subtle Area Under Trend Line */}
          {areaPath ? <path d={areaPath} fill="url(#scTrendAreaGrad)" /> : null}

          {/* Bars */}
          {coords.map((item, idx) => {
            const isActive = idx === activeIndex;
            const barX = item.cx - barWidth / 2;
            return (
              <g
                key={item.point.period}
                tabIndex={0}
                role="button"
                aria-label={`${formatLongMonthId(item.point.period, granularity)}: ${formatMetricDetailValue(item.val, metric)}`}
                onMouseEnter={() => setHoveredIndex(idx)}
                onFocus={() => setHoveredIndex(idx)}
                onClick={() => setHoveredIndex(idx)}
                className="cursor-pointer outline-none"
              >
                {/* Invisible full-column hit zone for effortless hover */}
                <rect
                  x={padLeft + slotWidth * idx}
                  y={padTop}
                  width={slotWidth}
                  height={plotHeight + padBottom}
                  fill={isActive ? 'rgba(153, 27, 27, 0.04)' : 'transparent'}
                  rx={8}
                />

                {/* Value bar */}
                <rect
                  x={barX}
                  y={item.y}
                  width={barWidth}
                  height={item.barHeight}
                  rx={6}
                  fill={isActive ? 'url(#scTrendBarActiveGrad)' : 'url(#scTrendBarGrad)'}
                  className="transition-all duration-150"
                />

                {/* Compact value tag above active bar */}
                {isActive ? (
                  <text
                    x={item.cx}
                    y={Math.max(12, item.y - 7)}
                    textAnchor="middle"
                    className="fill-[#751215] text-[10.5px] font-bold tabular-nums"
                  >
                    {formatCompactAxisValue(item.val, metric)}
                  </text>
                ) : null}

                {/* X-axis short month label */}
                <text
                  x={item.cx}
                  y={chartHeight - 10}
                  textAnchor="middle"
                  className={cn(
                    'text-[11px] transition-colors',
                    isActive ? 'fill-[#1c1917] font-bold' : 'fill-[#78716c] font-medium',
                  )}
                >
                  {formatShortMonthId(item.point.period, granularity)}
                </text>
              </g>
            );
          })}

          {/* Trend Polyline Overlay */}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="#ca8a04"
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-none"
            />
          ) : null}

          {/* Trend Line Nodes */}
          {coords.map((item, idx) => {
            const isActive = idx === activeIndex;
            return (
              <circle
                key={`node-${item.point.period}`}
                cx={item.cx}
                cy={item.y}
                r={isActive ? 4.8 : 3.2}
                fill={isActive ? '#ca8a04' : '#ffffff'}
                stroke={isActive ? '#ffffff' : '#ca8a04'}
                strokeWidth={2}
                className="pointer-events-none transition-all duration-150"
              />
            );
          })}
        </svg>
      </div>

      {/* Subtle Chart Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium text-[#635a4f]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-[#991b1b]" aria-hidden="true" />
          <span>
            {metric === 'revenue'
              ? `Omzet ${granularityLabel}`
              : metric === 'portions'
                ? 'Volume porsi (box)'
                : 'Jumlah pesanan'}
          </span>
        </span>
        {points.length >= 2 ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-[#ca8a04]" aria-hidden="true" />
            <span>
              Arah tren{' '}
              {granularity === 'day'
                ? 'antarhari'
                : granularity === 'week'
                  ? 'antarpekan'
                  : 'antarbulan'}
            </span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function AnalyticsDonutChart(props: {
  readonly segments: readonly DonutSegmentInput[];
  readonly centerValue: string;
  readonly centerLabel: string;
  readonly ariaLabel: string;
  readonly emptyMessage: string;
  readonly size?: 'md' | 'sm';
}) {
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const slices = React.useMemo(() => buildDonutSlices(props.segments), [props.segments]);

  if (slices.length === 0) {
    return (
      <div className="flex min-h-[210px] items-center justify-center rounded-xl border border-dashed border-[#dfd8cc] bg-[#faf9f7] px-4 py-6 text-center">
        <p className="text-xs leading-relaxed text-[#635a4f]">{props.emptyMessage}</p>
      </div>
    );
  }

  const activeSlice = slices.find((slice) => slice.id === activeId) ?? null;
  const cx = 100;
  const cy = 100;
  const outerRadius = 82;
  const innerRadius = 52;
  const svgSizeClass = props.size === 'sm' ? 'h-40 w-40' : 'h-48 w-48';

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      {/* Interactive SVG Donut */}
      <div className="relative shrink-0">
        <svg
          viewBox="0 0 200 200"
          role="img"
          aria-label={props.ariaLabel}
          className={cn(svgSizeClass, 'select-none overflow-visible')}
        >
          {slices.map((slice) => {
            const isActive = activeId === slice.id;
            const isDimmed = activeId !== null && !isActive;

            if (slice.isFullCircle) {
              const midRadius = (outerRadius + innerRadius) / 2;
              const strokeWidth = outerRadius - innerRadius;
              return (
                <circle
                  key={slice.id}
                  cx={cx}
                  cy={cy}
                  r={midRadius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={strokeWidth}
                  tabIndex={0}
                  role="button"
                  aria-label={`${slice.label}: ${slice.formattedValue} (${slice.percentage.toFixed(1)}%)`}
                  onMouseEnter={() => setActiveId(slice.id)}
                  onMouseLeave={() => setActiveId(null)}
                  onFocus={() => setActiveId(slice.id)}
                  onBlur={() => setActiveId(null)}
                  className="cursor-pointer outline-none transition-opacity duration-150"
                />
              );
            }

            const d = describeDonutArcPath(
              cx,
              cy,
              isActive ? outerRadius + 4 : outerRadius,
              innerRadius,
              slice.startAngle,
              slice.endAngle,
            );

            return (
              <path
                key={slice.id}
                d={d}
                fill={slice.color}
                stroke="#ffffff"
                strokeWidth={2.5}
                strokeLinejoin="round"
                opacity={isDimmed ? 0.42 : 1}
                tabIndex={0}
                role="button"
                aria-label={`${slice.label}: ${slice.formattedValue} (${slice.percentage.toFixed(1)}%)`}
                onMouseEnter={() => setActiveId(slice.id)}
                onMouseLeave={() => setActiveId(null)}
                onFocus={() => setActiveId(slice.id)}
                onBlur={() => setActiveId(null)}
                className="cursor-pointer outline-none transition-all duration-150"
              />
            );
          })}
        </svg>

        {/* Centered Dynamic Readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="max-w-full truncate text-lg font-extrabold tabular-nums text-[#1c1917] sm:text-xl">
            {activeSlice ? `${activeSlice.percentage.toFixed(1)}%` : props.centerValue}
          </span>
          <span className="mt-0.5 max-w-[100px] truncate text-[11px] font-medium text-[#635a4f]">
            {activeSlice ? activeSlice.label : props.centerLabel}
          </span>
        </div>
      </div>

      {/* Interactive Breakdown Legend */}
      <ul className="w-full min-w-0 flex-1 space-y-1.5">
        {slices.map((slice) => {
          const isActive = activeId === slice.id;
          return (
            <li key={slice.id}>
              <button
                type="button"
                onMouseEnter={() => setActiveId(slice.id)}
                onMouseLeave={() => setActiveId(null)}
                onFocus={() => setActiveId(slice.id)}
                onBlur={() => setActiveId(null)}
                onClick={() => setActiveId((curr) => (curr === slice.id ? null : slice.id))}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors',
                  isActive
                    ? 'border-[#991b1b]/30 bg-[#faf9f7]'
                    : 'border-transparent bg-transparent hover:border-[#ece7df] hover:bg-[#faf9f7]',
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white"
                    style={{ backgroundColor: slice.color }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#1c1917]">{slice.label}</p>
                    {slice.subLabel ? (
                      <p className="truncate text-[11px] text-[#78716c]">{slice.subLabel}</p>
                    ) : null}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs font-bold tabular-nums text-[#1c1917]">
                    {slice.percentage.toFixed(1)}%
                  </p>
                  <p className="text-[11px] tabular-nums text-[#78716c]">{slice.formattedValue}</p>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
