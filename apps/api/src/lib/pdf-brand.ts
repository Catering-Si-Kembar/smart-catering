export const PDF_COLORS = {
  maroon: '#8F181B',
  maroonDeep: '#5E1215',
  maroonInk: '#2B1416',
  maroonSoft: '#F6EAEA',
  gold: '#C79645',
  goldLight: '#EBD094',
  goldSoft: '#FBF5E8',
  terracotta: '#B4432C',
  ink: '#1C1917',
  inkSecondary: '#44403C',
  muted: '#57534E',
  border: '#E5E0D8',
  borderSoft: '#EFEAE2',
  surface: '#FAF8F5',
  surfaceAlt: '#F3EEE6',
  success: '#166534',
  successBg: '#ECFDF5',
  successBorder: '#A7F3D0',
  warningText: '#92400E',
  warningBg: '#FFFBEB',
  warningBorder: '#FDE68A',
  dangerText: '#991B1B',
  dangerBg: '#FEF2F2',
  dangerBorder: '#FECACA',
} as const;

export const ID_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export function formatDateLongId(value: string | Date | null): string {
  if (!value) {
    return '-';
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value : '-';
  }
  const day = date.getUTCDate();
  const month = ID_MONTHS[date.getUTCMonth()] ?? String(date.getUTCMonth() + 1);
  const year = date.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Draws a single upward semicircular arch using cubic Bezier control points
 * matching the signature culinary arch motif on the Catering Si Kembar landing page.
 */
export function traceUpwardArch(
  doc: PDFKit.PDFDocument,
  cx: number,
  cy: number,
  radius: number,
): void {
  const k = 0.55228475 * radius;
  doc
    .moveTo(cx - radius, cy)
    .bezierCurveTo(cx - radius, cy - k, cx - k, cy - radius, cx, cy - radius)
    .bezierCurveTo(cx + k, cy - radius, cx + radius, cy - k, cx + radius, cy);
}

/**
 * Draws a 4-point culinary diamond accent matching the landing arch pattern SVG.
 */
export function fillDiamond(
  doc: PDFKit.PDFDocument,
  cx: number,
  cy: number,
  halfSize: number,
): void {
  doc
    .moveTo(cx, cy - halfSize)
    .lineTo(cx + halfSize, cy)
    .lineTo(cx, cy + halfSize)
    .lineTo(cx - halfSize, cy)
    .closePath()
    .fill();
}

export interface LandingArchPatternOptions {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly tileW: number;
  readonly tileH: number;
  readonly strokeColor: string;
  readonly strokeOpacity: number;
  readonly diamondColor: string;
  readonly diamondOpacity: number;
}

/**
 * Renders the Catering Si Kembar signature landing arch + gold diamond tile pattern
 * within the current clip region.
 */
export function drawLandingArchPattern(
  doc: PDFKit.PDFDocument,
  options: LandingArchPatternOptions,
): void {
  const {
    x,
    y,
    width,
    height,
    tileW,
    tileH,
    strokeColor,
    strokeOpacity,
    diamondColor,
    diamondOpacity,
  } = options;
  const radius = tileW / 2;
  const diamondHalf = Math.max(1.8, tileW * 0.038);

  doc.save();
  doc.lineWidth(0.75).strokeColor(strokeColor).strokeOpacity(strokeOpacity);
  for (let ty = y - tileH; ty <= y + height + tileH; ty += tileH) {
    for (let tx = x - tileW; tx <= x + width + tileW; tx += tileW) {
      traceUpwardArch(doc, tx + radius, ty + tileH, radius);
      traceUpwardArch(doc, tx, ty + tileH / 2, radius);
      traceUpwardArch(doc, tx + tileW, ty + tileH / 2, radius);
    }
  }
  doc.stroke();

  doc.fillColor(diamondColor).fillOpacity(diamondOpacity);
  for (let ty = y - tileH; ty <= y + height + tileH; ty += tileH) {
    for (let tx = x - tileW; tx <= x + width + tileW; tx += tileW) {
      fillDiamond(doc, tx + radius, ty + tileH * 0.23, diamondHalf);
      fillDiamond(doc, tx, ty + tileH * 0.73, diamondHalf);
    }
  }
  doc.restore();
}

export function drawBrandHeaderChrome(
  doc: PDFKit.PDFDocument,
  options: { readonly bandHeight: number; readonly drawBottomRule?: boolean },
): void {
  const w = doc.page.width;
  const { bandHeight, drawBottomRule = false } = options;

  doc.save();
  doc.rect(0, 0, w, bandHeight).clip();
  doc.rect(0, 0, w, bandHeight).fill(PDF_COLORS.surface);
  drawLandingArchPattern(doc, {
    x: 0,
    y: 0,
    width: w,
    height: bandHeight,
    tileW: 56,
    tileH: 34,
    strokeColor: PDF_COLORS.maroon,
    strokeOpacity: 0.065,
    diamondColor: PDF_COLORS.gold,
    diamondOpacity: 0.2,
  });
  doc.restore();

  doc.rect(0, 0, w, 4).fill(PDF_COLORS.maroon);
  doc.rect(0, 4, w, 1.5).fill(PDF_COLORS.gold);

  if (drawBottomRule) {
    doc
      .moveTo(0, bandHeight)
      .lineTo(w, bandHeight)
      .lineWidth(0.75)
      .strokeColor(PDF_COLORS.border)
      .stroke();
  }
}

export function drawBrandFooterWave(doc: PDFKit.PDFDocument): void {
  const w = doc.page.width;
  const h = doc.page.height;
  const waveBaseY = h - 54;

  doc.save();
  doc
    .moveTo(w * 0.34, h - 18)
    .bezierCurveTo(w * 0.56, h - 46, w * 0.78, h - 56, w, h - 42)
    .lineTo(w, h)
    .lineTo(w * 0.34, h)
    .closePath()
    .fill(PDF_COLORS.gold);

  doc
    .moveTo(w * 0.42, h - 12)
    .bezierCurveTo(w * 0.64, h - 38, w * 0.82, h - 44, w, h - 31)
    .lineTo(w, h)
    .lineTo(w * 0.42, h)
    .closePath()
    .fill(PDF_COLORS.maroon);

  doc
    .moveTo(0, waveBaseY)
    .bezierCurveTo(w * 0.22, h - 14, w * 0.56, h - 48, w, h - 18)
    .lineTo(w, h)
    .lineTo(0, h)
    .closePath()
    .clip();

  doc.rect(0, h - 62, w, 62).fill(PDF_COLORS.maroonDeep);
  drawLandingArchPattern(doc, {
    x: 0,
    y: h - 62,
    width: w,
    height: 62,
    tileW: 48,
    tileH: 29,
    strokeColor: '#FFFFFF',
    strokeOpacity: 0.12,
    diamondColor: PDF_COLORS.goldLight,
    diamondOpacity: 0.28,
  });
  doc.restore();
}

export function drawPageBrandChrome(doc: PDFKit.PDFDocument, isFirstPage: boolean): void {
  drawBrandHeaderChrome(doc, { bandHeight: isFirstPage ? 86 : 26 });
  drawBrandFooterWave(doc);
}

/**
 * Clean corporate section title block without left accent bars or top-right badges:
 * uppercase eyebrow, bold title, and a crisp horizontal divider line.
 */
export function drawSectionTitleBlock(
  doc: PDFKit.PDFDocument,
  options: {
    readonly x: number;
    readonly y: number;
    readonly title: string;
    readonly eyebrow?: string;
    readonly width?: number;
  },
): number {
  const { x, y, title, eyebrow, width = 507 } = options;

  if (eyebrow) {
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor(PDF_COLORS.gold)
      .text(eyebrow.toUpperCase(), x, y, {
        width,
        characterSpacing: 1.2,
        lineBreak: false,
      });
  }

  const titleY = eyebrow ? y + 13 : y;
  doc
    .font('Helvetica-Bold')
    .fontSize(15)
    .fillColor(PDF_COLORS.maroonInk)
    .text(title.toUpperCase(), x, titleY, {
      width,
      lineBreak: false,
    });

  const ruleY = titleY + 23;
  doc
    .moveTo(x, ruleY)
    .lineTo(x + width, ruleY)
    .lineWidth(0.75)
    .strokeColor(PDF_COLORS.border)
    .stroke();
  doc
    .moveTo(x, ruleY)
    .lineTo(x + 72, ruleY)
    .lineWidth(1.5)
    .strokeColor(PDF_COLORS.maroon)
    .stroke();

  return ruleY + 16;
}
