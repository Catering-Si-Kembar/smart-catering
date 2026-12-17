import PDFDocument from 'pdfkit';
import type { InsightGenerateData } from '@smart-catering/types';
import {
  PDF_COLORS,
  drawBrandFooterWave,
  drawBrandHeaderChrome,
  drawLandingArchPattern,
  drawSectionTitleBlock,
  formatDateLongId,
} from '../../lib/pdf-brand.js';
import { resolveBusinessLogoPath } from '../../lib/pdf-logo.js';
import type {
  AnalyticsOverviewDto,
  SentimentGroupDto,
  TopMenuDto,
  TrendPointDto,
} from './types.js';

const BUSINESS_NAME = 'Catering Si Kembar';
const PAGE_MARGIN = 44;
const CONTENT_HEADER_H = 60;
const CONTENT_TOP_Y = CONTENT_HEADER_H + 20;
const PAGE_BOTTOM_LIMIT = 772;

/** Strict uniform typography system across every page of the report. */
const FONT_REGULAR = 'Helvetica';
const FONT_BOLD = 'Helvetica-Bold';
const FONT_ITALIC = 'Helvetica-Oblique';

const SIZE_SUBHEADING = 10.5;
const SIZE_BODY = 9;
const SIZE_TABLE = 8.5;
const SIZE_CAPTION = 8;

/** Disciplined executive palette (primary maroon, gold accent, graduated warm neutrals). */
const EXECUTIVE_BAR_PALETTE = [
  PDF_COLORS.maroon,
  PDF_COLORS.gold,
  '#7D4E38',
  '#6B534A',
  '#57534E',
  '#78716C',
] as const;

const ID_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export interface AnalyticsReportInput {
  readonly overview: AnalyticsOverviewDto;
  readonly period: string;
  readonly insight: InsightGenerateData | null;
  readonly insightNotice: string | null;
  readonly generatedAt: Date;
}

interface TocEntrySpec {
  readonly key: string;
  readonly label: string;
  readonly indent: boolean;
}

interface TocRowAnchor {
  readonly key: string;
  readonly y: number;
  readonly indent: boolean;
  readonly labelEndX: number;
}

