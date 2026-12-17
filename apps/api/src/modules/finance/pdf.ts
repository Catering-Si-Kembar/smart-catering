import PDFDocument from 'pdfkit';
import { resolveBusinessLogoPath } from '../../lib/pdf-logo.js';
import type {
  FinanceConfig,
  InvoiceDetailDto,
  OrderStatus,
  PaymentStatus,
  PaymentType,
} from './types.js';

const COLOR_MAROON = '#8F181B';
const COLOR_MAROON_DEEP = '#5E1215';
const COLOR_MAROON_INK = '#2B1416';
const COLOR_GOLD = '#C79645';
const COLOR_GOLD_LIGHT = '#EBD094';
const COLOR_INK = '#1C1917';
const COLOR_INK_SECONDARY = '#44403C';
const COLOR_MUTED = '#57534E';
const COLOR_BORDER = '#E5E0D8';
const COLOR_BORDER_SOFT = '#EFEAE2';
const COLOR_SURFACE = '#FAF8F5';
const COLOR_SUCCESS = '#166534';

const ID_MONTHS = [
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

export function formatRupiah(amount: number): string {
  const absolute = Math.abs(Math.trunc(amount));
  const formatted = absolute.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

function formatDateLongId(isoString: string | null): string {
  if (!isoString) {
    return '-';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  const day = date.getUTCDate();
  const month = ID_MONTHS[date.getUTCMonth()] ?? String(date.getUTCMonth() + 1);
  const year = date.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

function formatDateShortId(isoString: string | null): string {
  if (!isoString) {
    return '-';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

function formatPaymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case 'PAID':
      return 'LUNAS';
    case 'PARTIALLY_PAID':
      return 'DP TERCATAT';
    case 'UNPAID':
      return 'BELUM BAYAR';
  }
}

function formatOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'DRAFT':
      return 'Draft';
    case 'CONFIRMED':
      return 'Terkonfirmasi';
    case 'IN_PREPARATION':
      return 'Dalam Persiapan';
    case 'READY':
      return 'Siap Antar';
    case 'DELIVERED':
      return 'Terkirim';
    case 'CANCELLED':
      return 'Dibatalkan';
  }
}

function getPaymentStatusColors(status: PaymentStatus): {
  bg: string;
  border: string;
  text: string;
} {
  switch (status) {
    case 'PAID':
      return { bg: '#ECFDF5', border: '#A7F3D0', text: COLOR_SUCCESS };
    case 'PARTIALLY_PAID':
      return { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E' };
    case 'UNPAID':
      return { bg: '#FEF2F2', border: '#FECACA', text: '#991B1B' };
  }
}

function formatPaymentTypeLabel(type: PaymentType): string {
  return type === 'DOWN_PAYMENT' ? 'Uang Muka (DP)' : 'Pelunasan';
}

export function sanitizeInvoiceFilename(invoiceNumber: string): string {
  const safe = invoiceNumber.replace(/[^a-zA-Z0-9._-]/g, '-');
  return `invoice-${safe}.pdf`;
}

export function formatPaymentMethodLabel(method: string): string {
  const normalized = method.trim().toUpperCase();
  const map: Record<string, string> = {
    CASH: 'Tunai (Cash)',
    TUNAI: 'Tunai (Cash)',
    TRANSFER_BCA: 'Transfer Bank BCA',
    TRANSFER_MANDIRI: 'Transfer Bank Mandiri',
    TRANSFER_BRI: 'Transfer Bank BRI',
    TRANSFER_BANK: 'Transfer Bank',
    QRIS: 'QRIS',
    EWALLET: 'E-Wallet',
  };
  return map[normalized] ?? method;
}

/**
 * Draws a single upward semicircular arch using exact cubic Bezier control points
 * matching the signature culinary arch motif on the Catering Si Kembar landing page.
 */
function traceUpwardArch(doc: PDFKit.PDFDocument, cx: number, cy: number, radius: number): void {
  const k = 0.55228475 * radius;
  doc
    .moveTo(cx - radius, cy)
    .bezierCurveTo(cx - radius, cy - k, cx - k, cy - radius, cx, cy - radius)
    .bezierCurveTo(cx + k, cy - radius, cx + radius, cy - k, cx + radius, cy);
}

/**
 * Draws a small 4-point culinary diamond accent matching the landing arch pattern SVG.
 */
function fillDiamond(doc: PDFKit.PDFDocument, cx: number, cy: number, halfSize: number): void {
  doc
    .moveTo(cx, cy - halfSize)
    .lineTo(cx + halfSize, cy)
    .lineTo(cx, cy + halfSize)
    .lineTo(cx - halfSize, cy)
    .closePath()
    .fill();
}

/**
 * Renders the Catering Si Kembar signature landing arch + gold diamond tile pattern
 * within an active clip region.
 */
function drawLandingArchPattern(
  doc: PDFKit.PDFDocument,
  options: {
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
  },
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

/**
 * Draws the subtle top landing-arch header wash and bottom sculptural double-wave
 * footer inspired by the corporate reference layout and Catering Si Kembar brand motif.
 */
function drawPageBrandChrome(doc: PDFKit.PDFDocument, isFirstPage: boolean): void {
  const w = doc.page.width;
  const h = doc.page.height;

  // 1. Subtle top landing arch band (refined & airy so header typography stays ultra-crisp)
  const topBandH = isFirstPage ? 86 : 26;
  doc.save();
  doc.rect(0, 0, w, topBandH).clip();
  doc.rect(0, 0, w, topBandH).fill(COLOR_SURFACE);
  drawLandingArchPattern(doc, {
    x: 0,
    y: 0,
    width: w,
    height: topBandH,
    tileW: 56,
    tileH: 34,
    strokeColor: COLOR_MAROON,
    strokeOpacity: 0.065,
    diamondColor: COLOR_GOLD,
    diamondOpacity: 0.2,
  });
  doc.restore();

  // Crisp top brand hairline
  doc.rect(0, 0, w, 4).fill(COLOR_MAROON);
  doc.rect(0, 4, w, 1.5).fill(COLOR_GOLD);

  // 2. Sculptural bottom double-wave ribbon with embedded landing arch pattern
  const waveBaseY = h - 54;

  // Gold ribbon sweeping behind the main maroon wave on the right half
  doc.save();
  doc
    .moveTo(w * 0.34, h - 18)
    .bezierCurveTo(w * 0.56, h - 46, w * 0.78, h - 56, w, h - 42)
    .lineTo(w, h)
    .lineTo(w * 0.34, h)
    .closePath()
    .fill(COLOR_GOLD);

  // Crisp warm maroon highlight ribbon tucked between gold and deep wave
  doc
    .moveTo(w * 0.42, h - 12)
    .bezierCurveTo(w * 0.64, h - 38, w * 0.82, h - 44, w, h - 31)
    .lineTo(w, h)
    .lineTo(w * 0.42, h)
    .closePath()
    .fill(COLOR_MAROON);

  // Main deep maroon wave sweeping cleanly from left to right with landing arch pattern inside
  doc
    .moveTo(0, waveBaseY)
    .bezierCurveTo(w * 0.22, h - 14, w * 0.56, h - 48, w, h - 18)
    .lineTo(w, h)
    .lineTo(0, h)
    .closePath()
    .clip();

  doc.rect(0, h - 62, w, 62).fill(COLOR_MAROON_DEEP);
  drawLandingArchPattern(doc, {
    x: 0,
    y: h - 62,
    width: w,
    height: 62,
    tileW: 48,
    tileH: 29,
    strokeColor: '#FFFFFF',
    strokeOpacity: 0.12,
    diamondColor: COLOR_GOLD_LIGHT,
    diamondOpacity: 0.28,
  });
  doc.restore();
}

export function renderInvoicePdfBuffer(
  invoice: InvoiceDetailDto,
  config: FinanceConfig,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 44,
      info: {
        Title: `Invoice ${invoice.invoiceNumber}`,
        Author: config.businessName,
        Subject: `Invoice Penjualan ${invoice.orderNumber}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', (error: Error) => {
      reject(error);
    });

    const fullWidth = doc.page.width;
    const leftX = doc.page.margins.left;
    const pageWidth = fullWidth - doc.page.margins.left - doc.page.margins.right;
    const rightX = leftX + pageWidth;
    const pageBottomLimit = doc.page.height - 76;

    const ensureSpace = (neededHeight: number, currentY: number): number => {
      if (currentY + neededHeight <= pageBottomLimit) {
        return currentY;
      }
      doc.addPage();
      drawPageBrandChrome(doc, false);
      return 42;
    };

    // Draw first-page header pattern & bottom sculptural wave
    drawPageBrandChrome(doc, true);

    // ------------------------------------------------------------------
    // 1. HEADER: Brand Identity (Left) + INVOICE PENJUALAN (Right)
    // ------------------------------------------------------------------
    const headerTopY = 22;
    const logoPath = resolveBusinessLogoPath();
    const logoSize = 46;
    const brandTextX = logoPath ? leftX + logoSize + 12 : leftX;

    if (logoPath) {
      doc.image(logoPath, leftX, headerTopY + 3, { width: logoSize, height: logoSize });
    }

    doc
      .font('Helvetica-Bold')
      .fontSize(17)
      .fillColor(COLOR_MAROON_INK)
      .text(config.businessName, brandTextX, headerTopY + 12, { width: 250 });

    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLOR_MUTED)
      .text('Layanan Katering Harian, Nasi Boks & Prasmanan', brandTextX, headerTopY + 33, {
        width: 250,
      });

    doc
      .font('Helvetica-Bold')
      .fontSize(25)
      .fillColor(COLOR_MAROON_INK)
      .text('INVOICE', leftX, headerTopY + 1, { width: pageWidth, align: 'right' });

    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor(COLOR_MAROON)
      .text('PENJUALAN', leftX, headerTopY + 30, {
        width: pageWidth,
        align: 'right',
        characterSpacing: 1.5,
      });

    // Hairline separating the header band from body
    doc.moveTo(0, 86).lineTo(fullWidth, 86).lineWidth(0.75).strokeColor(COLOR_BORDER).stroke();

    // ------------------------------------------------------------------
    // 2. COMPANY DETAILS (Left) + INVOICE METADATA (Right)
    // ------------------------------------------------------------------
    const metaStartY = 100;
    const leftMetaW = 248;

    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLOR_INK_SECONDARY)
      .text(config.businessAddress, leftX, metaStartY, { width: leftMetaW, lineGap: 2 });

    let leftMetaBottomY = doc.y + 4;
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLOR_INK_SECONDARY)
      .text(`Telp / WA: ${config.businessPhone}`, leftX, leftMetaBottomY, { width: leftMetaW });
    leftMetaBottomY = doc.y + 8;

    // Clean inline status pill under company contact
    const statusColors = getPaymentStatusColors(invoice.paymentStatus);
    const statusLabel = formatPaymentStatusLabel(invoice.paymentStatus);
    doc.font('Helvetica-Bold').fontSize(8);
    const badgeW = doc.widthOfString(statusLabel) + 18;
    doc
      .roundedRect(leftX, leftMetaBottomY, badgeW, 18, 9)
      .fillAndStroke(statusColors.bg, statusColors.border);
    doc.fillColor(statusColors.text).text(statusLabel, leftX + 9, leftMetaBottomY + 5, {
      lineBreak: false,
    });
    leftMetaBottomY += 22;

    const metaLabelX = rightX - 208;
    const metaLabelW = 84;
    const metaValueX = rightX - 118;
    const metaValueW = 118;
    const metaRows: readonly [string, string, boolean][] = [
      ['No. Invoice:', invoice.invoiceNumber, true],
      ['No. Pesanan:', invoice.orderNumber, true],
      ['Tanggal:', formatDateLongId(invoice.issuedAt), false],
      ['Jatuh Tempo:', formatDateLongId(invoice.dueDate), false],
    ];

    let rightMetaY = metaStartY;
    for (const [label, value, isBold] of metaRows) {
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLOR_MUTED)
        .text(label, metaLabelX, rightMetaY, { width: metaLabelW, align: 'left' });
      doc
        .font(isBold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9)
        .fillColor(COLOR_INK)
        .text(value, metaValueX, rightMetaY, { width: metaValueW, align: 'right' });
      rightMetaY += 15;
    }

    let cursorY = Math.max(leftMetaBottomY, rightMetaY) + 10;
    doc
      .moveTo(leftX, cursorY)
      .lineTo(rightX, cursorY)
      .lineWidth(0.75)
      .strokeColor(COLOR_BORDER)
      .stroke();

    // ------------------------------------------------------------------
    // 3. BILL TO (Left) + EVENT SCHEDULE (Right)
    // ------------------------------------------------------------------
    cursorY += 14;
    const billColW = 278;
    const eventColX = leftX + billColW + 24;
    const eventColW = rightX - eventColX;

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(COLOR_MAROON)
      .text('Ditagihkan Kepada:', leftX, cursorY, { width: billColW });
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(COLOR_MAROON)
      .text('Detail Acara:', eventColX, cursorY, { width: eventColW });

    const subRuleY = cursorY + 14;
    doc
      .moveTo(leftX, subRuleY)
      .lineTo(leftX + billColW, subRuleY)
      .lineWidth(0.5)
      .strokeColor(COLOR_BORDER_SOFT)
      .stroke();
    doc
      .moveTo(eventColX, subRuleY)
      .lineTo(rightX, subRuleY)
      .lineWidth(0.5)
      .strokeColor(COLOR_BORDER_SOFT)
      .stroke();

    let billY = subRuleY + 7;
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor(COLOR_INK)
      .text(invoice.customerName, leftX, billY, { width: billColW });
    billY = doc.y + 3;

    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLOR_INK_SECONDARY)
      .text(invoice.deliveryAddress || '-', leftX, billY, { width: billColW, lineGap: 1.5 });
    billY = doc.y + 3;

    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLOR_MUTED)
      .text(`Telp / WA: ${invoice.customerPhone ?? '-'}`, leftX, billY, { width: billColW });
    billY = doc.y;

    const eventLabelW = 78;
    const eventValX = eventColX + eventLabelW;
    const eventValW = eventColW - eventLabelW;
    const eventRows: readonly [string, string][] = [
      ['Tanggal Acara', formatDateLongId(invoice.eventDate)],
      ['Waktu Acara', invoice.eventTime || '-'],
      ['Status Pesanan', formatOrderStatusLabel(invoice.orderStatus)],
    ];

    let eventY = subRuleY + 7;
    for (const [label, value] of eventRows) {
      doc
        .font('Helvetica')
        .fontSize(8.8)
        .fillColor(COLOR_MUTED)
        .text(`${label}:`, eventColX, eventY, { width: eventLabelW });
      doc
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .fillColor(COLOR_INK)
        .text(value, eventValX, eventY, { width: eventValW, align: 'right' });
      eventY += 14.5;
    }

    cursorY = Math.max(billY, eventY) + 18;

    // ------------------------------------------------------------------
    // 4. ORDER ITEMS TABLE (Clean Industry-Standard Grid)
    // ------------------------------------------------------------------
    const colNoW = 34;
    const colQtyW = 50;
    const colUnitW = 98;
    const colTotalW = 104;
    const colDescW = pageWidth - colNoW - colQtyW - colUnitW - colTotalW;

    const colNoX = leftX;
    const colDescX = colNoX + colNoW;
    const colQtyX = colDescX + colDescW;
    const colUnitX = colQtyX + colQtyW;
    const colTotalX = colUnitX + colUnitW;

    const drawTableHeader = (y: number): number => {
      const headerH = 26;
      doc.rect(leftX, y, pageWidth, headerH).fill(COLOR_MAROON);

      // Subtle vertical column dividers in table header
      doc.save().lineWidth(0.5).strokeColor('#FFFFFF').strokeOpacity(0.24);
      for (const divX of [colDescX, colQtyX, colUnitX, colTotalX]) {
        doc
          .moveTo(divX, y + 4)
          .lineTo(divX, y + headerH - 4)
          .stroke();
      }
      doc.restore();

      doc
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .fillColor('#FFFFFF')
        .text('No.', colNoX, y + 8.5, { width: colNoW, align: 'center' })
        .text('Deskripsi Menu', colDescX + 8, y + 8.5, { width: colDescW - 14 })
        .text('Porsi', colQtyX, y + 8.5, { width: colQtyW, align: 'center' })
        .text('Harga Satuan', colUnitX, y + 8.5, { width: colUnitW - 8, align: 'right' })
        .text('Total', colTotalX, y + 8.5, { width: colTotalW - 8, align: 'right' });

      return y + headerH;
    };

    cursorY = ensureSpace(68, cursorY);
    cursorY = drawTableHeader(cursorY);

    if (invoice.items.length === 0) {
      const emptyH = 26;
      doc.rect(leftX, cursorY, pageWidth, emptyH).fillAndStroke(COLOR_SURFACE, COLOR_BORDER);
      doc
        .font('Helvetica-Oblique')
        .fontSize(9)
        .fillColor(COLOR_MUTED)
        .text('Tidak ada rincian item menu pada pesanan ini.', colDescX + 8, cursorY + 8, {
          width: pageWidth - 50,
        });
      cursorY += emptyH;
    } else {
      invoice.items.forEach((item, index) => {
        const nameHeight = doc
          .font('Helvetica')
          .fontSize(9)
          .heightOfString(item.menuName, { width: colDescW - 16 });
        const noteHeight = item.notes
          ? doc
              .font('Helvetica-Oblique')
              .fontSize(7.8)
              .heightOfString(item.notes, { width: colDescW - 16 }) + 2
          : 0;
        const rowH = Math.max(25, nameHeight + noteHeight + 13);

        if (cursorY + rowH > pageBottomLimit) {
          cursorY = ensureSpace(rowH + 30, cursorY);
          cursorY = drawTableHeader(cursorY);
        }

        const rowBg = index % 2 === 1 ? COLOR_SURFACE : '#FFFFFF';
        doc.lineWidth(0.5).rect(leftX, cursorY, pageWidth, rowH).fillAndStroke(rowBg, COLOR_BORDER);

        // Crisp vertical column hairlines matching reference table
        doc.save().lineWidth(0.45).strokeColor(COLOR_BORDER);
        for (const divX of [colDescX, colQtyX, colUnitX, colTotalX]) {
          doc
            .moveTo(divX, cursorY)
            .lineTo(divX, cursorY + rowH)
            .stroke();
        }
        doc.restore();

        const cellY = cursorY + 7.5;
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(COLOR_INK_SECONDARY)
          .text(String(index + 1), colNoX, cellY, { width: colNoW, align: 'center' });

        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(COLOR_INK)
          .text(item.menuName, colDescX + 8, cellY, { width: colDescW - 16 });

        if (item.notes) {
          doc
            .font('Helvetica-Oblique')
            .fontSize(7.8)
            .fillColor(COLOR_MUTED)
            .text(item.notes, colDescX + 8, doc.y + 1.5, { width: colDescW - 16 });
        }

        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(COLOR_INK)
          .text(String(item.portion), colQtyX, cellY, { width: colQtyW, align: 'center' })
          .text(formatRupiah(item.unitPrice), colUnitX, cellY, {
            width: colUnitW - 8,
            align: 'right',
          })
          .font('Helvetica-Bold')
          .text(formatRupiah(item.subtotal), colTotalX, cellY, {
            width: colTotalW - 8,
            align: 'right',
          });

        cursorY += rowH;
      });
    }

    // ------------------------------------------------------------------
    // 5. RIGHT-ALIGNED SUMMARY BREAKDOWN (Matching Reference Style)
    // ------------------------------------------------------------------
    cursorY = ensureSpace(108, cursorY + 8);
    const summaryW = 242;
    const summaryX = rightX - summaryW;
    const summaryLabelW = 128;
    const summaryValX = summaryX + summaryLabelW;
    const summaryValW = summaryW - summaryLabelW - 10;
    const dpPercentText = `${Math.round(invoice.minDpPercentage * 100)}%`;

    const summaryRows: readonly [string, string, boolean][] = [
      ['Total Tagihan', formatRupiah(invoice.totalAmount), true],
      [`Minimum DP (${dpPercentText})`, formatRupiah(invoice.minDpAmount), false],
      ['Total Terbayar', formatRupiah(invoice.paidAmount), false],
    ];

    let sumY = cursorY;
    for (const [label, value, isBold] of summaryRows) {
      doc
        .font(isBold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9)
        .fillColor(isBold ? COLOR_INK : COLOR_INK_SECONDARY)
        .text(label, summaryX + 10, sumY + 5, { width: summaryLabelW - 10 });
      doc
        .font('Helvetica-Bold')
        .fontSize(9.2)
        .fillColor(COLOR_INK)
        .text(value, summaryValX, sumY + 5, { width: summaryValW, align: 'right' });

      sumY += 20;
      doc
        .moveTo(summaryX, sumY)
        .lineTo(rightX, sumY)
        .lineWidth(0.5)
        .strokeColor(COLOR_BORDER)
        .stroke();
    }

    // Highlighted Total / Balance Due Bar (Maroon when balance remains, Deep Green when paid off)
    sumY += 4;
    const isPaidOff = invoice.remainingBalance <= 0;
    const barColor = isPaidOff ? COLOR_SUCCESS : COLOR_MAROON;
    const barLabel = isPaidOff ? 'SISA TAGIHAN (LUNAS)' : 'SISA TAGIHAN';

    doc.rect(summaryX, sumY, summaryW, 25).fill(barColor);
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#FFFFFF')
      .text(barLabel, summaryX + 10, sumY + 7.5, { width: summaryLabelW - 4 })
      .fontSize(10.5)
      .text(formatRupiah(invoice.remainingBalance), summaryValX, sumY + 7, {
        width: summaryValW,
        align: 'right',
      });

    cursorY = sumY + 38;

    // ------------------------------------------------------------------
    // 6. COMPACT PAYMENT HISTORY (Shown when payments have been recorded)
    // ------------------------------------------------------------------
    if (invoice.payments.length > 0) {
      cursorY = ensureSpace(56, cursorY);
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(COLOR_MAROON)
        .text('Riwayat Pembayaran', leftX, cursorY);
      cursorY += 14;

      const payHeaderH = 20;
      doc
        .lineWidth(0.5)
        .rect(leftX, cursorY, pageWidth, payHeaderH)
        .fillAndStroke(COLOR_SURFACE, COLOR_BORDER);
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(COLOR_MUTED)
        .text('Tanggal', leftX + 8, cursorY + 6, { width: 74 })
        .text('Jenis Pembayaran', leftX + 86, cursorY + 6, { width: 112 })
        .text('Metode', leftX + 202, cursorY + 6, { width: 170 })
        .text('Jumlah', leftX + 376, cursorY + 6, { width: pageWidth - 384, align: 'right' });
      cursorY += payHeaderH;

      for (const payment of invoice.payments) {
        const payNoteH = payment.notes
          ? doc
              .font('Helvetica-Oblique')
              .fontSize(7.6)
              .heightOfString(`Catatan: ${payment.notes}`, { width: pageWidth - 20 }) + 8
          : 0;
        const payRowH = Math.max(22, 20 + payNoteH);
        cursorY = ensureSpace(payRowH + 8, cursorY);

        doc
          .lineWidth(0.45)
          .rect(leftX, cursorY, pageWidth, payRowH)
          .fillAndStroke('#FFFFFF', COLOR_BORDER);

        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor(COLOR_INK)
          .text(formatDateShortId(payment.paidAt), leftX + 8, cursorY + 5.5, { width: 74 })
          .text(formatPaymentTypeLabel(payment.paymentType), leftX + 86, cursorY + 5.5, {
            width: 112,
          })
          .text(formatPaymentMethodLabel(payment.method), leftX + 202, cursorY + 5.5, {
            width: 170,
          })
          .font('Helvetica-Bold')
          .text(formatRupiah(payment.amount), leftX + 376, cursorY + 5.5, {
            width: pageWidth - 384,
            align: 'right',
          });

        if (payment.notes) {
          doc
            .font('Helvetica-Oblique')
            .fontSize(7.6)
            .fillColor(COLOR_MUTED)
            .text(`Catatan: ${payment.notes}`, leftX + 8, cursorY + 18, {
              width: pageWidth - 16,
            });
        }
        cursorY += payRowH;
      }
      cursorY += 16;
    }

    // ------------------------------------------------------------------
    // 7. BOTTOM SPLIT: Payment Info & Notes (Left) + Signatory (Right)
    // ------------------------------------------------------------------
    const leftBlockW = 296;
    const rightBlockW = 186;
    const rightBlockX = rightX - rightBlockW;

    const uniqueMethods = Array.from(
      new Set(invoice.payments.map((p) => formatPaymentMethodLabel(p.method))),
    );
    const methodLine =
      uniqueMethods.length > 0
        ? `Metode tercatat: ${uniqueMethods.join(', ')}`
        : 'Belum ada pembayaran yang tercatat.';

    const bankH = doc
      .font('Helvetica')
      .fontSize(8.6)
      .heightOfString(config.bankAccountInfo, { width: leftBlockW });
    const termsH = doc
      .font('Helvetica')
      .fontSize(8.2)
      .heightOfString(config.paymentTerms, { width: leftBlockW });
    const footerBlockNeeded = Math.max(104, 18 + bankH + 16 + 18 + termsH + 22);

    cursorY = ensureSpace(footerBlockNeeded, cursorY);

    // Subtle divider before footer split block
    doc
      .moveTo(leftX, cursorY)
      .lineTo(rightX, cursorY)
      .lineWidth(0.5)
      .strokeColor(COLOR_BORDER)
      .stroke();
    cursorY += 12;

    const splitStartY = cursorY;

    // Left: Payment Method & Notes
    doc
      .font('Helvetica-Bold')
      .fontSize(9.2)
      .fillColor(COLOR_MAROON)
      .text('Metode & Informasi Pembayaran:', leftX, splitStartY, { width: leftBlockW });
    let leftY = doc.y + 4;

    doc
      .font('Helvetica')
      .fontSize(8.6)
      .fillColor(COLOR_INK_SECONDARY)
      .text(config.bankAccountInfo, leftX, leftY, { width: leftBlockW, lineGap: 1.5 });
    leftY = doc.y + 3;

    doc
      .font('Helvetica-Oblique')
      .fontSize(8)
      .fillColor(COLOR_MUTED)
      .text(methodLine, leftX, leftY, { width: leftBlockW });
    leftY = doc.y + 10;

    doc
      .font('Helvetica-Bold')
      .fontSize(9.2)
      .fillColor(COLOR_MAROON)
      .text('Catatan:', leftX, leftY, { width: leftBlockW });
    leftY = doc.y + 4;

    doc
      .font('Helvetica')
      .fontSize(8.2)
      .fillColor(COLOR_INK_SECONDARY)
      .text(config.paymentTerms, leftX, leftY, { width: leftBlockW, lineGap: 1.5 });
    leftY = doc.y + 4;

    doc
      .font('Helvetica')
      .fontSize(8.2)
      .fillColor(COLOR_MUTED)
      .text(`Terima kasih atas kepercayaan Anda memesan di ${config.businessName}.`, leftX, leftY, {
        width: leftBlockW,
      });

    // Right: Electronic Signatory / Verification Column (matching reference right column)
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLOR_MUTED)
      .text('Disahkan Secara Elektronik,', rightBlockX, splitStartY + 2, {
        width: rightBlockW,
        align: 'center',
      });

    const sigLineY = splitStartY + 48;
    doc
      .moveTo(rightBlockX + 22, sigLineY)
      .lineTo(rightBlockX + rightBlockW - 22, sigLineY)
      .lineWidth(0.75)
      .strokeColor(COLOR_GOLD)
      .stroke();

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(COLOR_MAROON_INK)
      .text(`Admin ${config.businessName}`, rightBlockX, sigLineY + 7, {
        width: rightBlockW,
        align: 'center',
      });

    doc
      .font('Helvetica')
      .fontSize(7.6)
      .fillColor(COLOR_MUTED)
      .text('Sah tanpa tanda tangan basah', rightBlockX, sigLineY + 21, {
        width: rightBlockW,
        align: 'center',
      });

    doc.end();
  });
}