export function formatRupiah(amount: number): string {
  const absolute = Math.abs(Math.trunc(amount));
  const formatted = absolute.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatNumberId(value: number, decimals = 0): string {
  const [integer, fraction] = value.toFixed(decimals).split('.');
  const grouped = (integer ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fraction ? `${grouped},${fraction}` : grouped;
}

export function formatPercent(value: number | null, decimals = 2): string {
  return value === null ? '-' : `${formatNumberId(value, decimals)}%`;
}

function formatWibTimestamp(date: Date): string {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString();
  return `${wib.slice(8, 10)}/${wib.slice(5, 7)}/${wib.slice(0, 4)} ${wib.slice(11, 16)} WIB`;
}

function formatMonthPeriodLabel(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return period;
  }
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = ID_MONTHS_SHORT[monthIdx];
  return monthName ? `${monthName} ${year}` : period;
}

function formatStatusFilterValue(overview: AnalyticsOverviewDto): string {
  const parts: string[] = [];
  if (overview.filter.status) {
    parts.push(`Pesanan: ${overview.filter.status}`);
  }
  if (overview.filter.paymentStatus) {
    parts.push(`Bayar: ${overview.filter.paymentStatus}`);
  }
  return parts.length > 0 ? parts.join(' | ') : 'Semua pesanan valid';
}

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function truncateTextToWidth(
  doc: PDFKit.PDFDocument,
  text: string,
  maxWidth: number,
  font: string,
  fontSize: number,
): string {
  doc.font(font).fontSize(fontSize);
  if (doc.widthOfString(text) <= maxWidth) {
    return text;
  }
  const ellipsis = '...';
  let trimmed = text;
  while (trimmed.length > 1 && doc.widthOfString(`${trimmed}${ellipsis}`) > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed.trimEnd()}${ellipsis}`;
}

/**
 * Draws the full-bleed editorial cover page (Page 1) inspired by the uploaded cover reference,
 * tailored to Catering Si Kembar's deep maroon, crimson, and warm gold identity with the
 * signature landing arch pattern and white bottom-right logo dome.
 */
function drawCoverPage(
  doc: PDFKit.PDFDocument,
  input: AnalyticsReportInput,
  logoPath: string | null,
): void {
  const w = doc.page.width;
  const h = doc.page.height;

  // Full-bleed layered geometric blocks in Catering Si Kembar maroon & gold palette
  doc.rect(0, 0, w, h).fill(PDF_COLORS.maroonDeep);
  doc.rect(w * 0.48, 0, w * 0.52, h * 0.34).fill(PDF_COLORS.maroon);
  doc.rect(0, h * 0.16, w * 0.48, h * 0.62).fill('#761518');
  doc.rect(w * 0.48, h * 0.34, w * 0.52, h * 0.41).fill('#4C0E11');
  doc.rect(0, h * 0.78, w * 0.48, h * 0.22).fill('#9E7531');
  doc.rect(w * 0.48, h * 0.75, w * 0.52, h * 0.25).fill(PDF_COLORS.gold);

  // Signature Catering Si Kembar landing arch pattern layered subtly on the right half
  doc.save();
  doc.rect(w * 0.48, 0, w * 0.52, h * 0.75).clip();
  drawLandingArchPattern(doc, {
    x: w * 0.48,
    y: 0,
    width: w * 0.52,
    height: h * 0.75,
    tileW: 54,
    tileH: 33,
    strokeColor: '#FFFFFF',
    strokeOpacity: 0.08,
    diamondColor: PDF_COLORS.goldLight,
    diamondOpacity: 0.2,
  });
  doc.restore();

  // Diagonal-striped circular medallion on right side
  const medCx = w * 0.76;
  const medCy = h * 0.35;
  const medR = 110;
  doc.save();
  doc.circle(medCx, medCy, medR).clip();
  doc
    .rect(medCx - medR, medCy - medR, medR * 2, medR * 2)
    .fillColor(PDF_COLORS.gold)
    .fillOpacity(0.14)
    .fill();
  doc.lineWidth(4.5).strokeColor(PDF_COLORS.goldLight).strokeOpacity(0.24);
  for (let offset = -medR * 2; offset <= medR * 2; offset += 14) {
    doc
      .moveTo(medCx - medR + offset, medCy + medR)
      .lineTo(medCx + medR + offset, medCy - medR)
      .stroke();
  }
  doc.restore();

  // Decorative culinary dot-matrix panel on lower-left
  doc.save();
  doc.fillColor(PDF_COLORS.goldLight).fillOpacity(0.32);
  for (let row = 0; row < 14; row += 1) {
    for (let col = 0; col < 7; col += 1) {
      doc.circle(26 + col * 16, h * 0.51 + row * 16, 3.2).fill();
    }
  }
  doc.restore();

  // Flowing organic white ribbon path across the center
  doc.save();
  doc.lineWidth(7.5).lineCap('round').strokeColor('#FFFFFF').strokeOpacity(0.94);
  doc
    .moveTo(156, h * 0.445)
    .bezierCurveTo(72, h * 0.465, 76, h * 0.61, 196, h * 0.605)
    .bezierCurveTo(324, h * 0.6, 488, h * 0.585, 492, h * 0.675)
    .bezierCurveTo(496, h * 0.76, 290, h * 0.755, 178, h * 0.732)
    .bezierCurveTo(106, h * 0.716, 96, h * 0.822, 212, h * 0.835)
    .bezierCurveTo(298, h * 0.844, 342, h * 0.775, 412, h * 0.812)
    .stroke();
  doc.fillColor('#FFFFFF').fillOpacity(0.98);
  doc.circle(156, h * 0.445, 9).fill();
  doc.circle(412, h * 0.812, 9).fill();
  doc.restore();

  // Clean direct cover typography (matching uploaded reference: date, bold title, period)
  doc.rect(52, 52, 42, 3).fill(PDF_COLORS.goldLight);

  doc
    .font(FONT_BOLD)
    .fontSize(14)
    .fillColor(PDF_COLORS.goldLight)
    .text(formatDateLongId(input.generatedAt), 52, 68, { width: 320 });

  doc
    .font(FONT_BOLD)
    .fontSize(36)
    .fillColor('#FFFFFF')
    .text('Laporan Analitik', 52, 112, { width: 430 })
    .text('Bisnis & AI Insight', 52, 154, { width: 430 });

  doc
    .font(FONT_BOLD)
    .fontSize(13.5)
    .fillColor('#F9EDE2')
    .text(`(${BUSINESS_NAME})`, 52, 206, { width: 410 });

  doc
    .font(FONT_REGULAR)
    .fontSize(11)
    .fillColor('#F5EFE6')
    .text(`Periode: ${input.period}`, 52, 232, { width: 380, lineGap: 2 });

  // Bottom-right white dome medallion with Catering Si Kembar logo & brand name
  const domeCx = w * 0.74;
  const domeCy = h + 18;
  const domeR = 148;
  doc.save();
  doc.circle(domeCx, domeCy, domeR + 6).fill(PDF_COLORS.goldLight);
  doc.circle(domeCx, domeCy, domeR).fill('#FFFFFF');
  doc.restore();

  if (logoPath) {
    const logoSize = 56;
    doc.image(logoPath, domeCx - logoSize / 2, h - 116, {
      width: logoSize,
      height: logoSize,
    });
  }

  doc
    .font(FONT_BOLD)
    .fontSize(14)
    .fillColor(PDF_COLORS.maroonInk)
    .text(BUSINESS_NAME, domeCx - 104, h - 52, {
      width: 208,
      align: 'center',
      lineBreak: false,
    });

  doc
    .font(FONT_REGULAR)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.muted)
    .text('Smart Catering Analytics System', domeCx - 104, h - 33, {
      width: 208,
      align: 'center',
      lineBreak: false,
    });
}

/**
 * Draws the Invoice-matching brand header & sculptural bottom wave on every content page.
 */
function drawContentPageChrome(
  doc: PDFKit.PDFDocument,
  period: string,
  logoPath: string | null,
): void {
  const fullWidth = doc.page.width;
  const leftX = PAGE_MARGIN;
  const contentW = fullWidth - PAGE_MARGIN * 2;

  drawBrandHeaderChrome(doc, { bandHeight: CONTENT_HEADER_H, drawBottomRule: true });
  drawBrandFooterWave(doc);

  const logoSize = 32;
  const textX = logoPath ? leftX + logoSize + 10 : leftX;
  if (logoPath) {
    doc.image(logoPath, leftX, 15, { width: logoSize, height: logoSize });
  }

  doc
    .font(FONT_BOLD)
    .fontSize(11.5)
    .fillColor(PDF_COLORS.maroonInk)
    .text(BUSINESS_NAME, textX, 18, { width: 220, lineBreak: false });

  doc
    .font(FONT_REGULAR)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.muted)
    .text('Laporan Analitik Bisnis & AI Business Insight', textX, 33, {
      width: 240,
      lineBreak: false,
    });

  doc
    .font(FONT_BOLD)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.maroon)
    .text('PERIODE LAPORAN', leftX, 18, {
      width: contentW,
      align: 'right',
      characterSpacing: 0.8,
      lineBreak: false,
    });

  doc
    .font(FONT_REGULAR)
    .fontSize(SIZE_TABLE)
    .fillColor(PDF_COLORS.inkSecondary)
    .text(truncateTextToWidth(doc, period, 210, FONT_REGULAR, SIZE_TABLE), leftX, 32, {
      width: contentW,
      align: 'right',
      lineBreak: false,
    });
}

/**
 * Clean A. / B. / C. sub-section heading with uniform typography and NO left vertical line.
 */
function drawLetterHeading(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  letter: string,
  title: string,
  subtitle?: string,
  width = 507,
): number {
  doc
    .font(FONT_BOLD)
    .fontSize(SIZE_SUBHEADING)
    .fillColor(PDF_COLORS.maroon)
    .text(`${letter}. ${title.toUpperCase()}`, x, y, { width, lineBreak: false });

  let nextY = y + 16;
  if (subtitle) {
    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_CAPTION)
      .fillColor(PDF_COLORS.muted)
      .text(subtitle, x, nextY, { width });
    nextY = doc.y + 5;
  }
  return nextY + 3;
}

function drawSlimProgressBar(
  doc: PDFKit.PDFDocument,
  options: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly label: string;
    readonly valueText: string;
    readonly ratio: number;
    readonly fillColor: string;
  },
): number {
  const { x, y, width, label, valueText, ratio, fillColor } = options;

  doc
    .font(FONT_REGULAR)
    .fontSize(SIZE_TABLE)
    .fillColor(PDF_COLORS.inkSecondary)
    .text(label, x, y, { width: width * 0.68, lineBreak: false });
  doc
    .font(FONT_BOLD)
    .fontSize(SIZE_TABLE)
    .fillColor(PDF_COLORS.ink)
    .text(valueText, x + width * 0.68, y, {
      width: width * 0.32,
      align: 'right',
      lineBreak: false,
    });

  const trackY = y + 13;
  const trackH = 5.5;
  doc.roundedRect(x, trackY, width, trackH, 2.75).fill(PDF_COLORS.surfaceAlt);

  const clamped = clampRatio(ratio);
  if (clamped > 0) {
    const fillW = Math.max(6, width * clamped);
    doc.roundedRect(x, trackY, fillW, trackH, 2.75).fill(fillColor);
  }

  return trackY + trackH + 10;
}

/**
 * Publication-grade horizontal bar chart for Top Menus by Portion Volume.
 */
function drawTopMenusBarChart(
  doc: PDFKit.PDFDocument,
  menus: readonly TopMenuDto[],
  totalPortions: number,
  x: number,
  y: number,
  width: number,
): number {
  if (menus.length === 0) {
    doc
      .lineWidth(0.55)
      .roundedRect(x, y, width, 34, 4)
      .fillAndStroke(PDF_COLORS.surface, PDF_COLORS.border);
    doc
      .font(FONT_ITALIC)
      .fontSize(SIZE_TABLE)
      .fillColor(PDF_COLORS.muted)
      .text('Belum ada data menu pada periode yang dipilih.', x + 12, y + 11, {
        width: width - 24,
      });
    return y + 42;
  }

  const items = menus.slice(0, 6);
  const maxPortions = Math.max(1, ...items.map((item) => item.portions));
  const labelW = 148;
  const dataLabelW = 78;
  const revenueColW = 78;
  const chartX = x + labelW + 10;
  const chartW = width - labelW - dataLabelW - revenueColW - 22;
  const rowH = 24;

  doc
    .font(FONT_BOLD)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.muted)
    .text('NAMA MENU', x, y, { width: labelW, lineBreak: false })
    .text('DISTRIBUSI VOLUME PORSI (BOX)', chartX, y, {
      width: chartW + dataLabelW,
      lineBreak: false,
    })
    .text('OMZET', x + width - revenueColW, y, {
      width: revenueColW,
      align: 'right',
      lineBreak: false,
    });

  const headerRuleY = y + 13;
  doc
    .moveTo(x, headerRuleY)
    .lineTo(x + width, headerRuleY)
    .lineWidth(0.6)
    .strokeColor(PDF_COLORS.border)
    .stroke();

  const chartTopY = headerRuleY + 5;
  const chartHeight = items.length * rowH;

  doc.save();
  doc.lineWidth(0.45).strokeColor(PDF_COLORS.borderSoft);
  for (let step = 0; step <= 4; step += 1) {
    const gx = chartX + (chartW * step) / 4;
    if (step > 0) {
      doc.dash(2, { space: 2 });
    } else {
      doc.undash();
      doc.strokeColor(PDF_COLORS.border);
    }
    doc
      .moveTo(gx, chartTopY - 2)
      .lineTo(gx, chartTopY + chartHeight)
      .stroke();
  }
  doc.restore();

  items.forEach((menu, index) => {
    const rowY = chartTopY + index * rowH;
    const barY = rowY + 6;
    const barH = 12;
    const ratio = clampRatio(menu.portions / maxPortions);
    const barW = Math.max(4, chartW * ratio);
    const barColor =
      EXECUTIVE_BAR_PALETTE[index % EXECUTIVE_BAR_PALETTE.length] ?? PDF_COLORS.maroon;

    const shortName = truncateTextToWidth(doc, menu.menuName, labelW - 4, FONT_REGULAR, SIZE_TABLE);
    doc
      .font(index === 0 ? FONT_BOLD : FONT_REGULAR)
      .fontSize(SIZE_TABLE)
      .fillColor(index === 0 ? PDF_COLORS.ink : PDF_COLORS.inkSecondary)
      .text(shortName, x, rowY + 6.5, { width: labelW, lineBreak: false });

    doc.roundedRect(chartX, barY, chartW, barH, 2.5).fill(PDF_COLORS.surface);
    doc.roundedRect(chartX, barY, barW, barH, 2.5).fill(barColor);

    const sharePct = totalPortions > 0 ? (menu.portions / totalPortions) * 100 : 0;
    const metricText = `${formatNumberId(menu.portions)} (${formatNumberId(sharePct, 1)}%)`;
    doc
      .font(FONT_BOLD)
      .fontSize(SIZE_CAPTION)
      .fillColor(PDF_COLORS.ink)
      .text(metricText, chartX + chartW + 6, rowY + 7, {
        width: dataLabelW,
        align: 'right',
        lineBreak: false,
      });

    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_TABLE)
      .fillColor(PDF_COLORS.inkSecondary)
      .text(formatRupiah(menu.revenue), x + width - revenueColW, rowY + 6.5, {
        width: revenueColW,
        align: 'right',
        lineBreak: false,
      });
  });

  const axisLineY = chartTopY + chartHeight + 1;
  doc
    .moveTo(chartX, axisLineY)
    .lineTo(chartX + chartW, axisLineY)
    .lineWidth(0.6)
    .strokeColor(PDF_COLORS.border)
    .stroke();

  const axisY = axisLineY + 5;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  ticks.forEach((tick, i) => {
    const tickVal = Math.round(maxPortions * tick);
    const tx = chartX + chartW * tick;
    const align = i === 0 ? 'left' : i === ticks.length - 1 ? 'right' : 'center';
    const boxX = i === 0 ? tx : i === ticks.length - 1 ? tx - 38 : tx - 19;
    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_CAPTION)
      .fillColor(PDF_COLORS.muted)
      .text(formatNumberId(tickVal), boxX, axisY, {
        width: 38,
        align,
        lineBreak: false,
      });
  });

  return axisY + 16;
}

/**
 * Clean BI-style segmented sentiment card without left accent bar.
 */
function drawSentimentCard(
  doc: PDFKit.PDFDocument,
  group: SentimentGroupDto,
  label: string,
  x: number,
  y: number,
  width: number,
): number {
  const cardH = group.total === 0 ? 42 : 58;
  doc.lineWidth(0.6).roundedRect(x, y, width, cardH, 4).fillAndStroke('#FFFFFF', PDF_COLORS.border);

  doc
    .font(FONT_BOLD)
    .fontSize(SIZE_BODY)
    .fillColor(PDF_COLORS.maroonInk)
    .text(label, x + 12, y + 9, { width: width - 140, lineBreak: false });

  doc
    .font(FONT_REGULAR)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.muted)
    .text(
      group.total === 0
        ? 'Sampel: 0 ulasan'
        : `Total sampel: ${formatNumberId(group.total)} ulasan`,
      x + width - 140,
      y + 9.5,
      { width: 128, align: 'right', lineBreak: false },
    );

  if (group.total === 0) {
    doc
      .font(FONT_ITALIC)
      .fontSize(SIZE_TABLE)
      .fillColor(PDF_COLORS.muted)
      .text('Belum ada ulasan berlabel sentimen pada kelompok ini.', x + 12, y + 23, {
        width: width - 24,
        lineBreak: false,
      });
    return y + cardH + 8;
  }

  const barX = x + 12;
  const barY = y + 25;
  const barW = width - 24;
  const barH = 9;
  const posRatio = clampRatio((group.positiveRate ?? 0) / 100);
  const negRatio = clampRatio((group.negativeRate ?? 0) / 100);

  doc.save();
  doc.roundedRect(barX, barY, barW, barH, 3).clip();
  doc.rect(barX, barY, barW, barH).fill(PDF_COLORS.surfaceAlt);
  const posW = barW * posRatio;
  if (posW > 0) {
    doc.rect(barX, barY, posW, barH).fill(PDF_COLORS.success);
  }
  if (negRatio > 0) {
    const gap = posW > 0 ? 1.5 : 0;
    const negX = Math.min(barX + barW, barX + posW + gap);
    doc.rect(negX, barY, Math.max(0, barX + barW - negX), barH).fill(PDF_COLORS.maroon);
  }
  doc.restore();

  const legendY = barY + 15;
  const posTitle = `Positif ${formatPercent(group.positiveRate, 1)}`;
  const posCount = ` (${formatNumberId(group.positive)} ulasan)`;
  doc.rect(barX, legendY + 2, 7, 5).fill(PDF_COLORS.success);
  doc
    .font(FONT_BOLD)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.ink)
    .text(posTitle, barX + 11, legendY, { lineBreak: false });
  const posTitleW = doc.widthOfString(posTitle);
  doc
    .font(FONT_REGULAR)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.muted)
    .text(posCount, barX + 11 + posTitleW, legendY, { lineBreak: false });

  const negLegendX = barX + barW * 0.54;
  const negTitle = `Negatif ${formatPercent(group.negativeRate, 1)}`;
  const negCount = ` (${formatNumberId(group.negative)} ulasan)`;
  doc.rect(negLegendX, legendY + 2, 7, 5).fill(PDF_COLORS.maroon);
  doc
    .font(FONT_BOLD)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.ink)
    .text(negTitle, negLegendX + 11, legendY, { lineBreak: false });
  const negTitleW = doc.widthOfString(negTitle);
  doc
    .font(FONT_REGULAR)
    .fontSize(SIZE_CAPTION)
    .fillColor(PDF_COLORS.muted)
    .text(negCount, negLegendX + 11 + negTitleW, legendY, { lineBreak: false });

  return y + cardH + 8;
}

export function renderAnalyticsReportPdf(input: AnalyticsReportInput): Promise<Buffer> {
  const { overview, insight } = input;
  const { kpis } = overview;
  const logoPath = resolveBusinessLogoPath();

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: {
        top: PAGE_MARGIN,
        bottom: 0,
        left: PAGE_MARGIN,
        right: PAGE_MARGIN,
      },
      bufferPages: true,
      info: {
        Title: `Laporan Analitik ${BUSINESS_NAME} - ${input.period}`,
        Author: BUSINESS_NAME,
        Subject: 'Laporan Analitik Bisnis & AI Business Insight',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (error: Error) => reject(error));

    const leftX = PAGE_MARGIN;
    const pageWidth = doc.page.width - PAGE_MARGIN * 2;
    const rightX = leftX + pageWidth;
    let currentPageNum = 1;

    const sectionPages = new Map<string, number>();
    const markSection = (key: string) => {
      if (!sectionPages.has(key)) {
        sectionPages.set(key, currentPageNum);
      }
    };

    const startNewContentPage = (isContinuation = false): number => {
      doc.addPage();
      currentPageNum += 1;
      drawContentPageChrome(doc, input.period, logoPath);
      if (isContinuation) {
        doc
          .font(FONT_BOLD)
          .fontSize(SIZE_CAPTION)
          .fillColor(PDF_COLORS.muted)
          .text('LANJUTAN LAPORAN ANALITIK BISNIS', leftX, CONTENT_TOP_Y, {
            width: pageWidth,
            characterSpacing: 1,
            lineBreak: false,
          });
        doc
          .moveTo(leftX, CONTENT_TOP_Y + 14)
          .lineTo(rightX, CONTENT_TOP_Y + 14)
          .lineWidth(0.5)
          .strokeColor(PDF_COLORS.border)
          .stroke();
        return CONTENT_TOP_Y + 26;
      }
      return CONTENT_TOP_Y;
    };

    const ensureSpace = (neededHeight: number, currentY: number): number => {
      if (currentY + neededHeight <= PAGE_BOTTOM_LIMIT) {
        return currentY;
      }
      return startNewContentPage(true);
    };

    // ==================================================================
    // HALAMAN 1: COVER KORPORAT RESMI
    // ==================================================================
    drawCoverPage(doc, input, logoPath);

    // ==================================================================
    // HALAMAN 2: PENDAHULUAN / KATA PENGANTAR
    // ==================================================================
    let cursorY = startNewContentPage();
    markSection('intro');
    cursorY = drawSectionTitleBlock(doc, {
      x: leftX,
      y: cursorY,
      eyebrow: 'Kata Pengantar',
      title: 'Pendahuluan',
      width: pageWidth,
    });

    // Warm professional opening greeting (inspired by reference greeting page)
    doc
      .font(FONT_BOLD)
      .fontSize(14)
      .fillColor(PDF_COLORS.ink)
      .text('Halo, ', leftX, cursorY, { continued: true })
      .fillColor(PDF_COLORS.maroon)
      .text(`Tim Pengelola ${BUSINESS_NAME}`);

    cursorY = doc.y + 8;
    doc
      .font(FONT_BOLD)
      .fontSize(10.5)
      .fillColor(PDF_COLORS.ink)
      .text('Salam hangat,', leftX, cursorY, { width: pageWidth });

    cursorY = doc.y + 10;
    const introParagraphs = [
      `Laporan Analitik Bisnis ini disusun secara otomatis oleh sistem Smart Catering untuk membantu manajemen mengevaluasi performa operasional, penjualan, dan arus kas ${BUSINESS_NAME} pada periode tanggal acara ${input.period}.`,
      'Seluruh angka yang tersaji pada dokumen ini dihitung secara konsisten berdasarkan catatan transaksi pesanan valid, riwayat pembayaran invoice, serta ulasan pelanggan yang tercatat di dalam basis data sesuai kontrak perhitungan KPI DS-02.',
      'Dengan membaca laporan ini secara berkala, tim pengelola dapat memantau kesehatan kas, memetakan permintaan menu utama, serta mengambil keputusan operasional dapur dan penagihan secara lebih terukur.',
    ];

    for (const para of introParagraphs) {
      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_BODY)
        .fillColor(PDF_COLORS.inkSecondary)
        .text(para, leftX, cursorY, { width: pageWidth, lineGap: 3.5, align: 'justify' });
      cursorY = doc.y + 10;
    }

    cursorY += 6;
    doc
      .font(FONT_BOLD)
      .fontSize(SIZE_BODY)
      .fillColor(PDF_COLORS.ink)
      .text(
        'Melalui laporan analitik ini, Anda akan memperoleh 3 fokus informasi utama:',
        leftX,
        cursorY,
        {
          width: pageWidth,
        },
      );
    cursorY = doc.y + 14;

    const pillars: readonly {
      readonly num: string;
      readonly color: string;
      readonly title: string;
      readonly desc: string;
    }[] = [
      {
        num: '1',
        color: PDF_COLORS.maroon,
        title: 'Ringkasan Kinerja Utama & Kesehatan Arus Kas',
        desc: 'Gambaran total pesanan valid, porsi terlayani, nilai omzet, kas masuk aktual, rasio pelunasan, serta pantauan sisa piutang berjalan.',
      },
      {
        num: '2',
        color: PDF_COLORS.gold,
        title: 'Peta Menu Terfavorit & Tren Permintaan Bulanan',
        desc: 'Analisis kontribusi menu berdasarkan volume porsi dan frekuensi pemesanan, dilengkapi perkembangan bulanan untuk perencanaan belanja bahan baku.',
      },
      {
        num: '3',
        color: PDF_COLORS.maroonDeep,
        title: 'Sentimen Pelanggan & Rekomendasi AI Business Insight',
        desc: 'Distribusi ulasan pelanggan positif maupun negatif serta ringkasan analitik dan rekomendasi operasional siap tinjau untuk manajemen.',
      },
    ];

    for (const pillar of pillars) {
      const badgeCx = leftX + 16;
      const badgeCy = cursorY + 14;
      doc.circle(badgeCx, badgeCy, 13).fill(pillar.color);
      doc
        .font(FONT_BOLD)
        .fontSize(10)
        .fillColor('#FFFFFF')
        .text(pillar.num, badgeCx - 13, badgeCy - 4.5, {
          width: 26,
          align: 'center',
          lineBreak: false,
        });

      const textStartX = leftX + 42;
      const textW = pageWidth - 42;
      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_BODY)
        .fillColor(PDF_COLORS.maroonInk)
        .text(pillar.title, textStartX, cursorY, { width: textW });
      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_BODY)
        .fillColor(PDF_COLORS.inkSecondary)
        .text(pillar.desc, textStartX, doc.y + 2, { width: textW, lineGap: 2.5 });

      cursorY = Math.max(badgeCy + 20, doc.y + 14);
    }

    cursorY += 6;
    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_BODY)
      .fillColor(PDF_COLORS.inkSecondary)
      .text(
        'Semoga laporan ini dapat menjadi rujukan praktis dalam menjaga kualitas layanan, ketepatan pengiriman, serta pertumbuhan usaha Catering Si Kembar ke depan.',
        leftX,
        cursorY,
        { width: pageWidth, lineGap: 3.5, align: 'justify' },
      );

    // Compact Report Scope & Data Quality strip anchored neatly near bottom of Page 2
    cursorY = Math.max(doc.y + 22, 626);
    const scopeStripH = 44;
    doc
      .lineWidth(0.55)
      .roundedRect(leftX, cursorY, pageWidth, scopeStripH, 4)
      .fillAndStroke(PDF_COLORS.surface, PDF_COLORS.border);

    const scopeCols: readonly {
      readonly label: string;
      readonly value: string;
      readonly ratio: number;
    }[] = [
      { label: 'PERIODE TANGGAL ACARA', value: input.period, ratio: 0.46 },
      {
        label: 'CAKUPAN SUMBER DATA',
        value: overview.filter.includeSynthetic ? 'Primer + Simulasi' : 'Data Primer Saja',
        ratio: 0.27,
      },
      { label: 'FILTER STATUS', value: formatStatusFilterValue(overview), ratio: 0.27 },
    ];

    let scopeColX = leftX;
    scopeCols.forEach((col, idx) => {
      const colW = pageWidth * col.ratio;
      if (idx > 0) {
        doc
          .moveTo(scopeColX, cursorY + 8)
          .lineTo(scopeColX, cursorY + scopeStripH - 8)
          .lineWidth(0.5)
          .strokeColor(PDF_COLORS.border)
          .stroke();
      }
      doc
        .font(FONT_BOLD)
        .fontSize(7.5)
        .fillColor(PDF_COLORS.muted)
        .text(col.label, scopeColX + 10, cursorY + 9, {
          width: colW - 18,
          characterSpacing: 0.5,
          lineBreak: false,
        });
      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_TABLE)
        .fillColor(PDF_COLORS.ink)
        .text(
          truncateTextToWidth(doc, col.value, colW - 18, FONT_BOLD, SIZE_TABLE),
          scopeColX + 10,
          cursorY + 23,
          { width: colW - 18, lineBreak: false },
        );
      scopeColX += colW;
    });

    if (overview.dataNotice.message) {
      cursorY += scopeStripH + 8;
      const noticeText = `Catatan kualitas data: ${overview.dataNotice.message}`;
      const noticeH =
        doc
          .font(FONT_REGULAR)
          .fontSize(SIZE_CAPTION)
          .heightOfString(noticeText, {
            width: pageWidth - 20,
          }) + 12;
      doc
        .lineWidth(0.55)
        .roundedRect(leftX, cursorY, pageWidth, noticeH, 4)
        .fillAndStroke(PDF_COLORS.goldSoft, '#E7D5AE');
      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_CAPTION)
        .fillColor(PDF_COLORS.maroonInk)
        .text(noticeText, leftX + 10, cursorY + 6, { width: pageWidth - 20 });
    }

    // ==================================================================
    // HALAMAN 3: DAFTAR ISI (1 HALAMAN PENUH KHUSUS DAFTAR ISI)
    // ==================================================================
    cursorY = startNewContentPage();
    cursorY = drawSectionTitleBlock(doc, {
      x: leftX,
      y: cursorY,
      eyebrow: 'Navigasi Dokumen',
      title: 'Daftar Isi',
      width: pageWidth,
    });

    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_BODY)
      .fillColor(PDF_COLORS.muted)
      .text(
        'Struktur pembahasan laporan analitik bisnis beserta nomor halaman masing-masing bagian.',
        leftX,
        cursorY,
        { width: pageWidth },
      );
    cursorY = doc.y + 18;

    const tocEntries: readonly TocEntrySpec[] = [
      { key: 'intro', label: 'Pendahuluan & Kata Pengantar', indent: false },
      { key: 'kpi_page', label: 'Bab I. Kinerja Utama & Pembayaran', indent: false },
      { key: 'kpi', label: 'A. Ringkasan KPI Utama', indent: true },
      { key: 'payment', label: 'B. Kinerja Pembayaran & Piutang', indent: true },
      { key: 'menu_page', label: 'Bab II. Analisis Menu & Tren Bulanan', indent: false },
      { key: 'menus_vol', label: 'A. Menu Terfavorit Berdasarkan Volume Porsi', indent: true },
      {
        key: 'menus_freq',
        label: 'B. Menu Terfavorit Berdasarkan Frekuensi Pesanan',
        indent: true,
      },
      { key: 'trend', label: 'C. Tren Bulanan (Berdasarkan Tanggal Acara)', indent: true },
      {
        key: 'insight_page',
        label: 'Bab III. Sentimen Pelanggan, AI Insight & Penutup',
        indent: false,
      },
      { key: 'sentiment', label: 'A. Sentimen Pelanggan', indent: true },
      { key: 'insight', label: 'B. AI Business Insight & Rekomendasi Operasional', indent: true },
      { key: 'methodology', label: 'C. Metodologi DS-02 & Pengesahan Elektronik', indent: true },
    ];

    const tocAnchors: TocRowAnchor[] = [];
    const tocRowH = 30;
    tocEntries.forEach((entry, index) => {
      if (index % 2 === 0) {
        doc.rect(leftX, cursorY, pageWidth, tocRowH).fill(PDF_COLORS.surface);
      }
      doc
        .moveTo(leftX, cursorY + tocRowH)
        .lineTo(rightX, cursorY + tocRowH)
        .lineWidth(0.4)
        .strokeColor(PDF_COLORS.borderSoft)
        .stroke();

      const labelX = entry.indent ? leftX + 26 : leftX + 10;
      const fontName = entry.indent ? FONT_REGULAR : FONT_BOLD;
      const fontSize = entry.indent ? SIZE_BODY : 9.5;

      doc
        .font(fontName)
        .fontSize(fontSize)
        .fillColor(entry.indent ? PDF_COLORS.inkSecondary : PDF_COLORS.maroonInk)
        .text(entry.label, labelX, cursorY + 10, { width: pageWidth - 76, lineBreak: false });

      const textW = doc.widthOfString(entry.label);
      tocAnchors.push({
        key: entry.key,
        y: cursorY + 10,
        indent: entry.indent,
        labelEndX: Math.min(rightX - 44, labelX + textW + 10),
      });

      cursorY += tocRowH;
    });

    // Subtle footer guide note on the TOC page so whitespace feels deliberate and balanced
    const tocGuideY = Math.max(cursorY + 34, 650);
    doc
      .lineWidth(0.55)
      .roundedRect(leftX, tocGuideY, pageWidth, 56, 4)
      .fillAndStroke(PDF_COLORS.surface, PDF_COLORS.border);
    doc
      .font(FONT_BOLD)
      .fontSize(SIZE_TABLE)
      .fillColor(PDF_COLORS.maroon)
      .text('Panduan Membaca Laporan', leftX + 14, tocGuideY + 11, { width: pageWidth - 28 });
    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_CAPTION)
      .fillColor(PDF_COLORS.inkSecondary)
      .text(
        'Seluruh nomor halaman pada daftar isi di atas dihasilkan secara dinamis mengikuti panjang data aktual. Bagian Bab I menyajikan angka inti keuangan, Bab II memetakan produk dan tren, serta Bab III merangkum evaluasi pelanggan dan rekomendasi operasional.',
        leftX + 14,
        tocGuideY + 24,
        { width: pageWidth - 28, lineGap: 2 },
      );

    // ==================================================================
    // HALAMAN 4: BAB I - KINERJA UTAMA & PEMBAYARAN
    // ==================================================================
    cursorY = startNewContentPage();
    markSection('kpi_page');
    cursorY = drawSectionTitleBlock(doc, {
      x: leftX,
      y: cursorY,
      eyebrow: 'Bab I',
      title: 'Kinerja Utama & Pembayaran',
      width: pageWidth,
    });

    // A. RINGKASAN KPI UTAMA
    markSection('kpi');
    cursorY = drawLetterHeading(
      doc,
      leftX,
      cursorY,
      'A',
      'Ringkasan KPI Utama',
      'Indikator kinerja teramati dari seluruh pesanan valid pada periode laporan sesuai kontrak DS-02.',
      pageWidth,
    );

    const cardGap = 14;
    const cardW = (pageWidth - cardGap) / 2;
    const cardH = 84;
    const kpiCards: readonly {
      readonly label: string;
      readonly value: string;
      readonly detail: string;
    }[] = [
      {
        label: 'TOTAL PESANAN VALID',
        value: `${formatNumberId(kpis.totalOrders)} pesanan`,
        detail: `Pesanan selesai terkirim: ${formatNumberId(kpis.completedOrders)} pesanan`,
      },
      {
        label: 'TOTAL PORSI TERLAYANI',
        value: `${formatNumberId(kpis.totalPortions)} box`,
        detail: `Rata-rata ${formatNumberId(kpis.averagePortionsPerOrder.mean, 2)} box/pesanan (median ${formatNumberId(kpis.averagePortionsPerOrder.median, 1)})`,
      },
      {
        label: 'TOTAL OMZET (NILAI PESANAN)',
        value: formatRupiah(kpis.revenue.orderBased),
        detail: `Rasio pesanan lunas: ${formatPercent(kpis.payment.paidOrderRate)}`,
      },
      {
        label: 'KAS MASUK AKTUAL',
        value: formatRupiah(kpis.revenue.cashCollected),
        detail: `Pengumpulan kas ${formatPercent(kpis.payment.collectionRate)} | Piutang ${formatRupiah(kpis.payment.outstandingReceivables)}`,
      },
    ];

    kpiCards.forEach((card, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = leftX + col * (cardW + cardGap);
      const cy = cursorY + row * (cardH + 12);

      doc
        .lineWidth(0.6)
        .roundedRect(cx, cy, cardW, cardH, 4)
        .fillAndStroke('#FFFFFF', PDF_COLORS.border);

      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_CAPTION)
        .fillColor(PDF_COLORS.muted)
        .text(card.label, cx + 14, cy + 12, {
          width: cardW - 28,
          characterSpacing: 0.6,
          lineBreak: false,
        });

      doc
        .font(FONT_BOLD)
        .fontSize(17)
        .fillColor(PDF_COLORS.maroonInk)
        .text(card.value, cx + 14, cy + 27, { width: cardW - 28, lineBreak: false });

      doc
        .moveTo(cx + 14, cy + 54)
        .lineTo(cx + cardW - 14, cy + 54)
        .lineWidth(0.45)
        .strokeColor(PDF_COLORS.borderSoft)
        .stroke();

      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_CAPTION)
        .fillColor(PDF_COLORS.inkSecondary)
        .text(card.detail, cx + 14, cy + 62, { width: cardW - 28, lineBreak: false });
    });

    cursorY += cardH * 2 + 12 + 26;

    // B. KINERJA PEMBAYARAN & PIUTANG
    markSection('payment');
    cursorY = drawLetterHeading(
      doc,
      leftX,
      cursorY,
      'B',
      'Kinerja Pembayaran & Piutang',
      'Perbandingan status pelunasan pesanan, sisa piutang berjalan, dan rasio pengumpulan kas.',
      pageWidth,
    );

    const unpaidCount = kpis.payment.partiallyPaidOrders + kpis.payment.unpaidOrders;
    const onTimeText =
      kpis.payment.onTimeFinalPayment.rate === null
        ? 'Belum ada data tenggat'
        : `${formatPercent(kpis.payment.onTimeFinalPayment.rate)} (${kpis.payment.onTimeFinalPayment.onTime}/${kpis.payment.onTimeFinalPayment.withDueDate})`;

    const payRows: readonly [string, string][] = [
      [
        'Pesanan Lunas',
        `${formatNumberId(kpis.payment.paidOrders)} pesanan (${formatPercent(kpis.payment.paidOrderRate)})`,
      ],
      [
        'Belum Lunas (DP / Belum Bayar)',
        `${formatNumberId(unpaidCount)} pesanan (${formatPercent(kpis.payment.receivableOrderRate)})`,
      ],
      ['Sisa Piutang Berjalan', formatRupiah(kpis.payment.outstandingReceivables)],
      ['Pelunasan Tepat Waktu (H-1)', onTimeText],
    ];

    const payLeftW = pageWidth * 0.56;
    const payRightX = leftX + payLeftW + 16;
    const payRightW = pageWidth - payLeftW - 16;
    const paySectionStartY = cursorY;

    doc
      .moveTo(leftX, paySectionStartY)
      .lineTo(leftX + payLeftW, paySectionStartY)
      .lineWidth(0.9)
      .strokeColor(PDF_COLORS.maroon)
      .stroke();

    let payTableY = paySectionStartY;
    const payRowH = 26;
    payRows.forEach(([label, value], idx) => {
      if (idx % 2 === 1) {
        doc.rect(leftX, payTableY, payLeftW, payRowH).fill(PDF_COLORS.surface);
      }
      doc
        .moveTo(leftX, payTableY + payRowH)
        .lineTo(leftX + payLeftW, payTableY + payRowH)
        .lineWidth(idx === payRows.length - 1 ? 0.8 : 0.45)
        .strokeColor(idx === payRows.length - 1 ? PDF_COLORS.border : PDF_COLORS.borderSoft)
        .stroke();

      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_TABLE)
        .fillColor(PDF_COLORS.inkSecondary)
        .text(label, leftX + 6, payTableY + 8, { width: payLeftW * 0.56, lineBreak: false });
      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_TABLE)
        .fillColor(PDF_COLORS.ink)
        .text(value, leftX + payLeftW * 0.52, payTableY + 8, {
          width: payLeftW * 0.48 - 6,
          align: 'right',
          lineBreak: false,
        });
      payTableY += payRowH;
    });

    // Right: Cash Health Indicators panel
    const gaugePanelH = payRows.length * payRowH;
    doc
      .lineWidth(0.6)
      .roundedRect(payRightX, paySectionStartY, payRightW, gaugePanelH, 4)
      .fillAndStroke(PDF_COLORS.surface, PDF_COLORS.border);

    let barY = paySectionStartY + 12;
    barY = drawSlimProgressBar(doc, {
      x: payRightX + 12,
      y: barY,
      width: payRightW - 24,
      label: 'Rasio Pesanan Lunas',
      valueText: formatPercent(kpis.payment.paidOrderRate, 1),
      ratio: kpis.payment.paidOrderRate / 100,
      fillColor: PDF_COLORS.success,
    });
    barY = drawSlimProgressBar(doc, {
      x: payRightX + 12,
      y: barY,
      width: payRightW - 24,
      label: 'Rasio Pengumpulan Kas',
      valueText: formatPercent(kpis.payment.collectionRate, 1),
      ratio: kpis.payment.collectionRate / 100,
      fillColor: PDF_COLORS.maroon,
    });
    drawSlimProgressBar(doc, {
      x: payRightX + 12,
      y: barY,
      width: payRightW - 24,
      label: 'Ketepatan Pelunasan H-1',
      valueText:
        kpis.payment.onTimeFinalPayment.rate === null
          ? '-'
          : formatPercent(kpis.payment.onTimeFinalPayment.rate, 1),
      ratio: (kpis.payment.onTimeFinalPayment.rate ?? 0) / 100,
      fillColor: PDF_COLORS.gold,
    });

    cursorY = payTableY + 14;

    if (kpis.cancelledWithPayment.orders > 0) {
      const cancelNote = `Catatan pembatalan: ${formatNumberId(kpis.cancelledWithPayment.orders)} pesanan dibatalkan dengan DP tercatat ${formatRupiah(kpis.cancelledWithPayment.amount)} (dilaporkan terpisah dan tidak dihitung sebagai omzet).`;
      const cancelH =
        doc
          .font(FONT_REGULAR)
          .fontSize(SIZE_CAPTION)
          .heightOfString(cancelNote, {
            width: pageWidth - 24,
          }) + 14;
      doc
        .lineWidth(0.55)
        .roundedRect(leftX, cursorY, pageWidth, cancelH, 4)
        .fillAndStroke(PDF_COLORS.warningBg, PDF_COLORS.warningBorder);
      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_CAPTION)
        .fillColor(PDF_COLORS.warningText)
        .text(cancelNote, leftX + 12, cursorY + 7, { width: pageWidth - 24 });
    }

    // ==================================================================
    // HALAMAN 5: BAB II - ANALISIS MENU & TREN BULANAN
    // ==================================================================
    cursorY = startNewContentPage();
    markSection('menu_page');
    cursorY = drawSectionTitleBlock(doc, {
      x: leftX,
      y: cursorY,
      eyebrow: 'Bab II',
      title: 'Analisis Menu & Tren Bulanan',
      width: pageWidth,
    });

    // A. MENU TERFAVORIT BERDASARKAN VOLUME PORSI
    markSection('menus_vol');
    cursorY = drawLetterHeading(
      doc,
      leftX,
      cursorY,
      'A',
      'Menu Terfavorit Berdasarkan Volume Porsi',
      'Proporsi porsi terhadap total periode dan kontribusi omzet dari menu teratas.',
      pageWidth,
    );
    cursorY = drawTopMenusBarChart(
      doc,
      kpis.topMenus.byPortionVolume,
      kpis.totalPortions,
      leftX,
      cursorY,
      pageWidth,
    );
    cursorY += 12;

    // B. MENU TERFAVORIT BERDASARKAN FREKUENSI PESANAN
    markSection('menus_freq');
    cursorY = ensureSpace(110, cursorY);
    cursorY = drawLetterHeading(
      doc,
      leftX,
      cursorY,
      'B',
      'Menu Terfavorit Berdasarkan Frekuensi Pesanan',
      'Peringkat menu berdasarkan jumlah transaksi pemesanan pada periode laporan.',
      pageWidth,
    );

    const drawMenuFreqHeader = (y: number): number => {
      const h = 21;
      doc.rect(leftX, y, pageWidth, h).fill(PDF_COLORS.maroonDeep);
      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_CAPTION)
        .fillColor('#FFFFFF')
        .text('NO.', leftX, y + 6.5, { width: 30, align: 'center', lineBreak: false })
        .text('NAMA MENU', leftX + 34, y + 6.5, { width: 226, lineBreak: false })
        .text('FREKUENSI', leftX + 264, y + 6.5, { width: 66, align: 'right', lineBreak: false })
        .text('TOTAL PORSI', leftX + 334, y + 6.5, { width: 72, align: 'right', lineBreak: false })
        .text('NILAI OMZET', leftX + 410, y + 6.5, {
          width: pageWidth - 418,
          align: 'right',
          lineBreak: false,
        });
      return y + h;
    };

    cursorY = drawMenuFreqHeader(cursorY);
    if (kpis.topMenus.byOrderCount.length === 0) {
      doc.rect(leftX, cursorY, pageWidth, 23).fill(PDF_COLORS.surface);
      doc
        .moveTo(leftX, cursorY + 23)
        .lineTo(rightX, cursorY + 23)
        .lineWidth(0.5)
        .strokeColor(PDF_COLORS.border)
        .stroke();
      doc
        .font(FONT_ITALIC)
        .fontSize(SIZE_TABLE)
        .fillColor(PDF_COLORS.muted)
        .text('Belum ada data pesanan menu pada periode ini.', leftX + 10, cursorY + 7, {
          width: pageWidth - 20,
        });
      cursorY += 23;
    } else {
      const displayedMenus = kpis.topMenus.byOrderCount.slice(0, 6);
      displayedMenus.forEach((menu, index) => {
        const rowH = 20;
        if (cursorY + rowH > PAGE_BOTTOM_LIMIT) {
          cursorY = startNewContentPage(true);
          cursorY = drawMenuFreqHeader(cursorY);
        }
        if (index % 2 === 1) {
          doc.rect(leftX, cursorY, pageWidth, rowH).fill(PDF_COLORS.surface);
        }
        doc
          .moveTo(leftX, cursorY + rowH)
          .lineTo(rightX, cursorY + rowH)
          .lineWidth(0.4)
          .strokeColor(PDF_COLORS.borderSoft)
          .stroke();

        const displayName = truncateTextToWidth(doc, menu.menuName, 222, FONT_BOLD, SIZE_TABLE);
        doc
          .font(FONT_REGULAR)
          .fontSize(SIZE_TABLE)
          .fillColor(PDF_COLORS.muted)
          .text(String(index + 1), leftX, cursorY + 5.5, {
            width: 30,
            align: 'center',
            lineBreak: false,
          })
          .font(index === 0 ? FONT_BOLD : FONT_REGULAR)
          .fillColor(PDF_COLORS.ink)
          .text(displayName, leftX + 34, cursorY + 5.5, { width: 226, lineBreak: false })
          .font(FONT_REGULAR)
          .text(`${formatNumberId(menu.orderCount)}x`, leftX + 264, cursorY + 5.5, {
            width: 66,
            align: 'right',
            lineBreak: false,
          })
          .text(`${formatNumberId(menu.portions)} box`, leftX + 334, cursorY + 5.5, {
            width: 72,
            align: 'right',
            lineBreak: false,
          })
          .font(FONT_BOLD)
          .text(formatRupiah(menu.revenue), leftX + 410, cursorY + 5.5, {
            width: pageWidth - 418,
            align: 'right',
            lineBreak: false,
          });
        cursorY += rowH;
      });

      const sumPortions = displayedMenus.reduce((acc, m) => acc + m.portions, 0);
      const sumRevenue = displayedMenus.reduce((acc, m) => acc + m.revenue, 0);
      const totalRowH = 21;
      doc.rect(leftX, cursorY, pageWidth, totalRowH).fill(PDF_COLORS.surfaceAlt);
      doc
        .moveTo(leftX, cursorY)
        .lineTo(rightX, cursorY)
        .lineWidth(0.85)
        .strokeColor(PDF_COLORS.maroon)
        .stroke();
      doc
        .moveTo(leftX, cursorY + totalRowH)
        .lineTo(rightX, cursorY + totalRowH)
        .lineWidth(0.8)
        .strokeColor(PDF_COLORS.border)
        .stroke();
      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_TABLE)
        .fillColor(PDF_COLORS.maroonInk)
        .text(`Subtotal (${displayedMenus.length} Menu Teratas)`, leftX + 34, cursorY + 6, {
          width: 226,
          lineBreak: false,
        })
        .text(`${formatNumberId(sumPortions)} box`, leftX + 334, cursorY + 6, {
          width: 72,
          align: 'right',
          lineBreak: false,
        })
        .text(formatRupiah(sumRevenue), leftX + 410, cursorY + 6, {
          width: pageWidth - 418,
          align: 'right',
          lineBreak: false,
        });
      cursorY += totalRowH;
    }

    cursorY += 16;

    // C. TREN BULANAN (BERDASARKAN TANGGAL ACARA)
    markSection('trend');
    cursorY = ensureSpace(110, cursorY);
    cursorY = drawLetterHeading(
      doc,
      leftX,
      cursorY,
      'C',
      'Tren Bulanan (Berdasarkan Tanggal Acara)',
      'Perkembangan jumlah pesanan, porsi, dan proporsi omzet per bulan.',
      pageWidth,
    );

    const drawTrendHeader = (y: number): number => {
      const h = 21;
      doc.rect(leftX, y, pageWidth, h).fill(PDF_COLORS.maroonDeep);
      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_CAPTION)
        .fillColor('#FFFFFF')
        .text('BULAN', leftX + 10, y + 6.5, { width: 68, lineBreak: false })
        .text('PESANAN', leftX + 80, y + 6.5, { width: 52, align: 'right', lineBreak: false })
        .text('PORSI', leftX + 136, y + 6.5, { width: 64, align: 'right', lineBreak: false })
        .text('PROPORSI OMZET', leftX + 212, y + 6.5, { width: 132, lineBreak: false })
        .text('SHARE %', leftX + 348, y + 6.5, { width: 48, align: 'right', lineBreak: false })
        .text('NILAI OMZET', leftX + 400, y + 6.5, {
          width: pageWidth - 408,
          align: 'right',
          lineBreak: false,
        });
      return y + h;
    };

    cursorY = drawTrendHeader(cursorY);
    if (overview.trend.length === 0) {
      doc.rect(leftX, cursorY, pageWidth, 23).fill(PDF_COLORS.surface);
      doc
        .moveTo(leftX, cursorY + 23)
        .lineTo(rightX, cursorY + 23)
        .lineWidth(0.5)
        .strokeColor(PDF_COLORS.border)
        .stroke();
      doc
        .font(FONT_ITALIC)
        .fontSize(SIZE_TABLE)
        .fillColor(PDF_COLORS.muted)
        .text('Belum ada data tren bulanan pada periode ini.', leftX + 10, cursorY + 7, {
          width: pageWidth - 20,
        });
      cursorY += 23;
    } else {
      const maxTrendRev = Math.max(1, ...overview.trend.map((pt: TrendPointDto) => pt.revenue));
      const totalTrendRev = overview.trend.reduce((acc, pt) => acc + pt.revenue, 0);
      const totalTrendOrders = overview.trend.reduce((acc, pt) => acc + pt.orders, 0);
      const totalTrendPortions = overview.trend.reduce((acc, pt) => acc + pt.portions, 0);

      overview.trend.forEach((point, index) => {
        const rowH = 19.5;
        if (cursorY + rowH > PAGE_BOTTOM_LIMIT) {
          cursorY = startNewContentPage(true);
          cursorY = drawTrendHeader(cursorY);
        }
        if (index % 2 === 1) {
          doc.rect(leftX, cursorY, pageWidth, rowH).fill(PDF_COLORS.surface);
        }
        doc
          .moveTo(leftX, cursorY + rowH)
          .lineTo(rightX, cursorY + rowH)
          .lineWidth(0.4)
          .strokeColor(PDF_COLORS.borderSoft)
          .stroke();

        const revShare = totalTrendRev > 0 ? (point.revenue / totalTrendRev) * 100 : 0;

        doc
          .font(FONT_BOLD)
          .fontSize(SIZE_TABLE)
          .fillColor(PDF_COLORS.ink)
          .text(formatMonthPeriodLabel(point.period), leftX + 10, cursorY + 5.5, {
            width: 68,
            lineBreak: false,
          })
          .font(FONT_REGULAR)
          .text(formatNumberId(point.orders), leftX + 80, cursorY + 5.5, {
            width: 52,
            align: 'right',
            lineBreak: false,
          })
          .text(`${formatNumberId(point.portions)} box`, leftX + 136, cursorY + 5.5, {
            width: 64,
            align: 'right',
            lineBreak: false,
          });

        const barTrackX = leftX + 212;
        const barTrackW = 130;
        const barTrackY = cursorY + 6.5;
        doc.roundedRect(barTrackX, barTrackY, barTrackW, 6, 3).fill(PDF_COLORS.surfaceAlt);
        const revRatio = clampRatio(point.revenue / maxTrendRev);
        if (revRatio > 0) {
          doc
            .roundedRect(barTrackX, barTrackY, Math.max(6, barTrackW * revRatio), 6, 3)
            .fill(PDF_COLORS.maroon);
        }

        doc
          .font(FONT_REGULAR)
          .fontSize(SIZE_CAPTION)
          .fillColor(PDF_COLORS.muted)
          .text(`${formatNumberId(revShare, 1)}%`, leftX + 348, cursorY + 5.5, {
            width: 48,
            align: 'right',
            lineBreak: false,
          })
          .font(FONT_BOLD)
          .fontSize(SIZE_TABLE)
          .fillColor(PDF_COLORS.ink)
          .text(formatRupiah(point.revenue), leftX + 400, cursorY + 5.5, {
            width: pageWidth - 408,
            align: 'right',
            lineBreak: false,
          });

        cursorY += rowH;
      });

      const sumRowH = 21;
      cursorY = ensureSpace(sumRowH + 8, cursorY);
      doc.rect(leftX, cursorY, pageWidth, sumRowH).fill(PDF_COLORS.surfaceAlt);
      doc
        .moveTo(leftX, cursorY)
        .lineTo(rightX, cursorY)
        .lineWidth(0.85)
        .strokeColor(PDF_COLORS.maroon)
        .stroke();
      doc
        .moveTo(leftX, cursorY + sumRowH)
        .lineTo(rightX, cursorY + sumRowH)
        .lineWidth(0.8)
        .strokeColor(PDF_COLORS.border)
        .stroke();
      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_TABLE)
        .fillColor(PDF_COLORS.maroonInk)
        .text('Total Tren', leftX + 10, cursorY + 6, { width: 68, lineBreak: false })
        .text(formatNumberId(totalTrendOrders), leftX + 80, cursorY + 6, {
          width: 52,
          align: 'right',
          lineBreak: false,
        })
        .text(`${formatNumberId(totalTrendPortions)} box`, leftX + 136, cursorY + 6, {
          width: 64,
          align: 'right',
          lineBreak: false,
        })
        .text('100,0%', leftX + 348, cursorY + 6, {
          width: 48,
          align: 'right',
          lineBreak: false,
        })
        .text(formatRupiah(totalTrendRev), leftX + 400, cursorY + 6, {
          width: pageWidth - 408,
          align: 'right',
          lineBreak: false,
        });
    }

    // ==================================================================
    // HALAMAN 6: BAB III - SENTIMEN PELANGGAN, AI INSIGHT & PENUTUP
    // ==================================================================
    cursorY = startNewContentPage();
    markSection('insight_page');
    cursorY = drawSectionTitleBlock(doc, {
      x: leftX,
      y: cursorY,
      eyebrow: 'Bab III',
      title: 'Sentimen Pelanggan, AI Insight & Penutup',
      width: pageWidth,
    });

    // A. SENTIMEN PELANGGAN
    markSection('sentiment');
    cursorY = drawLetterHeading(
      doc,
      leftX,
      cursorY,
      'A',
      'Sentimen Pelanggan',
      'Proporsi ulasan positif dan negatif (data primer dipisahkan dari data simulasi).',
      pageWidth,
    );
    cursorY = drawSentimentCard(
      doc,
      overview.sentiment.primary,
      'Ulasan Pelanggan (Data Primer)',
      leftX,
      cursorY,
      pageWidth,
    );
    if (overview.sentiment.synthetic.total > 0) {
      cursorY = drawSentimentCard(
        doc,
        overview.sentiment.synthetic,
        'Ulasan Data Simulasi (Terpisah)',
        leftX,
        cursorY,
        pageWidth,
      );
    }

    cursorY += 12;

    // B. AI BUSINESS INSIGHT
    markSection('insight');
    cursorY = ensureSpace(120, cursorY);
    cursorY = drawLetterHeading(
      doc,
      leftX,
      cursorY,
      'B',
      'AI Business Insight',
      'Ringkasan analitik otomatis sebagai alat bantu evaluasi operasional pengelola.',
      pageWidth,
    );

    if (insight) {
      const innerW = pageWidth - 28;
      if (insight.is_fallback) {
        const fbNote =
          'Mode cadangan: ringkasan ini disusun oleh template deterministik saat layanan model bahasa tidak tersedia.';
        const fbH =
          doc.font(FONT_BOLD).fontSize(SIZE_CAPTION).heightOfString(fbNote, { width: innerW }) + 12;
        cursorY = ensureSpace(fbH + 14, cursorY);
        doc
          .lineWidth(0.55)
          .roundedRect(leftX, cursorY, pageWidth, fbH, 4)
          .fillAndStroke(PDF_COLORS.warningBg, PDF_COLORS.warningBorder);
        doc
          .font(FONT_BOLD)
          .fontSize(SIZE_CAPTION)
          .fillColor(PDF_COLORS.warningText)
          .text(fbNote, leftX + 12, cursorY + 6, { width: innerW });
        cursorY += fbH + 8;
      }

      const summaryH =
        doc
          .font(FONT_REGULAR)
          .fontSize(SIZE_BODY)
          .heightOfString(insight.executive_summary, { width: innerW, lineGap: 2.2 }) + 28;
      cursorY = ensureSpace(summaryH + 10, cursorY);
      doc
        .lineWidth(0.6)
        .roundedRect(leftX, cursorY, pageWidth, summaryH, 4)
        .fillAndStroke(PDF_COLORS.surface, PDF_COLORS.border);

      doc
        .font(FONT_BOLD)
        .fontSize(SIZE_CAPTION)
        .fillColor(PDF_COLORS.maroon)
        .text('RINGKASAN EKSEKUTIF', leftX + 14, cursorY + 10, {
          width: 200,
          characterSpacing: 0.7,
          lineBreak: false,
        });
      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_CAPTION)
        .fillColor(PDF_COLORS.muted)
        .text(`Model: ${insight.model_used}`, leftX + pageWidth - 180, cursorY + 10, {
          width: 166,
          align: 'right',
          lineBreak: false,
        });

      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_BODY)
        .fillColor(PDF_COLORS.ink)
        .text(insight.executive_summary, leftX + 14, cursorY + 23, {
          width: innerW,
          lineGap: 2.2,
        });
      cursorY += summaryH + 14;

      const hasHighlights = insight.key_highlights.length > 0;
      const hasRecs = insight.operational_recommendations.length > 0;

      if (hasHighlights && hasRecs) {
        const colGap = 18;
        const halfW = (pageWidth - colGap) / 2;
        const measureListH = (items: readonly string[]) =>
          items.reduce(
            (sum, item) =>
              sum +
              doc
                .font(FONT_REGULAR)
                .fontSize(SIZE_TABLE)
                .heightOfString(item, { width: halfW - 18, lineGap: 2 }) +
              6,
            20,
          );
        const pairH = Math.max(
          measureListH(insight.key_highlights),
          measureListH(insight.operational_recommendations),
        );

        if (pairH <= 230) {
          cursorY = ensureSpace(pairH + 10, cursorY);
          const colTopY = cursorY;

          doc
            .font(FONT_BOLD)
            .fontSize(SIZE_TABLE)
            .fillColor(PDF_COLORS.maroonInk)
            .text('SOROTAN UTAMA', leftX, colTopY, { width: halfW, lineBreak: false });
          doc
            .moveTo(leftX, colTopY + 13)
            .lineTo(leftX + halfW, colTopY + 13)
            .lineWidth(0.55)
            .strokeColor(PDF_COLORS.border)
            .stroke();

          let ly = colTopY + 20;
          for (const highlight of insight.key_highlights) {
            const h =
              doc
                .font(FONT_REGULAR)
                .fontSize(SIZE_TABLE)
                .heightOfString(highlight, { width: halfW - 14, lineGap: 2 }) + 6;
            doc.circle(leftX + 3, ly + 4.5, 2.2).fill(PDF_COLORS.gold);
            doc
              .font(FONT_REGULAR)
              .fontSize(SIZE_TABLE)
              .fillColor(PDF_COLORS.inkSecondary)
              .text(highlight, leftX + 12, ly, { width: halfW - 14, lineGap: 2 });
            ly += h;
          }

          const rx = leftX + halfW + colGap;
          doc
            .font(FONT_BOLD)
            .fontSize(SIZE_TABLE)
            .fillColor(PDF_COLORS.maroonInk)
            .text('REKOMENDASI OPERASIONAL', rx, colTopY, { width: halfW, lineBreak: false });
          doc
            .moveTo(rx, colTopY + 13)
            .lineTo(rx + halfW, colTopY + 13)
            .lineWidth(0.55)
            .strokeColor(PDF_COLORS.border)
            .stroke();

          let ry = colTopY + 20;
          insight.operational_recommendations.forEach((rec, idx) => {
            const h =
              doc
                .font(FONT_REGULAR)
                .fontSize(SIZE_TABLE)
                .heightOfString(rec, { width: halfW - 18, lineGap: 2 }) + 6;
            doc
              .font(FONT_BOLD)
              .fontSize(SIZE_TABLE)
              .fillColor(PDF_COLORS.maroon)
              .text(`${idx + 1}.`, rx, ry, { width: 14, lineBreak: false });
            doc
              .font(FONT_REGULAR)
              .fontSize(SIZE_TABLE)
              .fillColor(PDF_COLORS.inkSecondary)
              .text(rec, rx + 15, ry, { width: halfW - 17, lineGap: 2 });
            ry += h;
          });

          cursorY = Math.max(ly, ry) + 12;
        } else {
          for (const highlight of insight.key_highlights) {
            const h =
              doc
                .font(FONT_REGULAR)
                .fontSize(SIZE_BODY)
                .heightOfString(highlight, { width: pageWidth - 16, lineGap: 2 }) + 6;
            cursorY = ensureSpace(h + 4, cursorY);
            doc.circle(leftX + 3, cursorY + 4.5, 2.2).fill(PDF_COLORS.gold);
            doc
              .font(FONT_REGULAR)
              .fontSize(SIZE_BODY)
              .fillColor(PDF_COLORS.inkSecondary)
              .text(highlight, leftX + 12, cursorY, { width: pageWidth - 16, lineGap: 2 });
            cursorY += h;
          }
          cursorY += 6;
          insight.operational_recommendations.forEach((rec, idx) => {
            const h =
              doc
                .font(FONT_REGULAR)
                .fontSize(SIZE_BODY)
                .heightOfString(rec, { width: pageWidth - 20, lineGap: 2 }) + 6;
            cursorY = ensureSpace(h + 4, cursorY);
            doc
              .font(FONT_BOLD)
              .fontSize(SIZE_BODY)
              .fillColor(PDF_COLORS.maroon)
              .text(`${idx + 1}.`, leftX, cursorY, { width: 14, lineBreak: false });
            doc
              .font(FONT_REGULAR)
              .fontSize(SIZE_BODY)
              .fillColor(PDF_COLORS.inkSecondary)
              .text(rec, leftX + 16, cursorY, { width: pageWidth - 18, lineGap: 2 });
            cursorY += h;
          });
          cursorY += 10;
        }
      } else if (hasHighlights) {
        for (const highlight of insight.key_highlights) {
          const h =
            doc
              .font(FONT_REGULAR)
              .fontSize(SIZE_BODY)
              .heightOfString(highlight, { width: pageWidth - 16, lineGap: 2 }) + 6;
          cursorY = ensureSpace(h + 4, cursorY);
          doc.circle(leftX + 3, cursorY + 4.5, 2.2).fill(PDF_COLORS.gold);
          doc
            .font(FONT_REGULAR)
            .fontSize(SIZE_BODY)
            .fillColor(PDF_COLORS.inkSecondary)
            .text(highlight, leftX + 12, cursorY, { width: pageWidth - 16, lineGap: 2 });
          cursorY += h;
        }
        cursorY += 10;
      } else if (hasRecs) {
        insight.operational_recommendations.forEach((rec, idx) => {
          const h =
            doc
              .font(FONT_REGULAR)
              .fontSize(SIZE_BODY)
              .heightOfString(rec, { width: pageWidth - 20, lineGap: 2 }) + 6;
          cursorY = ensureSpace(h + 4, cursorY);
          doc
            .font(FONT_BOLD)
            .fontSize(SIZE_BODY)
            .fillColor(PDF_COLORS.maroon)
            .text(`${idx + 1}.`, leftX, cursorY, { width: 14, lineBreak: false });
          doc
            .font(FONT_REGULAR)
            .fontSize(SIZE_BODY)
            .fillColor(PDF_COLORS.inkSecondary)
            .text(rec, leftX + 16, cursorY, { width: pageWidth - 18, lineGap: 2 });
          cursorY += h;
        });
        cursorY += 10;
      }
    } else {
      const notice =
        input.insightNotice ?? 'Narasi AI Business Insight tidak disertakan pada ekspor ini.';
      const boxH =
        doc
          .font(FONT_REGULAR)
          .fontSize(SIZE_BODY)
          .heightOfString(notice, {
            width: pageWidth - 24,
          }) + 22;
      cursorY = ensureSpace(boxH + 10, cursorY);
      doc
        .lineWidth(0.6)
        .roundedRect(leftX, cursorY, pageWidth, boxH, 4)
        .fillAndStroke(PDF_COLORS.surface, PDF_COLORS.border);
      doc
        .font(FONT_ITALIC)
        .fontSize(SIZE_BODY)
        .fillColor(PDF_COLORS.muted)
        .text(notice, leftX + 12, cursorY + 11, { width: pageWidth - 24 });
      cursorY += boxH + 16;
    }

    // C. METODOLOGI & PENGESAHAN ELEKTRONIK
    markSection('methodology');
    const disclaimerText =
      'Seluruh angka pada laporan ini dihitung sesuai kontrak KPI DS-02 (data/dictionary/kpi_definitions.md) dan merupakan hasil teramati pada data pesanan yang tersedia, bukan klaim dampak bisnis. Narasi AI Business Insight berfungsi sebagai alat bantu analisis dan perlu ditinjau ulang oleh pengelola sebelum pengambilan keputusan operasional.';
    const leftBlockW = 312;
    const rightBlockW = 174;
    const rightBlockX = rightX - rightBlockW;
    const disclaimerH = doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_CAPTION)
      .heightOfString(disclaimerText, { width: leftBlockW, lineGap: 1.8 });
    const closingNeeded = Math.max(96, disclaimerH + 46);

    cursorY = ensureSpace(closingNeeded, cursorY + 4);
    cursorY = drawLetterHeading(
      doc,
      leftX,
      cursorY,
      'C',
      'Metodologi & Pengesahan',
      undefined,
      pageWidth,
    );

    const splitY = cursorY;
    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_CAPTION)
      .fillColor(PDF_COLORS.inkSecondary)
      .text(disclaimerText, leftX, splitY, { width: leftBlockW, lineGap: 1.8, align: 'justify' });

    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_CAPTION)
      .fillColor(PDF_COLORS.muted)
      .text('Disahkan Secara Elektronik,', rightBlockX, splitY, {
        width: rightBlockW,
        align: 'center',
      });

    const sigLineY = splitY + 40;
    doc
      .moveTo(rightBlockX + 16, sigLineY)
      .lineTo(rightBlockX + rightBlockW - 16, sigLineY)
      .lineWidth(0.75)
      .strokeColor(PDF_COLORS.gold)
      .stroke();

    doc
      .font(FONT_BOLD)
      .fontSize(SIZE_BODY)
      .fillColor(PDF_COLORS.maroonInk)
      .text(`Admin ${BUSINESS_NAME}`, rightBlockX, sigLineY + 7, {
        width: rightBlockW,
        align: 'center',
      });

    doc
      .font(FONT_REGULAR)
      .fontSize(SIZE_CAPTION)
      .fillColor(PDF_COLORS.muted)
      .text(formatWibTimestamp(input.generatedAt), rightBlockX, sigLineY + 20, {
        width: rightBlockW,
        align: 'center',
      });

    // ==================================================================
    // BUFFERED POST-PASS: DYNAMIC TOC LEADERS & SINGLE FOOTER PAGE NUMBER
    // ==================================================================
    const pageRange = doc.bufferedPageRange();
    const totalPages = pageRange.count;

    // 1. Fill exact dynamic page numbers + clean dotted leader rules on Page 3 (Daftar Isi)
    if (totalPages >= 3) {
      doc.switchToPage(2);
      for (const anchor of tocAnchors) {
        const pageNum = sectionPages.get(anchor.key) ?? 2;
        const pageStr = String(pageNum);

        const leaderEndX = rightX - 30;
        if (leaderEndX > anchor.labelEndX + 12) {
          doc.save();
          doc
            .moveTo(anchor.labelEndX, anchor.y + 8)
            .lineTo(leaderEndX, anchor.y + 8)
            .lineWidth(0.6)
            .dash(1, { space: 3 })
            .strokeColor(PDF_COLORS.border)
            .stroke();
          doc.restore();
        }

        doc
          .font(anchor.indent ? FONT_REGULAR : FONT_BOLD)
          .fontSize(anchor.indent ? SIZE_BODY : 9.5)
          .fillColor(anchor.indent ? PDF_COLORS.inkSecondary : PDF_COLORS.maroonDeep)
          .text(pageStr, rightX - 24, anchor.y, {
            width: 20,
            align: 'right',
            lineBreak: false,
          });
      }
    }

    // 2. Render SINGLE clean page indicator in bottom footer wave (NO duplicate top-right badge)
    const footerTextY = doc.page.height - 20;
    for (let pageIdx = 1; pageIdx < totalPages; pageIdx += 1) {
      doc.switchToPage(pageIdx);
      const displayPageNum = pageIdx + 1;

      doc
        .font(FONT_REGULAR)
        .fontSize(SIZE_CAPTION)
        .fillColor('#F5EFE6')
        .text(
          `${BUSINESS_NAME}  |  Laporan Analitik Bisnis  |  Halaman ${displayPageNum} dari ${totalPages}`,
          leftX,
          footerTextY,
          { width: pageWidth, align: 'left', lineBreak: false },
        );
    }

    doc.end();
  });
}
